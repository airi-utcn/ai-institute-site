#!/bin/bash
set -euo pipefail

PYTHON_BIN="${PYTHON_BIN:-$(command -v python3 || command -v python)}"

if [ -z "$PYTHON_BIN" ]; then
	echo "[$(date)] ERROR: could not find python3 or python in the image PATH" >&2
	exit 1
fi

echo "[$(date)] Starting lightweight worker standby watcher (zero AI RAM while idle)..."
echo "[$(date)] Using Python binary: $PYTHON_BIN"
echo "[$(date)] Queue='${TASKS_QUEUE_NAME:-tasks_queue}' | poll=${WORKER_POLL_INTERVAL_SECONDS:-5}s | idle_exit=${WORKER_IDLE_EXIT_SECONDS:-60}s | max_pdf_mb=${MAX_PDF_SIZE_MB:-50}"

# Run lightweight standby watcher in foreground:
# - Imports only stdlib + pika (~20 MB RAM, no PyTorch/Transformers/SLM loaded while idle)
# - Automatically wakes a fresh `main.py` worker process for EVERY batch (scheduled cron,
#   startup run, or on-demand `docker exec pdf-ack-coordinator python main.py --limit N`)
# - Releases 100% of AI model memory back to the OS once the worker exits on idle timeout
cd /app/worker_service
exec "$PYTHON_BIN" watcher.py
