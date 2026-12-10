import logging
import sys
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Set

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from result_consumer import (
    drain_results_queue,
    is_strapi_sync_failure,
    sync_record_to_strapi,
    wait_for_paper_result,
)
from shared.config import PipelineConfig, settings
from shared.queue_manager import QueueManager
from shared.schemas import TaskMessage
from state_tracker import PaperStatus, StateTracker
from utils import (
    PDFSizeLimitError,
    StrapiAckClient,
    StrapiSyncOutcome,
    compute_text_sha256,
    is_http_url,
    resolve_pdf_hash,
)

logger = logging.getLogger(__name__)


class StrapiDiscoveryError(RuntimeError):
    """Raised when Strapi publication discovery fails and cannot be trusted as an empty result."""


def build_strapi_client(config: PipelineConfig = settings) -> Optional[StrapiAckClient]:
    """Creates a StrapiAckClient configured from `PipelineConfig`, or None if no Strapi URL is set."""
    strapi_base = (config.strapi_internal_url or config.strapi_url or config.public_strapi_url or "").strip()
    if not strapi_base:
        return None
    media_base = config.public_strapi_url or strapi_base
    return StrapiAckClient(
        api_base_url=strapi_base,
        token=config.strapi_api_token,
        media_base_url=media_base,
        page_size=config.strapi_page_size,
        timeout=config.strapi_timeout_seconds,
    )


def sync_pending_completed_to_strapi(
    tracker: StateTracker,
    strapi_client: Optional[StrapiAckClient],
    failed_paper_ids: Optional[List[str]] = None,
    skip_paper_ids: Optional[Set[str]] = None,
    attempted_paper_ids: Optional[List[str]] = None,
) -> int:
    """
    Finds any records in SQLite that have `status = 'COMPLETED'` and a non-empty
    `acknowledgment_text`, verifies their publication and current draft attachment in Strapi,
    atomically updates ONLY the draft (if no editorial text exists), and promotes their
    SQLite status to `SYNCED_TO_STRAPI`.

    Any record whose Strapi writeback is refused (`ERROR` / `NOT_FOUND`) is appended to
    `failed_paper_ids` (if provided) so callers can exit with a non-zero status code.
    """
    if strapi_client is None:
        return 0

    skip_ids = skip_paper_ids or set()
    unsynced = tracker.get_unsynced_completed_papers()
    synced_count = 0
    for row in unsynced:
        paper_id = row["paper_id"]
        if paper_id in skip_ids:
            continue
        pdf_path = row.get("pdf_path") or ""
        ack_text = (row.get("acknowledgment_text") or "").strip()
        if not pdf_path or not ack_text or not is_http_url(pdf_path):
            continue

        if attempted_paper_ids is not None:
            attempted_paper_ids.append(paper_id)

        outcome = sync_record_to_strapi(
            paper_id=paper_id,
            file_hash=row.get("file_hash") or "",
            acknowledgment_text=ack_text,
            pdf_path=pdf_path,
            attachment_version=row.get("attachment_version") or "",
            tracker=tracker,
            strapi_client=strapi_client,
        )
        if outcome in (StrapiSyncOutcome.UPDATED_DRAFT, StrapiSyncOutcome.PRESERVED_EXISTING):
            synced_count += 1
            logger.info(
                "[SYNCED_TO_STRAPI] paper_id='%s' (pdf='%s', outcome='%s').",
                paper_id,
                pdf_path,
                outcome.value,
            )
        elif outcome == StrapiSyncOutcome.STALE_ATTACHMENT:
            logger.warning(
                "[STALE ATTACHMENT] Invalidated unsynced record for paper_id='%s' (pdf='%s'): "
                "draft PDF was removed or replaced in Strapi.",
                paper_id,
                pdf_path,
            )
        elif is_strapi_sync_failure(outcome):
            logger.error(
                "[STRAPI SYNC FAILED] Could not sync acknowledgment for paper_id='%s' "
                "(pdf='%s', outcome='%s').",
                paper_id,
                pdf_path,
                outcome.value if outcome else "unknown",
            )
            if failed_paper_ids is not None:
                failed_paper_ids.append(paper_id)

    return synced_count


def iter_candidate_papers(
    config: PipelineConfig = settings,
    strapi_client: Optional[StrapiAckClient] = None,
    override_pdf_urls: Optional[List[str]] = None,
) -> Iterator[Dict[str, Any]]:
    """
    Yields publication dictionaries `{paper_id, title, pdf_path, strapi_hash, attachment_version}` to process.
    Precedence:
    1. `override_pdf_urls` (CLI `--pdf-url`)
    2. `config.ack_test_pdf_urls` (if non-empty)
    3. Local PDFs in `config.pdf_storage_dir` (if non-empty)
    4. Strapi publications via `StrapiAckClient.iter_publications_with_pdfs()`
    """
    urls = override_pdf_urls if override_pdf_urls is not None else config.ack_test_pdf_urls
    if urls:
        logger.info("Using %d test PDF URL(s) from configuration.", len(urls))
        for raw_url in urls:
            url = raw_url.strip()
            if not url:
                continue
            synthetic_id = compute_text_sha256(url)[:24]
            yield {
                "paper_id": synthetic_id,
                "title": url.split("/")[-1] or synthetic_id,
                "pdf_path": url,
                "strapi_hash": None,
                "attachment_version": "",
                "has_existing_acknowledgment": False,
            }
        return

    if config.pdf_storage_dir.is_dir():
        local_pdfs = sorted(config.pdf_storage_dir.glob("*.pdf"))
        if local_pdfs:
            logger.info("Reading %d local PDF file(s) from '%s'...", len(local_pdfs), config.pdf_storage_dir)
            for pdf_file in local_pdfs:
                yield {
                    "paper_id": pdf_file.stem,
                    "title": pdf_file.name,
                    "pdf_path": str(pdf_file.resolve()),
                    "strapi_hash": None,
                    "attachment_version": "",
                    "has_existing_acknowledgment": False,
                }
            return

    client = strapi_client or build_strapi_client(config)
    if client is None:
        raise StrapiDiscoveryError(
            "No Strapi target URL configured! Set STRAPI_URL (or STRAPI_INTERNAL_URL / "
            "PUBLIC_STRAPI_URL) explicitly in .env, or pass --pdf-url for standalone testing."
        )

    logger.info("Fetching publications with PDFs from Strapi: %s/publications", client.api_url)
    try:
        yield from client.iter_publications_with_pdfs()
    except Exception as exc:
        logger.error(
            "Failed to fetch publications from Strapi (%s/publications): %s",
            client.api_url,
            exc,
        )
        raise StrapiDiscoveryError(
            f"Could not fetch publications from Strapi ({client.api_url}/publications): {exc}"
        ) from exc


def _handle_skipped_existing_paper(
    paper_id: str,
    pdf_path: str,
    attachment_version: str,
    tracker: StateTracker,
    strapi_client: Optional[StrapiAckClient],
    skip_reason: str,
    skip_writeback: bool = False,
) -> str:
    """
    Retries Strapi writeback if an already-processed SQLite row is still unsynced (`COMPLETED`),
    returning `'failed'` if Strapi refuses the write or `'skipped'` otherwise.

    `skip_writeback` is set when this run already attempted the writeback (pending-sync pass
    or drained result), so the same publication is not posted to Strapi twice in one run.
    """
    existing = tracker.get_record(paper_id)
    if (
        not skip_writeback
        and existing
        and existing.get("status") == PaperStatus.COMPLETED
        and existing.get("acknowledgment_text")
        and strapi_client is not None
        and is_http_url(pdf_path)
    ):
        sync_outcome = sync_record_to_strapi(
            paper_id=paper_id,
            file_hash=existing.get("file_hash") or "",
            acknowledgment_text=existing["acknowledgment_text"],
            pdf_path=pdf_path,
            attachment_version=attachment_version or existing.get("attachment_version") or "",
            tracker=tracker,
            strapi_client=strapi_client,
        )
        if is_strapi_sync_failure(sync_outcome):
            logger.error(
                "[STRAPI SYNC FAILED] paper_id='%s' | file='%s' | outcome='%s'.",
                paper_id,
                pdf_path,
                sync_outcome.value if sync_outcome else "unknown",
            )
            return "failed"

    if skip_writeback:
        skip_reason = f"{skip_reason}; writeback already attempted earlier in this run"
    logger.info("[SKIP] paper_id='%s' | file='%s' %s.", paper_id, pdf_path, skip_reason)
    return "skipped"


def process_single_paper_with_retry(
    paper: Dict[str, Any],
    tracker: StateTracker,
    queue: QueueManager,
    config: PipelineConfig = settings,
    strapi_client: Optional[StrapiAckClient] = None,
    skip_writeback_ids: Optional[Set[str]] = None,
) -> str:
    """
    Processes a single paper end-to-end (1-by-1):
    1. Checks `tracker.should_skip_before_download(...)` using Strapi's media identity
       (`attachment_version`) BEFORE downloading or streaming any PDF bytes.
    2. If the publication already has an editor-written or reviewed `acknowledgment` in Strapi,
       skips PDF download and AI extraction completely to preserve editorial text.
    3. Computes the PDF SHA-256 fingerprint without saving the PDF to disk.
    4. Checks `tracker.is_already_processed(paper_id, file_hash, pdf_path, attachment_version)`.
    5. Pushes `TaskMessage` to Queue 1 (`tasks_queue`) and marks it as `QUEUED`.
    6. Waits for the matching `(paper_id, file_hash, attachment_version)` response on
       Queue 2 (`results_queue`), persists to SQLite3 (`COMPLETED`), atomically syncs to Strapi
       draft, and updates SQLite3 to `SYNCED_TO_STRAPI`. If Strapi refuses the writeback
       (`ERROR` / `NOT_FOUND`), returns `'failed'` so the CLI exits non-zero.
    7. Automatically retries up to `max_task_retries` if the worker crashes or times out.

    Returns one of: 'skipped', 'completed', 'failed'.
    """
    paper_id = paper["paper_id"]
    pdf_path = paper["pdf_path"]
    title = paper.get("title") or paper_id
    attachment_version = paper.get("attachment_version") or ""
    has_existing_ack = bool(paper.get("has_existing_acknowledgment"))
    pdf_size_kb = paper.get("pdf_size_kb")

    logger.info("[FILE DISCOVERED] paper_id='%s' | title='%s' | file='%s'", paper_id, title[:70], pdf_path)

    # Fast path 1: check stored Strapi media identity BEFORE downloading/streaming the PDF
    if attachment_version and tracker.should_skip_before_download(
        paper_id=paper_id,
        attachment_version=attachment_version,
        pdf_path=pdf_path,
    ):
        return _handle_skipped_existing_paper(
            paper_id=paper_id,
            pdf_path=pdf_path,
            attachment_version=attachment_version,
            tracker=tracker,
            strapi_client=strapi_client,
            skip_reason=f"unchanged by media identity ({attachment_version[:64]}); skipped without downloading PDF",
            skip_writeback=bool(skip_writeback_ids and paper_id in skip_writeback_ids),
        )

    # Fast path 2: publication already has editorial/published acknowledgment text in Strapi
    if has_existing_ack:
        logger.info(
            "[SKIP] paper_id='%s' | publication already has acknowledgment text in Strapi; preserving editorial text without downloading PDF.",
            paper_id,
        )
        return "skipped"

    # Fast path 3: reject oversized PDFs based on Strapi media size metadata before downloading
    max_pdf_bytes = config.max_pdf_size_bytes
    if max_pdf_bytes > 0 and pdf_size_kb is not None and (float(pdf_size_kb) * 1024.0) > max_pdf_bytes:
        size_mb = float(pdf_size_kb) / 1024.0
        reason = (
            f"PDF size ({size_mb:.2f} MB) exceeds MAX_PDF_SIZE_MB "
            f"({config.max_pdf_size_mb:g} MB) limit"
        )
        logger.error("[PDF TOO LARGE] paper_id='%s' | file='%s' | %s; skipping download.", paper_id, pdf_path, reason)
        tracker.mark_as_failed(
            paper_id=paper_id,
            file_hash="",
            error_message=reason,
            pdf_path=pdf_path,
            attachment_version=attachment_version,
        )
        return "failed"

    try:
        file_hash = resolve_pdf_hash(
            pdf_source=pdf_path,
            strapi_hash=paper.get("strapi_hash"),
            compute_stream=config.compute_sha256_stream,
            timeout=config.strapi_timeout_seconds,
            max_size_bytes=max_pdf_bytes,
        )
    except PDFSizeLimitError as exc:
        logger.error("[PDF TOO LARGE] paper_id='%s' | file='%s' | %s", paper_id, pdf_path, exc)
        tracker.mark_as_failed(
            paper_id=paper_id,
            file_hash="",
            error_message=str(exc),
            pdf_path=pdf_path,
            attachment_version=attachment_version,
        )
        return "failed"
    except Exception as exc:
        logger.error(
            "Failed to access PDF or compute fingerprint for paper_id='%s' (file='%s'): %s",
            paper_id,
            pdf_path,
            exc,
        )
        tracker.mark_as_failed(
            paper_id=paper_id,
            file_hash="",
            error_message=f"Fingerprint failed: {exc}",
            pdf_path=pdf_path,
            attachment_version=attachment_version,
        )
        return "failed"

    logger.info(
        "[HASH COMPUTED] paper_id='%s' | file='%s' | sha256=%s",
        paper_id,
        pdf_path,
        file_hash,
    )

    if tracker.is_already_processed(
        paper_id,
        file_hash,
        pdf_path=pdf_path,
        attachment_version=attachment_version,
    ):
        return _handle_skipped_existing_paper(
            paper_id=paper_id,
            pdf_path=pdf_path,
            attachment_version=attachment_version,
            tracker=tracker,
            strapi_client=strapi_client,
            skip_reason=f"is already processed (hash={file_hash[:12]}...)",
            skip_writeback=bool(skip_writeback_ids and paper_id in skip_writeback_ids),
        )

    while True:
        attempt = tracker.mark_as_queued(
            paper_id=paper_id,
            file_hash=file_hash,
            pdf_path=pdf_path,
            attachment_version=attachment_version,
        )
        task_msg = TaskMessage(
            paper_id=paper_id,
            pdf_path=pdf_path,
            file_hash=file_hash,
            file_hash_kind=(
                "media"
                if is_http_url(pdf_path) and not config.compute_sha256_stream
                else "sha256"
            ),
            attachment_version=attachment_version,
        )

        logger.info(
            "[DISPATCHING TASK] paper_id='%s' | file='%s' | attempt=%d/%d -> queue='%s'",
            paper_id,
            pdf_path,
            attempt,
            config.max_task_retries,
            config.tasks_queue,
        )
        queue.push_task(task_msg)

        logger.info(
            "[WAITING FOR RESULT] paper_id='%s' | file='%s' <- listening on queue='%s' (timeout=%ds)...",
            paper_id,
            pdf_path,
            config.results_queue,
            config.task_retry_timeout_seconds,
        )
        sync_outcomes: List[StrapiSyncOutcome] = []
        result = wait_for_paper_result(
            expected_paper_id=paper_id,
            queue=queue,
            tracker=tracker,
            timeout_seconds=config.task_retry_timeout_seconds,
            poll_interval=config.coordinator_result_poll_seconds,
            strapi_client=strapi_client,
            expected_file_hash=file_hash,
            expected_attachment_version=attachment_version,
            sync_outcomes=sync_outcomes,
        )

        if result is not None and result.status.value == "success":
            if any(is_strapi_sync_failure(o) for o in sync_outcomes):
                failed_labels = ", ".join(o.value for o in sync_outcomes if is_strapi_sync_failure(o))
                logger.error(
                    "[STRAPI SYNC FAILED] paper_id='%s' | file='%s' | extraction succeeded into SQLite "
                    "but Strapi refused draft writeback (%s).",
                    paper_id,
                    pdf_path,
                    failed_labels,
                )
                return "failed"

            if StrapiSyncOutcome.STALE_ATTACHMENT in sync_outcomes:
                logger.warning(
                    "[STALE ATTACHMENT] paper_id='%s' | file='%s' | PDF was removed or replaced in "
                    "Strapi draft while processing; draft left untouched.",
                    paper_id,
                    pdf_path,
                )
                return "skipped"

            final_rec = tracker.get_record(paper_id)
            final_status = final_rec["status"] if final_rec else PaperStatus.COMPLETED
            ack_preview = (result.acknowledgment_text or "No acknowledgment found")[:100]
            logger.info(
                "[SAVED TO SQLITE DB] paper_id='%s' | file='%s' | status='%s' | confidence=%s | ack='%s'",
                paper_id,
                pdf_path,
                final_status,
                f"{result.confidence_score:.4f}" if result.confidence_score is not None else "None",
                ack_preview,
            )
            return "completed"

        if attempt >= config.max_task_retries:
            if result is None:
                tracker.fail_result_if_current(
                    paper_id=paper_id,
                    file_hash=file_hash,
                    error_message=f"Worker timed out after {config.task_retry_timeout_seconds}s (attempt {attempt}/{config.max_task_retries})",
                    pdf_path=pdf_path,
                    attachment_version=attachment_version,
                )
            logger.error(
                "Paper '%s' (file='%s') failed after %d/%d attempts.",
                paper_id,
                pdf_path,
                attempt,
                config.max_task_retries,
            )
            return "failed"

        logger.warning(
            "No valid response for paper_id='%s' (file='%s') on attempt %d/%d. Retrying...",
            paper_id,
            pdf_path,
            attempt,
            config.max_task_retries,
        )


def run_ack_sync(
    config: PipelineConfig = settings,
    override_pdf_urls: Optional[List[str]] = None,
    max_papers: Optional[int] = None,
    tracker: Optional[StateTracker] = None,
    queue: Optional[QueueManager] = None,
    strapi_client: Optional[StrapiAckClient] = None,
) -> Dict[str, int]:
    """
    Main synchronization job triggered by cron or CLI:
    1. Drains any leftover results in `results_queue` into SQLite3 (and Strapi).
    2. Syncs any previously `COMPLETED` SQLite records with acknowledgments to Strapi (`SYNCED_TO_STRAPI`).
    3. Re-queues any stale `QUEUED` tasks from interrupted runs.
    4. Iterates through candidate PDFs one by one (up to `max_papers` if > 0),
       dispatching to `worker_service` and persisting results into SQLite3 (`processed_papers.db`).
    """
    own_queue = queue is None
    active_tracker = tracker or StateTracker(
        db_path=config.state_db_path,
        retry_timeout_seconds=config.task_retry_timeout_seconds,
        max_retries=config.max_task_retries,
    )
    active_queue = queue or QueueManager(config)
    active_strapi = strapi_client or build_strapi_client(config)
    limit = max_papers if max_papers is not None else config.ack_max_papers_per_run

    stats: Dict[str, int] = {
        "drained_on_start": 0,
        "synced_to_strapi": 0,
        "scanned": 0,
        "completed": 0,
        "skipped": 0,
        "failed": 0,
    }

    try:
        drained_failures: List[str] = []
        stats["drained_on_start"] = drain_results_queue(
            queue=active_queue,
            tracker=active_tracker,
            strapi_client=active_strapi,
            failed_paper_ids=drained_failures,
        )

        # Track every paper whose writeback was already attempted in this run so discovery
        # does not post the same publication to Strapi a second time.
        attempted_this_run: Set[str] = set(drained_failures)

        pending_failures: List[str] = []
        pending_attempted: List[str] = []
        stats["synced_to_strapi"] = sync_pending_completed_to_strapi(
            tracker=active_tracker,
            strapi_client=active_strapi,
            failed_paper_ids=pending_failures,
            skip_paper_ids=set(drained_failures),
            attempted_paper_ids=pending_attempted,
        )
        attempted_this_run.update(pending_attempted)

        # Close out QUEUED rows that no longer have any retry budget left. Otherwise an
        # interrupted final attempt would stay QUEUED forever and never be reported.
        for exhausted in active_tracker.get_exhausted_queued_papers():
            if active_tracker.fail_exhausted_queued(
                paper_id=exhausted["paper_id"],
                expected_file_hash=exhausted.get("file_hash") or "",
                expected_attachment_version=exhausted.get("attachment_version") or "",
                reason=(
                    f"No worker result after {config.task_retry_timeout_seconds}s and "
                    f"{config.max_task_retries} attempt(s); abandoning task"
                ),
            ):
                stats["failed"] += 1

        # First retry any stale QUEUED tasks left over from previous crashed runs
        stale_records = active_tracker.get_stale_queued_papers()
        for stale in stale_records:
            if limit > 0 and (stats["completed"] + stats["failed"]) >= limit:
                break
            if not stale.get("pdf_path"):
                continue
            logger.info(
                "Recovering stale QUEUED paper_id='%s' (file='%s')...",
                stale["paper_id"],
                stale["pdf_path"],
            )
            outcome = process_single_paper_with_retry(
                paper={
                    "paper_id": stale["paper_id"],
                    "title": stale["paper_id"],
                    "pdf_path": stale["pdf_path"],
                    "strapi_hash": None,
                    "attachment_version": stale.get("attachment_version") or "",
                    "has_existing_acknowledgment": False,
                },
                tracker=active_tracker,
                queue=active_queue,
                config=config,
                strapi_client=active_strapi,
                skip_writeback_ids=attempted_this_run,
            )
            stats["scanned"] += 1
            stats[outcome] += 1

        # Process candidate papers 1-by-1
        for paper in iter_candidate_papers(
            config=config,
            strapi_client=active_strapi,
            override_pdf_urls=override_pdf_urls,
        ):
            if limit > 0 and (stats["completed"] + stats["failed"]) >= limit:
                logger.info(
                    "Reached ACK_MAX_PAPERS_PER_RUN limit (%d processed papers). Stopping batch cleanly.",
                    limit,
                )
                break

            stats["scanned"] += 1
            outcome = process_single_paper_with_retry(
                paper=paper,
                tracker=active_tracker,
                queue=active_queue,
                config=config,
                strapi_client=active_strapi,
                skip_writeback_ids=attempted_this_run,
            )
            stats[outcome] += 1

        # A drained/pending writeback failure only counts if it is still not synced at the
        # end of the run. A paper that recovered during the batch must not fail the run.
        final_failures = {
            paper_id
            for paper_id in (*drained_failures, *pending_failures)
            if (record := active_tracker.get_record(paper_id)) is not None
            and record.get("status") != PaperStatus.SYNCED_TO_STRAPI
        }
        stats["failed"] += len(final_failures)

        logger.info(
            "Sync completed: scanned=%d | completed=%d | skipped=%d | failed=%d | drained=%d -> Coordinator Python process exiting (returning to cron standby).",
            stats["scanned"],
            stats["completed"],
            stats["skipped"],
            stats["failed"],
            stats["drained_on_start"],
        )
        return stats
    finally:
        if own_queue:
            active_queue.close()
