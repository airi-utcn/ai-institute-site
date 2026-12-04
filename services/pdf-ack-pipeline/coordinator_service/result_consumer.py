import logging
import sys
import time
from pathlib import Path
from typing import Optional

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from shared.config import settings
from shared.queue_manager import QueueManager
from shared.schemas import ResultMessage, TaskStatus
from state_tracker import StateTracker
from utils import StrapiAckClient, StrapiSyncOutcome, is_http_url

logger = logging.getLogger(__name__)


def sync_record_to_strapi(
    paper_id: str,
    file_hash: str,
    acknowledgment_text: str,
    pdf_path: str,
    attachment_version: str,
    tracker: StateTracker,
    strapi_client: StrapiAckClient,
) -> bool:
    """
    Synchronizes an extracted acknowledgment to Strapi using strict document + attachment
    identity verification and draft-only updates:
    - When `paper_id` was discovered from Strapi (`attachment_version` present), writes ONLY
      to that exact `document_id` and verifies its current attachment version.
    - When `paper_id` is a synthetic CLI `--pdf-url` ID (`attachment_version` empty), resolves
      the unique owning publication by exact `/uploads/...` path (`$eq`), never by filename.
    - Marks the SQLite record as `SYNCED_TO_STRAPI` if the draft was updated or if existing
      editor-written acknowledgment text was preserved by the guard.
    """
    clean_ack = (acknowledgment_text or "").strip()
    if not clean_ack or not pdf_path or not is_http_url(pdf_path):
        return False

    target_doc_id = paper_id
    expected_att_ver = attachment_version or ""

    # Only synthetic CLI `--pdf-url` tasks lack a Strapi attachment_version; try exact URL match
    if not expected_att_ver:
        outcome = strapi_client.sync_publication_acknowledgment(
            document_id=target_doc_id,
            acknowledgment_text=clean_ack,
            expected_attachment_version="",
            expected_pdf_path=pdf_path,
        )
        if outcome == StrapiSyncOutcome.NOT_FOUND:
            matched = strapi_client.find_unique_publication_by_exact_pdf_url(pdf_path)
            if matched is None:
                return False
            target_doc_id, expected_att_ver = matched
            outcome = strapi_client.sync_publication_acknowledgment(
                document_id=target_doc_id,
                acknowledgment_text=clean_ack,
                expected_attachment_version=expected_att_ver,
                expected_pdf_path=pdf_path,
            )
    else:
        outcome = strapi_client.sync_publication_acknowledgment(
            document_id=target_doc_id,
            acknowledgment_text=clean_ack,
            expected_attachment_version=expected_att_ver,
            expected_pdf_path=pdf_path,
        )

    if outcome in (StrapiSyncOutcome.UPDATED_DRAFT, StrapiSyncOutcome.PRESERVED_EXISTING):
        return tracker.mark_as_synced_to_strapi(
            paper_id,
            expected_file_hash=file_hash,
        )

    return False


def apply_result_message(
    result: ResultMessage,
    tracker: StateTracker,
    strapi_client: Optional[StrapiAckClient] = None,
) -> bool:
    """
    Validates and applies a single ResultMessage from Queue 2 (`results_queue`):
    1. Verifies `result.paper_id`, `result.file_hash`, and `result.attachment_version`
       against the active SQLite3 record BEFORE persisting anything. Late/stale or
       unmatched results are discarded and return False.
    2. Saves the outcome in SQLite3 (`processed_papers.db`) with status='COMPLETED' (or 'FAILED').
    3. If `acknowledgment_text` is present and `strapi_client` is provided, safely syncs the
       extracted acknowledgment to the publication's draft in Strapi (without publishing pending
       edits or overwriting editorial text) and promotes SQLite3 status to 'SYNCED_TO_STRAPI'.
    """
    if not tracker.validate_result_identity(
        paper_id=result.paper_id,
        file_hash=result.file_hash,
        attachment_version=result.attachment_version,
    ):
        return False

    if result.status == TaskStatus.SUCCESS:
        tracker.mark_as_completed(
            paper_id=result.paper_id,
            file_hash=result.file_hash,
            ack_text=result.acknowledgment_text,
            score=result.confidence_score,
            pdf_path=result.pdf_path,
            attachment_version=result.attachment_version,
        )

        ack_text = (result.acknowledgment_text or "").strip()
        if ack_text and strapi_client is not None:
            record = tracker.get_record(result.paper_id) or {}
            resolved_pdf_path = result.pdf_path or record.get("pdf_path", "")
            resolved_att_ver = result.attachment_version or record.get("attachment_version", "")

            if resolved_pdf_path and is_http_url(resolved_pdf_path):
                sync_record_to_strapi(
                    paper_id=result.paper_id,
                    file_hash=result.file_hash,
                    acknowledgment_text=ack_text,
                    pdf_path=resolved_pdf_path,
                    attachment_version=resolved_att_ver,
                    tracker=tracker,
                    strapi_client=strapi_client,
                )
    else:
        tracker.mark_as_failed(
            paper_id=result.paper_id,
            file_hash=result.file_hash,
            error_message=result.error_message,
            pdf_path=result.pdf_path,
            attachment_version=result.attachment_version,
        )

    return True


def drain_results_queue(
    queue: QueueManager,
    tracker: StateTracker,
    strapi_client: Optional[StrapiAckClient] = None,
) -> int:
    """
    Drains all currently available messages in `results_queue` without blocking,
    validating identity before saving into SQLite3 and syncing to Strapi.
    Returns the number of valid results applied.
    """
    applied_count = 0
    while True:
        result = queue.pop_result()
        if result is None:
            break
        if apply_result_message(result=result, tracker=tracker, strapi_client=strapi_client):
            applied_count += 1
    return applied_count


def wait_for_paper_result(
    expected_paper_id: str,
    queue: QueueManager,
    tracker: StateTracker,
    timeout_seconds: Optional[int] = None,
    poll_interval: Optional[float] = None,
    strapi_client: Optional[StrapiAckClient] = None,
    expected_file_hash: Optional[str] = None,
    expected_attachment_version: Optional[str] = None,
) -> Optional[ResultMessage]:
    """
    Waits for a valid `ResultMessage` matching `(expected_paper_id, expected_file_hash,
    expected_attachment_version)` to arrive on `results_queue` (Queue 2) within `timeout_seconds`.
    Late/stale results for older hashes are safely discarded while continuing to wait.
    Returns the matching `ResultMessage` if received in time, or `None` on timeout.
    """
    timeout = timeout_seconds if timeout_seconds is not None else settings.task_retry_timeout_seconds
    interval = poll_interval if poll_interval is not None else settings.coordinator_result_poll_seconds
    deadline = time.monotonic() + max(1.0, float(timeout))

    while time.monotonic() < deadline:
        result = queue.pop_result()
        if result is None:
            time.sleep(interval)
            continue

        applied = apply_result_message(result=result, tracker=tracker, strapi_client=strapi_client)
        if not applied:
            continue

        if result.paper_id != expected_paper_id:
            continue

        if expected_file_hash is not None and result.file_hash != expected_file_hash:
            continue

        if (
            expected_attachment_version
            and result.attachment_version
            and result.attachment_version != expected_attachment_version
        ):
            continue

        return result

    return None
