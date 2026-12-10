import argparse
import logging
import signal
import sys
import time
from pathlib import Path
from typing import List, Optional

# Ensure the pipeline root is on sys.path so `shared` can be imported
PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from shared.config import settings
from shared.queue_manager import QueueManager
from shared.schemas import ResultMessage, TaskMessage, TaskStatus
from src.pdf_chunker import extract_candidate_chunks_with_hash
from src.semantic_extractor import SemanticExtractor
from src.slm_cleaner import SLMCleaner

logger = logging.getLogger("worker_service")

_running = True


def _handle_shutdown(signum, frame) -> None:
    global _running
    logger.info("Received shutdown signal (%s). Stopping worker gracefully...", signum)
    _running = False


def log_startup_configuration(
    extractor: SemanticExtractor,
    slm_cleaner: SLMCleaner,
    max_papers: int,
    idle_exit_seconds: int,
) -> None:
    """Logs active worker, queue, and AI model configurations at startup."""
    logger.info("============================================================")
    logger.info("PDF Acknowledgment Worker Service - Configuration Summary")
    logger.info("------------------------------------------------------------")
    logger.info(
        "RabbitMQ Broker   : %s:%s (vhost='%s', user='%s', reconnect=%s retries x %ss)",
        settings.rabbitmq_host,
        settings.rabbitmq_port,
        settings.rabbitmq_vhost,
        settings.rabbitmq_user,
        settings.rabbitmq_reconnect_retries,
        settings.rabbitmq_reconnect_delay_seconds,
    )
    logger.info(
        "Queues            : '%s' -> '%s' (poll=%ds, idle_exit=%ds, max_papers=%s)",
        settings.tasks_queue,
        settings.results_queue,
        settings.worker_poll_interval_seconds,
        idle_exit_seconds,
        max_papers if max_papers > 0 else "unlimited",
    )
    logger.info(
        "Max PDF Size      : %s",
        f"{settings.max_pdf_size_mb:g} MB" if settings.max_pdf_size_mb > 0 else "unlimited",
    )
    logger.info("Bi-Encoder Model  : %s", extractor.bi_model_name)
    logger.info("Cross-Encoder     : %s", extractor.cross_model_name)
    logger.info(
        "SLM Cleaner       : %s (enabled=%s, max_new_tokens=%d, temp=%.2f)",
        slm_cleaner.model_name,
        slm_cleaner.enabled,
        slm_cleaner.max_new_tokens,
        slm_cleaner.temperature,
    )
    logger.info("SLM Prompt File   : %s", slm_cleaner.prompt_path)
    logger.info("Model Cache Dir   : %s", extractor.cache_dir)
    logger.info(
        "AI Thresholds     : final=%.2f | bi=%.2f | cross=%.2f | top_k=%d",
        settings.ai_confidence_threshold,
        settings.ai_bi_threshold,
        settings.ai_cross_threshold,
        settings.ai_top_k,
    )
    logger.info("============================================================")


def process_task(
    task: TaskMessage,
    extractor: SemanticExtractor,
    slm_cleaner: Optional[SLMCleaner] = None,
) -> ResultMessage:
    """
    Processes a single PDF task from tasks_queue:
    1. Extracts candidate paragraphs from the PDF via pdf_chunker.
    2. Runs the 2-stage AI SemanticExtractor.
    3. Cleans PDF artifacts from extracted acknowledgment text via SLMCleaner.
    4. Packages the result into a ResultMessage for results_queue.
    """
    start_time = time.monotonic()
    logger.info(
        "[WORKER START] paper_id='%s' | file='%s' | hash=%s...",
        task.paper_id,
        task.pdf_path,
        task.file_hash[:12],
    )

    try:
        chunks, actual_hash = extract_candidate_chunks_with_hash(
            task.pdf_path,
            max_size_bytes=settings.max_pdf_size_bytes,
        )
        if task.file_hash_kind == "sha256" and task.file_hash and actual_hash != task.file_hash:
            raise ValueError(
                "PDF integrity mismatch: task expected sha256="
                f"{task.file_hash} but the bytes just read hash to {actual_hash}. "
                "The PDF changed after the coordinator fingerprinted it; refusing to "
                "attribute this extraction to the queued version."
            )
        matches = extractor.extract(
            chunks,
            threshold=settings.ai_confidence_threshold,
            bi_threshold=settings.ai_bi_threshold,
            cross_threshold=settings.ai_cross_threshold,
            top_k=settings.ai_top_k,
        )

        if matches:
            raw_ack_text = "\n\n".join(item["text"] for item in matches)
            best_confidence = max(float(item["confidence"]) for item in matches)

            if slm_cleaner is not None and slm_cleaner.enabled:
                ack_text = slm_cleaner.clean(raw_ack_text)
            else:
                ack_text = raw_ack_text

            elapsed = time.monotonic() - start_time
            logger.info(
                "[WORKER DONE] paper_id='%s' | file='%s' | extracted in %.2fs | confidence=%.4f",
                task.paper_id,
                task.pdf_path,
                elapsed,
                best_confidence,
            )
        else:
            ack_text = None
            best_confidence = None
            elapsed = time.monotonic() - start_time
            logger.info(
                "[WORKER DONE] paper_id='%s' | file='%s' | no acknowledgment found in %.2fs",
                task.paper_id,
                task.pdf_path,
                elapsed,
            )

        return ResultMessage(
            paper_id=task.paper_id,
            pdf_path=task.pdf_path,
            file_hash=task.file_hash,
            attachment_version=task.attachment_version,
            status=TaskStatus.SUCCESS,
            acknowledgment_text=ack_text,
            confidence_score=best_confidence,
        )

    except Exception as exc:
        logger.exception("Failed to process paper_id='%s' (file='%s'): %s", task.paper_id, task.pdf_path, exc)
        return ResultMessage(
            paper_id=task.paper_id,
            pdf_path=task.pdf_path,
            file_hash=task.file_hash,
            attachment_version=task.attachment_version,
            status=TaskStatus.FAILED,
            acknowledgment_text=None,
            confidence_score=None,
            error_message=str(exc),
        )


def run_worker(
    max_papers: Optional[int] = None,
    idle_exit_seconds: Optional[int] = None,
) -> int:
    """
    Main worker batch loop spawned on demand by watcher.py.
    Consumes tasks from tasks_queue and publishes to results_queue, then exits
    cleanly once the batch limit is reached or the queue has been empty for
    `idle_exit_seconds` so the container returns to lightweight watcher standby.
    """
    global _running
    _running = True

    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)

    effective_limit = (
        max_papers if max_papers is not None else settings.ack_max_papers_per_run
    )
    effective_idle_exit = (
        idle_exit_seconds
        if idle_exit_seconds is not None
        else settings.worker_idle_exit_seconds
    )

    queue = QueueManager(settings, stop_check=lambda: not _running)
    extractor = SemanticExtractor(
        bi_model_name=settings.ai_bi_model,
        cross_model_name=settings.ai_cross_model,
        cache_dir=settings.model_cache_dir,
    )
    slm_cleaner = SLMCleaner(
        model_name=settings.ai_slm_model,
        prompt_path=settings.ai_slm_prompt_file,
        cache_dir=settings.model_cache_dir,
        max_new_tokens=settings.ai_slm_max_new_tokens,
        temperature=settings.ai_slm_temperature,
        enabled=settings.ai_slm_enabled,
    )

    log_startup_configuration(extractor, slm_cleaner, effective_limit, effective_idle_exit)

    processed_count = 0
    last_activity_ts = time.monotonic()

    try:
        while _running:
            try:
                task = queue.pop_task()
            except Exception as conn_err:
                if not _running:
                    break
                logger.error(
                    "Could not reconnect to RabbitMQ after exhausting %s retries (%s). Stopping worker.",
                    settings.rabbitmq_reconnect_retries,
                    conn_err,
                )
                raise

            if task is None:
                idle_elapsed = time.monotonic() - last_activity_ts
                if effective_idle_exit > 0 and idle_elapsed >= effective_idle_exit:
                    logger.info(
                        "No tasks in '%s' for %.0fs (processed=%d). Exiting worker Python process so container returns to watcher standby.",
                        settings.tasks_queue,
                        idle_elapsed,
                        processed_count,
                    )
                    break
                time.sleep(settings.worker_poll_interval_seconds)
                continue

            result = process_task(task, extractor, slm_cleaner)
            queue.push_result(result)
            processed_count += 1
            last_activity_ts = time.monotonic()

            if effective_limit > 0 and processed_count >= effective_limit:
                logger.info(
                    "Reached ACK_MAX_PAPERS_PER_RUN limit (%d tasks processed). Exiting worker Python process so container returns to watcher standby.",
                    effective_limit,
                )
                break

    finally:
        queue.close()
        logger.info("Worker batch stopped cleanly (total processed=%d).", processed_count)

    return processed_count


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="ack-worker",
        description="Consume PDF acknowledgment extraction tasks from RabbitMQ, process them, and exit when idle.",
    )
    parser.add_argument(
        "--max-papers",
        type=int,
        default=None,
        help="Maximum number of tasks to process before exiting (overrides ACK_MAX_PAPERS_PER_RUN; 0 = unlimited).",
    )
    parser.add_argument(
        "--idle-exit",
        type=int,
        default=None,
        help="Seconds to wait on an empty queue before exiting (overrides WORKER_IDLE_EXIT_SECONDS).",
    )
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        run_worker(max_papers=args.max_papers, idle_exit_seconds=args.idle_exit)
        return 0
    except Exception as exc:
        logger.error("Worker terminated with error: %s", exc)
        return 1


if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )

    # Suppress verbose HTTP request logs and internal sentence-transformers decorator warnings
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    logging.getLogger("sentence_transformers.util.decorators").setLevel(logging.ERROR)

    raise SystemExit(main())
