# PDF Acknowledgment & Funding Extraction Pipeline

A production-ready, asynchronous microservice pipeline for discovering, streaming, and extracting academic acknowledgment and funding sections from publication PDFs using a three-stage AI architecture (Bi-Encoder + Cross-Encoder + Small Language Model artifact cleanup), persisting results first in an isolated SQLite3 state database (`COMPLETED`), atomically writing extracted acknowledgments to Strapi **drafts only** (never overwriting editorial text or auto-publishing), and confirming persistence in SQLite3 (`SYNCED_TO_STRAPI`).

Both processing services are designed for safe co-hosting on shared infrastructure:
- **`coordinator_service`** runs scheduled batches via Linux `cron -f` (~1 MB RAM when idle) and exits with non-zero status (`1`) on discovery, worker, or Strapi writeback failures.
- **`worker_service`** stays in a lightweight standby watcher (`watcher.py`, ~20 MB RAM, zero AI/PyTorch imports while idle) that automatically spawns `worker_service/main.py` whenever tasks arrive in RabbitMQ—supporting both scheduled cron runs and ad-hoc CLI runs—and releases all AI model memory back to the OS once idle.
- **Hardened Docker Compose topology**: all 3 containers (`rabbitmq`, `coordinator_service`, `worker_service`) run on a private bridge network (`pdf_ack_internal`) with no exposed RabbitMQ ports or management UI, mandatory dedicated non-guest RabbitMQ credentials, explicit Strapi target configuration, `ACK_RUN_ON_STARTUP=false` by default, bounded PDF streaming (`MAX_PDF_SIZE_MB=50`), and container memory limits (`mem_limit`).

---

## Table of Contents

- [1. Architecture & Data Flow](#1-architecture--data-flow)
- [2. Microservices, Safety & Lifecycle](#2-microservices-safety--lifecycle)
  - [Low-Footprint Lifecycle (`cron -f` & `watcher.py`)](#low-footprint-lifecycle-cron--f--watcherpy)
  - [Pre-Download Skip & Result Identity Validation](#pre-download-skip--result-identity-validation)
  - [SQLite-First Persistence & Atomic Draft-Only Strapi Sync (`SYNCED_TO_STRAPI`)](#sqlite-first-persistence--atomic-draft-only-strapi-sync-synced_to_strapi)
  - [Zero-Disk Bounded PDF Streaming & Security Hardening](#zero-disk-bounded-pdf-streaming--security-hardening)
  - [Failure Propagation & Exit Codes](#failure-propagation--exit-codes)
- [3. Complete File Inventory](#3-complete-file-inventory)
- [4. State Database Schema & Querying](#4-state-database-schema--querying)
  - [Schema (`processed_papers`)](#schema-processed_papers)
  - [Querying via `pdf-ack-coordinator` Container](#querying-via-pdf-ack-coordinator-container)
  - [Querying via Coordinator CLI](#querying-via-coordinator-cli)
- [5. Environment Variables Reference](#5-environment-variables-reference)
- [6. Operation & Testing Guide](#6-operation--testing-guide)
  - [1. Configure `.env`](#1-configure-env)
  - [2. Start the Pipeline](#2-start-the-pipeline)
  - [3. Monitor Live Execution](#3-monitor-live-execution)
  - [4. Batch Testing (5–10 Papers) vs. Full Production](#4-batch-testing-510-papers-vs-full-production)
  - [5. Run On-Demand CLI Operations](#5-run-on-demand-cli-operations)
  - [6. Run the Modular Test Suite](#6-run-the-modular-test-suite)

---

## 1. Architecture & Data Flow

The pipeline is split into independent services communicating over a private RabbitMQ broker (`tasks_queue` and `results_queue`) on the internal `pdf_ack_internal` Docker network:

![Pipeline Sequence Diagram](docs/sequence.png)

---

## 2. Microservices, Safety & Lifecycle

### Low-Footprint Lifecycle (`cron -f` & `watcher.py`)
Both processing containers avoid holding heavy Python/PyTorch processes in RAM between batches:
1. **`coordinator_service`**:
   - [`coordinator_service/entrypoint.sh`](coordinator_service/entrypoint.sh) installs the crontab from `ACK_SYNC_CRON` (default `0 2 * * 6`, Saturdays at 02:00 UTC).
   - Because `ACK_RUN_ON_STARTUP` defaults to `false`, starting the container does **not** automatically scan a Strapi library unless explicitly opted in.
   - When triggered by cron or manually via `docker exec`, `coordinator_service/main.py` processes the batch and exits cleanly, returning the container to `exec cron -f` (~1 MB RAM).
2. **`worker_service`**:
   - [`worker_service/entrypoint.sh`](worker_service/entrypoint.sh) launches the lightweight [`worker_service/watcher.py`](worker_service/watcher.py) standby daemon (only `pika` + stdlib; no `torch`, `transformers`, or `pymupdf` imported).
   - `watcher.py` polls RabbitMQ passively (`queue_declare(passive=True)`) every `WORKER_POLL_INTERVAL_SECONDS`.
   - As soon as at least 1 message appears in `tasks_queue` (whether from cron or an ad-hoc `docker exec` coordinator run), `watcher.py` spawns `worker_service/main.py` as a child subprocess to load the AI models (with `Qwen/Qwen3.5-0.8B` in `torch.bfloat16` on CPU, falling back to `torch.float32` if unsupported) and drain the batch.
   - Once `tasks_queue` stays empty for `WORKER_IDLE_EXIT_SECONDS` (or `ACK_MAX_PAPERS_PER_RUN` is reached), `worker_service/main.py` exits cleanly, **returning all PyTorch/Transformer RAM to the OS**, while `watcher.py` resumes lightweight standby.

### Pre-Download Skip & Result Identity Validation
1. **Draft-first discovery & pre-download skip via Strapi media identity (`attachment_version`)**:
   - During Strapi discovery, the coordinator queries live drafts (`status=draft`) so PDFs removed from a draft are never queued, while also checking published rows (`status=published`) for existing editorial `acknowledgment` text.
   - It derives a deterministic `attachment_version` from Strapi's draft `pdfFile` metadata (`documentId`/`id`, `hash`, `updatedAt`, `url`).
   - If SQLite already holds a `COMPLETED` or `SYNCED_TO_STRAPI` record for the same `paper_id` and identical `attachment_version` (and matching `pdf_path`), the publication is skipped **without downloading or re-hashing the PDF**.
   - If the PDF attachment changes in Strapi, `attachment_version` changes, triggering streaming SHA-256 verification and re-extraction.
2. **Result identity verification**:
   - Before persisting any `ResultMessage` from `results_queue` or syncing it to Strapi, `result_consumer.py` verifies that the result's `paper_id`, `file_hash`, and `attachment_version` match the active SQLite state record (`QUEUED` or matching `COMPLETED` row). Stale or mismatched queue messages are rejected and never corrupt state.

### SQLite-First Persistence & Atomic Draft-Only Strapi Sync (`SYNCED_TO_STRAPI`)
1. **Step 1 — Editorial guard during discovery**:
   - Publications that already have a non-empty `acknowledgment` on either their draft or published version in Strapi are skipped before queueing.
2. **Step 2 — Save to SQLite3 (`COMPLETED`)**:
   - When `worker_service` returns a validated `ResultMessage`, `coordinator_service` stores `(paper_id, pdf_path, attachment_version, file_hash, acknowledgment_text, confidence_score)` in SQLite3 with `status = 'COMPLETED'`.
3. **Step 3 — Atomic Draft-Only Strapi writeback (`POST /api/publications/{documentId}/acknowledgment-draft`)**:
   - If `acknowledgment_text` is non-empty, `StrapiAckClient.sync_publication_acknowledgment()` posts `(acknowledgment, expectedAttachmentVersion, expectedPdfUrl)` to Strapi's transactional Content API route (`server/src/api/publication/ack-route.ts`, requiring `api::publication.publication.update` scope).
   - Inside a single DB transaction (with PostgreSQL `FOR UPDATE` row locking and conditional empty-acknowledgment `updateMany`), Strapi atomically verifies:
     - the publication's **draft** row(s) still hold the exact expected `pdfFile` (strict draft-only check — never falling back to `published.pdfFile`, returning HTTP `409 stale_attachment` if the PDF was removed or replaced in the draft while the job was running), and
     - neither any **draft** row nor any **published** row (across all locales) already contains non-empty `acknowledgment` text (returning HTTP `200 preserved_existing` if an editor saved text concurrently).
   - Only if all checks pass does Strapi update `acknowledgment` on the draft row(s) (`publishedAt IS NULL`) only, leaving the currently published entry and any pending draft edits untouched for editorial review in Strapi Admin (`Modified` state).
4. **Step 4 — Confirm in SQLite3 (`SYNCED_TO_STRAPI`)**:
   - On `updated_draft` or `preserved_existing`, `StateTracker.mark_as_synced_to_strapi()` promotes the row from `COMPLETED` to `SYNCED_TO_STRAPI`.
   - On `409 stale_attachment`, the stale SQLite row is invalidated (`FAILED`) so it neither stays stuck as unsynced nor blocks future PDF uploads.
   - On Strapi refusal (`401`/`403`/`500`/network error), the row stays `COMPLETED` for retry and the coordinator reports failure with exit code `1`.

### Zero-Disk Bounded PDF Streaming & Security Hardening
- **No PDFs written to disk**: Both services stream PDFs in memory (`httpx.stream` in 64 KB chunks) and pass bytes directly to `pymupdf.open(stream=..., filetype="pdf")`.
- **Strict PDF size cap (`MAX_PDF_SIZE_MB=50`)**: Enforced at three layers—Strapi `pdfFile.size` pre-check, HTTP `Content-Length` header check, and hard byte cap during streaming in both coordinator and worker. Oversized PDFs raise `PDFSizeLimitError` instead of risking OOM.
- **Private broker & reconnect resilience**: RabbitMQ (`rabbitmq:3.13-alpine`) binds no host ports, exposes no management UI, and requires explicit non-guest `RABBITMQ_USER` / `RABBITMQ_PASSWORD` (missing credentials fail fast with `ValueError`). Transient broker/socket outages automatically retry up to `RABBITMQ_RECONNECT_RETRIES=10` times with `RABBITMQ_RECONNECT_DELAY_SECONDS=10`s backoff in both services.
- **No implicit production defaults**: `STRAPI_URL` / `PUBLIC_STRAPI_URL` / `STRAPI_INTERNAL_URL` default to empty strings; running Strapi sync without an explicit target aborts with `StrapiDiscoveryError`.
- **Container memory limits**: `docker-compose.yml` enforces `mem_limit` on all three services (`rabbitmq: 512m`, `coordinator_service: 512m`, `worker_service: 5g`).
- **Worker byte verification**: the coordinator task carries `file_hash_kind='sha256'` when `COMPUTE_SHA256_STREAM=true`. The worker re-hashes the bytes it actually read and fails the task if they differ from the queued fingerprint, so a PDF replaced at the same URL is never attributed to the old extraction. With `COMPUTE_SHA256_STREAM=false` the coordinator only has a weak media identity (`file_hash_kind='media'`) and the worker cannot byte-verify.

### Production Deployment (`compose.prod.yaml`)
The pipeline is wired into the production stack in [`compose.prod.yaml`](../../compose.prod.yaml) as three services on the same default Compose network as `strapi`:

- `pdf-ack-rabbitmq` — private broker, no host ports, ECR Public image.
- `pdf-ack-worker` — `ghcr.io/airi-utcn/ai-institute-site/pdf-ack-worker:latest`, 5 GB memory limit, model cache in the `pdf-ack-model-cache` volume.
- `pdf-ack-coordinator` — `ghcr.io/airi-utcn/ai-institute-site/pdf-ack-coordinator:latest`, SQLite state in the `pdf-ack-state` volume, weekly cron, waits for Strapi to become healthy.

Environment wiring:

- `STRAPI_URL`, `STRAPI_INTERNAL_URL`, and the media base all resolve to `http://strapi:1337`. Relative `/uploads/...` PDFs therefore never leave the Compose network.
- `PDF_ACK_STRAPI_TOKEN` can hold a dedicated token with `api::publication.publication.update`; when empty, the existing `STRAPI_API_TOKEN` is used.
- RabbitMQ credentials are required (`RABBITMQ_USER` / `RABBITMQ_PASSWORD`). Required and optional values are documented in [`.env.example`](../../.env.example).
- The first worker run downloads roughly 2 GB of model weights into `pdf-ack-model-cache`; leave at least ~5 GB of RAM free for the worker while it runs.
- Defaults keep the stack in standby: `ACK_RUN_ON_STARTUP=false` and the weekly `ACK_SYNC_CRON`. Trigger a deliberate batch with the CLI instead of enabling startup runs.

Deploy order:

1. Merge the wiring change. `.github/workflows/deploy.yml` builds both GHCR images for `services/pdf-ack-pipeline/**` changes.
2. Deploy the Strapi server image that contains the acknowledgment route first, or in the same rollout. Draft writeback calls `POST /api/publications/{documentId}/acknowledgment-draft` from [`server/src/api/publication/ack-route.ts`](../../server/src/api/publication/ack-route.ts). If the route is missing, it returns `404`, the SQLite row stays `COMPLETED`, and the run exits `1`.
3. Configure `.env` and start the pipeline services:
   ```bash
   docker compose -f compose.prod.yaml pull pdf-ack-rabbitmq pdf-ack-worker pdf-ack-coordinator
   docker compose -f compose.prod.yaml up -d pdf-ack-rabbitmq pdf-ack-worker pdf-ack-coordinator
   ```
4. Verify the services and trigger a small batch:
   ```bash
   docker compose -f compose.prod.yaml ps pdf-ack-rabbitmq pdf-ack-worker pdf-ack-coordinator
   docker compose -f compose.prod.yaml logs -f pdf-ack-coordinator pdf-ack-worker
   docker compose -f compose.prod.yaml exec pdf-ack-coordinator python main.py --limit 1
   ```

Watchtower updates both pipeline images from `:latest`. The model cache (`pdf-ack-model-cache`) and SQLite state (`pdf-ack-state`) survive container recreation. Do not reuse another stack's RabbitMQ volume (`pdf-ack-rabbitmq-data`); the broker initializes its user only on an empty volume.

### Strapi Deployment Requirements
- **Token scope.** The API token needs `api::publication.publication.update` (a Full-access token, as used by the seeding tool, works). Draft discovery additionally uses the same token to read `status=draft`.
- **Network reachability.** Production places all three pipeline services next to `strapi` on the same Compose network, so no external network or loopback exposure is needed. The standalone development stack in this directory still uses `host.docker.internal:1337`; that is a dev convenience only.
- **Scope of this stage.** This pipeline extracts and drafts acknowledgment text only. It does not verify that every project linked to the publication is acknowledged; that is the follow-up tracked in issue #161.

### Failure Propagation & Exit Codes
`coordinator_service/main.py` returns explicit process exit codes suitable for cron monitoring and CI/CD:
- **`0`**: Sync completed cleanly (all discovered papers succeeded or were safely skipped).
- **`1`**: Strapi discovery failed (`StrapiDiscoveryError`, e.g., missing `STRAPI_URL`, `401 Unauthorized`, network/5xx error), Strapi refused a draft acknowledgment writeback (`401`/`403`/`500`/`404`, including during `--drain-only` or pending retries), a task ended in `FAILED` (e.g., oversized PDF, PDF bytes changed after fingerprinting, worker crash after `MAX_TASK_RETRIES`), a `QUEUED` attempt exhausted its retry budget, or an unexpected exception occurred. Note that a non-zero exit only ends the single sync invocation; the coordinator container itself remains running in `cron -f` standby for the next scheduled or manual run.

---

## 3. Complete File Inventory

| Path | Component | Description |
|---|---|---|
| `docker-compose.yml` | Infrastructure | Declares the 3 services (`rabbitmq`, `worker_service`, `coordinator_service`) on private network `pdf_ack_internal` with `mem_limit`, healthchecks, required RabbitMQ credentials, and persistent volumes (`rabbitmq_data`, `sqlite_state_data`, `model_cache_data`). |
| `../../compose.prod.yaml` | Production | Adds `pdf-ack-rabbitmq`, `pdf-ack-worker`, and `pdf-ack-coordinator` to the production stack on the same network as Strapi, with GHCR images, memory limits, healthchecks, and persistent state/model-cache volumes. |
| `../../.github/workflows/deploy.yml` | CI/CD | Builds and pushes the `pdf-ack-worker` and `pdf-ack-coordinator` GHCR images when `services/pdf-ack-pipeline/**` changes. |
| `.env` / `sample.env` | Config | Environment variables for RabbitMQ, Strapi endpoints, memory limits, cron schedules, AI thresholds, SLM settings, PDF size cap, batch limits, and timeouts. |
| `.dockerignore` | Build | Prevents caches, `.venv`, model weights, and tests from being sent into Docker build contexts. |
| `.gitignore` | Git | Ignores `.env`, virtualenvs, runtime SQLite databases, and downloaded model weights. |
| `docs/` | Documentation | Contains architecture visual assets (`sequence.png`). |
| **`shared/`** | | **Shared common modules imported by both services** |
| `shared/config.py` | Config | Strongly-typed, immutable `PipelineConfig` dataclass and `load_config()` loader with safe defaults (empty Strapi/RabbitMQ credentials, `ACK_RUN_ON_STARTUP=false`, `MAX_PDF_SIZE_MB=50`). |
| `shared/http_utils.py` | HTTP Helpers | Shared bounded-streaming primitives (`STREAM_CHUNK_SIZE`, `PDFSizeLimitError`, `parse_content_length`, `is_http_url`) reused by coordinator and worker. |
| `shared/schemas.py` | Schemas | Pydantic models for queue contracts: `TaskMessage`, `ResultMessage`, `TaskStatus` (carrying `paper_id`, `file_hash`, and `attachment_version`). |
| `shared/queue_manager.py` | Messaging | RabbitMQ wrapper (Pika) with fail-fast credential validation, durable queues, persistent messages, passive queue inspection (`get_queue_message_count`), and configurable reconnect retries (`10 x 10s`). |
| **`coordinator_service/`** | | **Microservice 1: Orchestration, Strapi discovery/sync & DB state** |
| `coordinator_service/Dockerfile` | Docker | Minimal Python 3.12-slim image equipped with `cron`, `sqlite3`, and `entrypoint.sh`. |
| `coordinator_service/entrypoint.sh` | Entrypoint | Configures runtime environment, installs crontab, optionally triggers startup sync (`ACK_RUN_ON_STARTUP`), and executes `cron -f`. |
| `coordinator_service/main.py` | CLI Entrypoint | Entrypoint supporting `--limit`, `--drain-only`, `--list-db`, and `--pdf-url`, propagating discovery, task, and Strapi writeback failures to exit code `1`. |
| `coordinator_service/ack_sync.py` | Orchestrator | Core 1-by-1 sync loop: requires explicit Strapi target, skips unchanged attachments via `attachment_version`, enforces PDF size cap, dispatches tasks, syncs drafts to Strapi, propagates Strapi refusal failures, and recovers stale queued tasks. |
| `coordinator_service/state_tracker.py` | Database | SQLite3 WAL-mode state tracker (`processed_papers.db`) with `attachment_version` migration support and `QUEUED`, `COMPLETED`, `SYNCED_TO_STRAPI`, `FAILED` lifecycle. |
| `coordinator_service/result_consumer.py`| Consumer | Validates `(paper_id, file_hash, attachment_version)` identity, saves to SQLite3 first (`COMPLETED`), runs atomic draft-only Strapi sync, invalidates `STALE_ATTACHMENT` rows, and promotes confirmed rows to `SYNCED_TO_STRAPI`. |
| `coordinator_service/utils.py` | Utilities | `StrapiAckClient` (draft-first paginated discovery, published editorial ack check, atomic `POST /api/publications/{documentId}/acknowledgment-draft` writeback) and size-bounded streaming SHA-256 hashing (`PDFSizeLimitError`). |
| `coordinator_service/requirements.txt` | Dependencies | Lightweight dependencies: `pydantic`, `pika`, `httpx`, `python-dotenv`. |
| **`worker_service/`** | | **Microservice 2: On-demand watcher, PDF chunking, Two-Stage AI & SLM Cleanup** |
| `worker_service/Dockerfile` | Docker | CPU-optimized PyTorch image (no CUDA bloat), installs `watcher.py`, `main.py`, model data, and `entrypoint.sh`. |
| `worker_service/entrypoint.sh` | Entrypoint | Launches `watcher.py` in the foreground so the container stays lightweight while waking `main.py` on demand. |
| `worker_service/watcher.py` | Standby Daemon | Lightweight RabbitMQ queue monitor (zero AI imports) that spawns `worker_service/main.py` when tasks are queued and backs off cleanly on errors. |
| `worker_service/main.py` | Worker Loop | Consumes from `tasks_queue`, extracts acknowledgments via AI + SLM, publishes `ResultMessage` (with `attachment_version`) to `results_queue`, and exits after idle timeout to free RAM. |
| `worker_service/src/model_loader.py` | Model Loader | Shared cache-first loader (`local_files_only=True` with automatic download fallback) used by Bi-Encoder, Cross-Encoder, and SLM models. |
| `worker_service/src/pdf_chunker.py` | Chunker | PyMuPDF (fitz) integration: streams remote PDFs into RAM with strict `max_bytes` enforcement, selects page 1 and the tail 33%, and normalizes line wraps/hyphenations. |
| `worker_service/src/semantic_extractor.py`| AI Engine | Two-stage AI model: Stage 1 Bi-Encoder candidate retrieval + Stage 2 Cross-Encoder joint reranking. |
| `worker_service/src/slm_cleaner.py` | SLM Cleaner | Stage 3 Small Language Model (`Qwen/Qwen3.5-0.8B`, text-only mode with `enable_thinking=False`, CPU `bfloat16` with `float32` fallback) post-processor that removes PDF layout/OCR artifacts before DB storage. |
| `worker_service/semantic_data/` | Semantic Data | `semantic_anchors.json` (Stage 1), `semantic_queries.json` (Stage 2), and `slm_cleanup_prompt.txt` (Stage 3 system prompt). |
| `worker_service/requirements.txt` | Dependencies | AI dependencies: `torch` (CPU), `transformers`, `sentence-transformers`, `pymupdf`, `numpy`, `httpx`. |
| **`tests/`** | | **Comprehensive modular test suite** |
| `tests/tests.py` | Test Runner | Single master test runner executing all modular test suites (`--ai` for real model inference). |
| `tests/helpers.py` | Test Helpers | Multi-page PDF fixture generators, `InMemoryQueueBridge`, and isolated temporary test configs. |
| `tests/test_01_hashing_utils.py` | Unit Test | Verifies SHA-256 digests (bytes/file/URL streaming), `MAX_PDF_SIZE_MB` size caps, and Strapi media URL resolution. |
| `tests/test_02_state_tracker.py` | Unit Test | Verifies SQLite3 lifecycle (`QUEUED` → `COMPLETED` → `SYNCED_TO_STRAPI`), `attachment_version` skip/reprocess, schema migration, timeout retries, and hash-change detection. |
| `tests/test_03_config.py` | Unit Test | Verifies environment variable parsing, boolean/CSV helpers, and hardened safe defaults without `.env`. |
| `tests/test_04_pdf_chunker.py` | Unit Test | Verifies chunking, candidate page indexing, hyphen rejoining, RAM-only URL loading, and PDF size limit rejection. |
| `tests/test_05_strapi_client.py` | Unit Test | Verifies draft-first discovery, published editorial ack detection, atomic `POST .../acknowledgment-draft` outcome mapping (`updated_draft`, `preserved_existing`, `409 stale_attachment`, `404`, `403`/`500`), and strict draft URL matching. |
| `tests/test_06_queue_manager.py` | Unit Test | Verifies Pika serialization, queue declarations, fail-fast missing credential check, and 10x10s reconnect retry logic. |
| `tests/test_07_result_consumer.py` | Unit Test | Verifies result identity validation (`paper_id`/`file_hash`/`attachment_version`), SQLite-first persistence, Strapi sync promotion, refusal tracking, stale-attachment invalidation, and timeout handling. |
| `tests/test_08_ack_sync_integration.py`| Integration | Full 1-by-1 coordinator sync loop: pre-download skip, missing/failing Strapi discovery exit `1`, Strapi writeback refusal exit `1` (normal & `--drain-only`), stale attachment mid-run handling, oversized PDF failure exit `1`, auto-retry, and batch limits. |
| `tests/test_09_worker_loop.py` | Integration | Verifies worker loop termination, SLM artifact cleanup, CPU `bfloat16` loading + `float32` fallback, idle timeout, and lightweight `watcher.py` auto-wake/backoff behavior. |
| `tests/test_10_semantic_extractor_ai.py`| AI Test | Real Bi-Encoder + Cross-Encoder inference across EU grants, national grants, and footnotes. |
| `tests/test_11_static_config_consistency.py`| Static Sanity | Static checks ensuring config variables match across `sample.env`/`docker-compose.yml`, LF line endings, `WORKER_MEM_LIMIT=5g`, private Docker/security hardening, and no unauthorized Strapi writes. |

---

## 4. State Database Schema & Querying

The pipeline state database is stored at `/data/state/processed_papers.db` on the persistent Docker volume `sqlite_state_data` mounted into `pdf-ack-coordinator`.

### Schema (`processed_papers`)

```sql
CREATE TABLE IF NOT EXISTS processed_papers (
    paper_id TEXT PRIMARY KEY,             -- Exact Strapi publication documentId (or synthetic hash for --pdf-url)
    pdf_path TEXT NOT NULL DEFAULT '',     -- Full URL or path to the source PDF
    attachment_version TEXT NOT NULL DEFAULT '', -- Deterministic Strapi pdfFile version key for pre-download skip
    file_hash TEXT NOT NULL,               -- Exact SHA-256 fingerprint of the PDF
    status TEXT NOT NULL,                  -- 'QUEUED', 'COMPLETED', 'SYNCED_TO_STRAPI', or 'FAILED'
    acknowledgment_text TEXT,              -- Extracted & SLM-cleaned acknowledgment / funding text (or NULL)
    confidence_score REAL,                 -- Combined Bi-Encoder + Cross-Encoder confidence [0.0 - 1.0]
    retry_count INTEGER NOT NULL DEFAULT 0,-- Number of attempts dispatched
    error_message TEXT,                    -- Failure explanation if status == 'FAILED'
    queued_at REAL NOT NULL DEFAULT 0.0,   -- Unix timestamp when task was published to Queue 1
    completed_at TEXT,                     -- ISO 8601 UTC timestamp of final processing
    updated_at TEXT NOT NULL               -- ISO 8601 UTC timestamp of last status change
);

CREATE INDEX IF NOT EXISTS idx_processed_papers_status ON processed_papers(status);
```

### Querying via `pdf-ack-coordinator` Container

`pdf-ack-coordinator` ships with `sqlite3` pre-installed and stays running in lightweight `cron -f` standby. You can query the database directly from your host terminal without installing `sqlite3`:

```powershell
# View all processed papers (including attachment_version and Strapi sync status) in a tabular layout
docker exec -it pdf-ack-coordinator sqlite3 -header -column /data/state/processed_papers.db `
  "SELECT paper_id, status, attachment_version, ROUND(confidence_score, 3) AS score, retry_count, substr(acknowledgment_text, 1, 80) AS ack_preview FROM processed_papers;"

# View detailed multiline records including full acknowledgment text
docker exec -it pdf-ack-coordinator sqlite3 -line /data/state/processed_papers.db `
  "SELECT paper_id, pdf_path, attachment_version, status, confidence_score, acknowledgment_text, completed_at FROM processed_papers WHERE status IN ('COMPLETED', 'SYNCED_TO_STRAPI');"

# Open an interactive SQLite3 shell
docker exec -it pdf-ack-coordinator sqlite3 /data/state/processed_papers.db
```

### Querying via Coordinator CLI

The coordinator container also provides a built-in `--list-db` helper:

```powershell
docker exec -it pdf-ack-coordinator python main.py --list-db
```

---

## 5. Environment Variables Reference

All settings are configured in `.env` (copied from `sample.env`) and wired through `docker-compose.yml`:

| Variable | Default | Purpose |
|---|---|---|
| `RABBITMQ_HOST` | `rabbitmq` | Hostname of the private RabbitMQ broker on `pdf_ack_internal`. |
| `RABBITMQ_PORT` | `5672` | Internal AMQP port of the RabbitMQ broker (not published to host). |
| `RABBITMQ_USER` | *(required)* | Dedicated non-guest RabbitMQ username (enforced by Compose & `QueueManager`). |
| `RABBITMQ_PASSWORD` | *(required)* | Strong RabbitMQ password (enforced by Compose & `QueueManager`). |
| `RABBITMQ_VHOST` | `/` | RabbitMQ virtual host. |
| `RABBITMQ_RECONNECT_RETRIES` | `10` | Number of automatic RabbitMQ reconnection attempts on transient broker/network errors. |
| `RABBITMQ_RECONNECT_DELAY_SECONDS` | `10` | Seconds to wait between RabbitMQ reconnection attempts. |
| `TASKS_QUEUE_NAME` | `tasks_queue` | Queue 1: Coordinator → Worker task requests. |
| `RESULTS_QUEUE_NAME` | `results_queue` | Queue 2: Worker → Coordinator task outcomes. |
| `RABBITMQ_MEM_LIMIT` | `512m` | Docker `mem_limit` for the `rabbitmq` container. |
| `COORDINATOR_MEM_LIMIT` | `512m` | Docker `mem_limit` for the `coordinator_service` container. |
| `WORKER_MEM_LIMIT` | `5g` | Docker `mem_limit` for the `worker_service` container. |
| `STATE_DB_PATH` | `/data/state/processed_papers.db` | Absolute path to the SQLite3 state file inside containers. |
| `PDF_STORAGE_DIR` | `./data/pdfs` | Optional directory for local test PDFs. |
| `MODEL_CACHE_DIR` | `/app/worker_service/.model_cache` | Path for cached Transformer & SLM weights. |
| `STRAPI_URL` | *(required, empty)* | Explicit Strapi base URL (never defaults to production). |
| `PUBLIC_STRAPI_URL` | *(empty → falls back to `STRAPI_URL`)* | Base URL used to resolve relative Strapi media `/uploads/...` paths. |
| `STRAPI_INTERNAL_URL` | *(empty → falls back to `STRAPI_URL`)* | Optional internal Strapi API URL (e.g., `http://strapi:1337` or `http://host.docker.internal:1337`). |
| `STRAPI_API_TOKEN` | *(empty)* | Strapi API Bearer token with read/update permissions on `publications`. |
| `STRAPI_PAGE_SIZE` | `100` | Number of publications requested per Strapi pagination page. |
| `STRAPI_TIMEOUT_SECONDS` | `30` | HTTP request timeout when contacting Strapi. |
| `COMPUTE_SHA256_STREAM` | `true` | Streams remote PDFs in 64 KB RAM chunks to compute exact SHA-256 without saving to disk. |
| `MAX_PDF_SIZE_MB` | `50` | Maximum allowed PDF size in MB, enforced in both coordinator and worker (`0` = unlimited). |
| `ACK_TEST_PDF_URLS` | *(empty)* | Optional comma-separated PDF URLs or paths for standalone testing without Strapi. |
| `ACK_MAX_PAPERS_PER_RUN` | `0` | Batch limit: max new papers to process per run (`0` = unlimited; set e.g. `5` for batch testing). |
| `ACK_SYNC_CRON` | `0 2 * * 6` | Crontab expression for coordinator sync (default: Saturdays at 02:00 UTC). |
| `ACK_SYNC_TZ` | `UTC` | Timezone for the cron scheduler. |
| `ACK_RUN_ON_STARTUP` | `false` | Keeps startup idle by default; set `true` only if you want an immediate scan on container boot. |
| `WORKER_POLL_INTERVAL_SECONDS` | `5` | Interval (seconds) between passive queue polls in `watcher.py` and idle checks in `worker_service/main.py`. |
| `WORKER_IDLE_EXIT_SECONDS` | `60` | Seconds the active worker waits on an empty queue before exiting back to `watcher.py` standby. |
| `TASK_RETRY_TIMEOUT_SECONDS` | `300` | Max seconds coordinator waits for a worker response before marking a task stale for retry. |
| `MAX_TASK_RETRIES` | `3` | Maximum attempts allowed for a single paper before marking `FAILED`. |
| `COORDINATOR_RESULT_POLL_SECONDS` | `1.0` | Polling interval while coordinator waits for the current task's result. |
| `AI_BI_MODEL` | `all-MiniLM-L6-v2` | HuggingFace sentence transformer for Stage 1 candidate retrieval. |
| `AI_CROSS_MODEL` | `cross-encoder/ms-marco-MiniLM-L-6-v2` | Cross-encoder model for Stage 2 joint self-attention reranking. |
| `AI_CONFIDENCE_THRESHOLD` | `0.55` | Final acceptance threshold for extracted acknowledgment text. |
| `AI_BI_THRESHOLD` | `0.60` | Minimum Stage 1 Bi-Encoder similarity to proceed to Stage 2. |
| `AI_CROSS_THRESHOLD` | `0.05` | Minimum Stage 2 Cross-Encoder probability required. |
| `AI_TOP_K` | `5` | Maximum number of candidate paragraphs passed to Stage 2 reranking. |
| `AI_SLM_ENABLED` | `true` | Enables Stage 3 Small Language Model cleanup of PDF extraction artifacts. |
| `AI_SLM_MODEL` | `Qwen/Qwen3.5-0.8B` | HuggingFace CausalLM model used for Stage 3 artifact cleanup (text-only mode, CPU `bfloat16` with `float32` fallback). |
| `AI_SLM_PROMPT_FILE` | `./worker_service/semantic_data/slm_cleanup_prompt.txt` | Path to the system prompt file instructing the SLM cleaner. |
| `AI_SLM_MAX_NEW_TOKENS` | `512` | Maximum number of tokens generated by the SLM during cleanup. |
| `AI_SLM_TEMPERATURE` | `0.2` | Sampling temperature for the SLM (`0.2`). |

---

## 6. Operation & Testing Guide

### 1. Configure `.env`

From `services/pdf-ack-pipeline`, copy `sample.env` to `.env` and fill in the required values:

```powershell
Copy-Item sample.env .env
```

Minimum required settings in `.env`:
- `RABBITMQ_USER` (e.g., `ack_pipeline`) and a strong `RABBITMQ_PASSWORD`
- `STRAPI_URL`, `PUBLIC_STRAPI_URL`, and `STRAPI_INTERNAL_URL`:
  - Against a local Strapi running on your host machine: `http://host.docker.internal:1337`
  - Against a co-hosted Strapi container on a shared network: `http://strapi:1337`
- `STRAPI_API_TOKEN`: API token from Strapi Admin (**Settings → API Tokens**)

> **Note:** If you previously ran an older RabbitMQ volume with `guest/guest`, remove the old volume once (`docker volume rm pdf-ack-pipeline_rabbitmq_data`) before starting so RabbitMQ initializes with your new dedicated credentials.

### 2. Start the Pipeline

From `services/pdf-ack-pipeline`:

```powershell
docker compose up --build -d
```

Because `ACK_RUN_ON_STARTUP=false` by default, the stack comes up cleanly in standby:
- `pdf-ack-rabbitmq` runs privately on `pdf_ack_internal` with no ports bound on the host (`docker ps` shows empty `PORTS`).
- `pdf-ack-coordinator` waits in `cron -f`.
- `pdf-ack-worker` waits in lightweight `watcher.py` (~20 MB RAM, zero AI models loaded).

### 3. Monitor Live Execution

Watch both microservices process papers 1-by-1 with structured logs:

```powershell
docker compose logs -f coordinator_service worker_service
```

When a scheduled or manual batch runs, you will see:
1. `[PRODUCE -> tasks_queue] paper_id=...`
2. `[WATCHER WAKE] Detected 1 queued task(s) in 'tasks_queue'. Starting worker batch...`
3. `[WORKER START] -> [WORKER DONE] confidence=...`
4. `[PRODUCE -> results_queue] status=success`
5. `[STRAPI DRAFT UPDATED] documentId='...' | saved acknowledgment as draft`
6. `[SAVED TO SQLITE DB] paper_id='...' | status='SYNCED_TO_STRAPI'`
7. Once the queue stays empty for `WORKER_IDLE_EXIT_SECONDS`:
   - `[WATCHER STANDBY] Worker batch exited cleanly (code 0); AI memory released.`

Verify the idle footprint at rest:

```powershell
docker top pdf-ack-coordinator
docker top pdf-ack-worker
```

### 4. Batch Testing (5–10 Papers) vs. Full Production

- **Batch testing**: Pass `--limit 5` on the CLI (or set `ACK_MAX_PAPERS_PER_RUN=5` in `.env`). The coordinator dispatches up to 5 new papers, `watcher.py` wakes the worker automatically, drafts are updated in Strapi (appearing as `Modified` with the published version untouched), and both containers return to standby.
- **Full production sync**: Keep `ACK_MAX_PAPERS_PER_RUN=0` in `.env`. On each scheduled cron window, the coordinator scans Strapi drafts, skips publications already containing an `acknowledgment` (in draft or published) or unchanged `attachment_version` without re-downloading their PDFs, and processes only new or updated PDFs.

### 5. Run On-Demand CLI Operations

Run individual operations inside the running coordinator container without restarting Docker (`watcher.py` wakes the worker automatically whenever tasks are enqueued):

```powershell
# Run an on-demand batch of 5 publications from Strapi
docker exec -it pdf-ack-coordinator python main.py --limit 5

# Test extraction on a specific single PDF URL
docker exec -it pdf-ack-coordinator python main.py --pdf-url http://host.docker.internal:1337/uploads/sample_paper.pdf

# Drain any pending results from results_queue into SQLite3 and Strapi
docker exec -it pdf-ack-coordinator python main.py --drain-only

# List the current SQLite3 state database records
docker exec -it pdf-ack-coordinator python main.py --list-db
```

### 6. Run the Modular Test Suite

With your virtual environment activated (`.venv`), run tests from `services/pdf-ack-pipeline`:

```powershell
# 1. Fast tests (unit, integration, and static security/config consistency; runs in ~8 seconds)
python tests/tests.py

# 2. Fast tests + Real AI model inference tests (loads Bi-Encoder + Cross-Encoder on academic PDF fixtures)
python tests/tests.py --ai
```
