#!/usr/bin/env python3
"""
Lightweight standby queue watcher for worker_service.

Stays resident in the worker container using only Python stdlib + pika (~20 MB RAM,
zero PyTorch/Transformers/SLM imports). Whenever `tasks_queue` has one or more queued
messages — whether triggered by scheduled cron, container startup, or an on-demand
`docker exec pdf-ack-coordinator python main.py --limit N` batch — this watcher spawns
`worker_service/main.py` as a fresh child process. Once the batch finishes and the
worker exits on idle timeout, 100% of AI model memory is returned to the OS.
"""

import logging
import signal
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable, Optional

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from shared.config import PipelineConfig, settings
from shared.queue_manager import QueueManager

logger = logging.getLogger("worker_watcher")

WORKER_MAIN_SCRIPT = Path(__file__).resolve().parent / "main.py"

_running = True
_active_child: Optional[subprocess.Popen] = None


def _handle_shutdown(signum, frame) -> None:
    global _running
    logger.info("Watcher received shutdown signal (%s). Stopping cleanly...", signum)
    _running = False
    child = _active_child
    if child is not None and child.poll() is None:
        try:
            child.terminate()
        except Exception:
            pass


def _sleep_interruptible(seconds: float, stop_check: Callable[[], bool]) -> None:
    if seconds <= 0:
        return
    deadline = time.monotonic() + seconds
    while not stop_check():
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        time.sleep(min(0.5, remaining))


def spawn_worker_batch(
    python_executable: str = sys.executable,
    worker_script: Path = WORKER_MAIN_SCRIPT,
) -> int:
    """
    Launches `worker_service/main.py` as an isolated subprocess so all PyTorch and SLM
    weights are released back to the OS immediately when the batch exits.
    """
    global _active_child
    cmd = [python_executable, str(worker_script)]
    logger.info("[WATCHER] Spawning worker batch process: %s", " ".join(cmd))
    proc = subprocess.Popen(cmd, cwd=str(worker_script.parent))
    _active_child = proc
    try:
        return proc.wait()
    finally:
        _active_child = None


def run_watcher(
    config: PipelineConfig = settings,
    queue: Optional[QueueManager] = None,
    worker_launcher: Optional[Callable[[], int]] = None,
    poll_interval_seconds: Optional[float] = None,
    error_backoff_seconds: Optional[float] = None,
    max_cycles: Optional[int] = None,
) -> int:
    """
    Polls `config.tasks_queue` depth and spawns a fresh worker process whenever tasks
    are waiting. Returns the number of worker batches launched.
    """
    global _running
    _running = True

    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)

    own_queue = queue is None
    active_queue = queue or QueueManager(config, stop_check=lambda: not _running)
    launch = worker_launcher or spawn_worker_batch
    poll_interval = (
        float(poll_interval_seconds)
        if poll_interval_seconds is not None
        else max(1.0, float(config.worker_poll_interval_seconds))
    )
    backoff = (
        float(error_backoff_seconds)
        if error_backoff_seconds is not None
        else max(poll_interval, float(config.rabbitmq_reconnect_delay_seconds))
    )

    logger.info(
        "[WATCHER READY] Lightweight standby monitoring queue='%s' on %s:%s "
        "(poll=%ss, worker_idle_exit=%ds, zero AI models loaded while idle).",
        config.tasks_queue,
        config.rabbitmq_host,
        config.rabbitmq_port,
        poll_interval,
        config.worker_idle_exit_seconds,
    )

    batches_launched = 0
    cycles = 0

    try:
        while _running:
            if max_cycles is not None and cycles >= max_cycles:
                break
            cycles += 1

            try:
                queued_count = active_queue.get_queue_message_count(config.tasks_queue)
            except Exception as exc:
                if not _running:
                    break
                logger.error(
                    "[WATCHER] Failed to inspect '%s' after reconnect retries (%s). "
                    "Waiting %.1fs before next check...",
                    config.tasks_queue,
                    exc,
                    backoff,
                )
                _sleep_interruptible(backoff, lambda: not _running)
                continue

            if queued_count > 0:
                logger.info(
                    "[WATCHER WAKE] Detected %d queued task(s) in '%s'. Starting worker batch...",
                    queued_count,
                    config.tasks_queue,
                )
                # Close the watcher's lightweight connection while the worker child runs
                active_queue.close()
                exit_code = launch()
                batches_launched += 1

                if exit_code != 0:
                    logger.error(
                        "[WATCHER] Worker batch exited with non-zero code %d. Backing off %.1fs...",
                        exit_code,
                        backoff,
                    )
                    _sleep_interruptible(backoff, lambda: not _running)
                else:
                    logger.info(
                        "[WATCHER STANDBY] Worker batch exited cleanly (code 0); AI memory released."
                    )
                continue

            _sleep_interruptible(poll_interval, lambda: not _running)
    finally:
        active_queue.close()
        logger.info("Worker watcher stopped cleanly (batches_launched=%d).", batches_launched)

    return batches_launched


if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    run_watcher()
