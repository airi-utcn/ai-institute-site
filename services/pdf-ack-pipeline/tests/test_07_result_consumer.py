"""
Unit tests for result_consumer.py in coordinator_service.
Verifies:
- apply_result_message validates `(paper_id, file_hash, attachment_version)` against SQLite
  BEFORE persisting anything, rejecting late/stale hashes and unqueued papers
- apply_result_message saves to SQLite3 first (COMPLETED), then syncs to Strapi via exact
  `documentId` + `attachment_version` (`UPDATED_DRAFT` / `PRESERVED_EXISTING`) and promotes
  SQLite3 status to SYNCED_TO_STRAPI
- Strapi refusal (`ERROR` / `NOT_FOUND`) leaves SQLite at COMPLETED and reports failure to callers
- Strapi `STALE_ATTACHMENT` invalidates the stale SQLite row so future runs aren't blocked
- Papers without acknowledgment_text remain COMPLETED in SQLite3 without calling Strapi
- drain_results_queue drains multiple pending messages and tracks Strapi sync failures
- wait_for_paper_result ignores late/stale hashes for the same paper_id and returns the matching hash
"""

import tempfile
import unittest
from pathlib import Path
from typing import List
from unittest.mock import MagicMock

from helpers import InMemoryQueueBridge
from coordinator_service.result_consumer import (
    apply_result_message,
    drain_results_queue,
    wait_for_paper_result,
)
from coordinator_service.state_tracker import PaperStatus, StateTracker
from coordinator_service.utils import StrapiSyncOutcome
from shared.schemas import ResultMessage, TaskStatus


class TestResultConsumer(unittest.TestCase):
    def test_apply_result_success_syncs_to_strapi_and_confirms_in_sqlite(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)

            mock_strapi = MagicMock()
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.UPDATED_DRAFT

            # 1. Paper WITH acknowledgment -> queued first, saved in SQLite, synced to Strapi draft, confirmed as SYNCED_TO_STRAPI
            tracker.mark_as_queued(
                "strapi-doc-123",
                "hash-succ",
                "https://airi.utcluj.ro/strapi/uploads/succ.pdf",
                attachment_version="id=1|hash=succ",
            )
            success_res = ResultMessage(
                paper_id="strapi-doc-123",
                pdf_path="https://airi.utcluj.ro/strapi/uploads/succ.pdf",
                file_hash="hash-succ",
                attachment_version="id=1|hash=succ",
                status=TaskStatus.SUCCESS,
                acknowledgment_text="Thank you European Commission.",
                confidence_score=0.94,
            )
            outcomes: List[StrapiSyncOutcome] = []
            self.assertTrue(
                apply_result_message(
                    success_res,
                    tracker,
                    strapi_client=mock_strapi,
                    sync_outcomes=outcomes,
                )
            )
            self.assertEqual(outcomes, [StrapiSyncOutcome.UPDATED_DRAFT])

            mock_strapi.sync_publication_acknowledgment.assert_called_once_with(
                document_id="strapi-doc-123",
                acknowledgment_text="Thank you European Commission.",
                expected_attachment_version="id=1|hash=succ",
                expected_pdf_path="https://airi.utcluj.ro/strapi/uploads/succ.pdf",
            )
            rec = tracker.get_record("strapi-doc-123")
            self.assertIsNotNone(rec)
            self.assertEqual(rec["status"], PaperStatus.SYNCED_TO_STRAPI)
            self.assertEqual(rec["pdf_path"], "https://airi.utcluj.ro/strapi/uploads/succ.pdf")
            self.assertAlmostEqual(rec["confidence_score"], 0.94, places=2)

            # 2. Paper WITHOUT acknowledgment -> stays COMPLETED in SQLite, no Strapi call made
            mock_strapi.reset_mock()
            tracker.mark_as_queued(
                "paper-no-ack",
                "hash-no-ack",
                "https://airi.utcluj.ro/strapi/uploads/no_ack.pdf",
            )
            no_ack_res = ResultMessage(
                paper_id="paper-no-ack",
                pdf_path="https://airi.utcluj.ro/strapi/uploads/no_ack.pdf",
                file_hash="hash-no-ack",
                status=TaskStatus.SUCCESS,
                acknowledgment_text=None,
                confidence_score=None,
            )
            self.assertTrue(apply_result_message(no_ack_res, tracker, strapi_client=mock_strapi))
            mock_strapi.sync_publication_acknowledgment.assert_not_called()
            rec_no_ack = tracker.get_record("paper-no-ack")
            self.assertEqual(rec_no_ack["status"], PaperStatus.COMPLETED)

            # 3. Failed paper -> marked FAILED
            tracker.mark_as_queued(
                "paper-fail",
                "hash-fail",
                "https://airi.utcluj.ro/strapi/uploads/fail.pdf",
            )
            fail_res = ResultMessage(
                paper_id="paper-fail",
                pdf_path="https://airi.utcluj.ro/strapi/uploads/fail.pdf",
                file_hash="hash-fail",
                status=TaskStatus.FAILED,
                error_message="Encrypted PDF document",
            )
            self.assertTrue(apply_result_message(fail_res, tracker, strapi_client=mock_strapi))

            rec_fail = tracker.get_record("paper-fail")
            self.assertIsNotNone(rec_fail)
            self.assertEqual(rec_fail["status"], PaperStatus.FAILED)
            self.assertEqual(rec_fail["pdf_path"], "https://airi.utcluj.ro/strapi/uploads/fail.pdf")
            self.assertEqual(rec_fail["error_message"], "Encrypted PDF document")

    def test_strapi_refusal_leaves_completed_and_reports_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)
            bridge = InMemoryQueueBridge(auto_run_worker=False)

            mock_strapi = MagicMock()
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.ERROR

            tracker.mark_as_queued(
                "doc-refused",
                "hash-refused",
                "https://airi.utcluj.ro/strapi/uploads/refused.pdf",
                attachment_version="id=5|hash=refused",
            )
            bridge.push_result(
                ResultMessage(
                    paper_id="doc-refused",
                    pdf_path="https://airi.utcluj.ro/strapi/uploads/refused.pdf",
                    file_hash="hash-refused",
                    attachment_version="id=5|hash=refused",
                    status=TaskStatus.SUCCESS,
                    acknowledgment_text="Funded by Horizon Europe.",
                    confidence_score=0.95,
                )
            )

            failed_ids: List[str] = []
            drained = drain_results_queue(
                bridge,
                tracker,
                strapi_client=mock_strapi,
                failed_paper_ids=failed_ids,
            )
            self.assertEqual(drained, 1)
            self.assertEqual(failed_ids, ["doc-refused"])
            rec = tracker.get_record("doc-refused")
            self.assertEqual(rec["status"], PaperStatus.COMPLETED)

    def test_stale_attachment_invalidates_sqlite_record(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)

            mock_strapi = MagicMock()
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.STALE_ATTACHMENT

            tracker.mark_as_queued(
                "doc-removed-pdf",
                "hash-old",
                "https://airi.utcluj.ro/strapi/uploads/old.pdf",
                attachment_version="id=8|hash=old",
            )
            res = ResultMessage(
                paper_id="doc-removed-pdf",
                pdf_path="https://airi.utcluj.ro/strapi/uploads/old.pdf",
                file_hash="hash-old",
                attachment_version="id=8|hash=old",
                status=TaskStatus.SUCCESS,
                acknowledgment_text="Stale ack from removed PDF.",
                confidence_score=0.91,
            )
            outcomes: List[StrapiSyncOutcome] = []
            self.assertTrue(
                apply_result_message(
                    res,
                    tracker,
                    strapi_client=mock_strapi,
                    sync_outcomes=outcomes,
                )
            )
            self.assertEqual(outcomes, [StrapiSyncOutcome.STALE_ATTACHMENT])
            rec = tracker.get_record("doc-removed-pdf")
            # Must NOT remain COMPLETED or SYNCED_TO_STRAPI!
            self.assertEqual(rec["status"], PaperStatus.FAILED)
            self.assertIn("Stale attachment", rec["error_message"])
            self.assertEqual(tracker.get_unsynced_completed_papers(), [])

    def test_late_stale_result_cannot_overwrite_newer_queued_hash(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)
            bridge = InMemoryQueueBridge(auto_run_worker=False)

            mock_strapi = MagicMock()
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.UPDATED_DRAFT

            # Queue old version first, then re-queue new version for the same paper_id
            tracker.mark_as_queued(
                "doc-77",
                "old-hash-v1",
                "https://airi.utcluj.ro/strapi/uploads/v1.pdf",
                attachment_version="id=10|hash=v1",
            )
            tracker.mark_as_queued(
                "doc-77",
                "new-hash-v2",
                "https://airi.utcluj.ro/strapi/uploads/v2.pdf",
                attachment_version="id=11|hash=v2",
            )

            # Deliver late v1 result first, followed by current v2 result
            bridge.push_result(
                ResultMessage(
                    paper_id="doc-77",
                    pdf_path="https://airi.utcluj.ro/strapi/uploads/v1.pdf",
                    file_hash="old-hash-v1",
                    attachment_version="id=10|hash=v1",
                    status=TaskStatus.SUCCESS,
                    acknowledgment_text="Outdated grant text from v1.",
                    confidence_score=0.95,
                )
            )
            bridge.push_result(
                ResultMessage(
                    paper_id="doc-77",
                    pdf_path="https://airi.utcluj.ro/strapi/uploads/v2.pdf",
                    file_hash="new-hash-v2",
                    attachment_version="id=11|hash=v2",
                    status=TaskStatus.SUCCESS,
                    acknowledgment_text="Fresh grant text from v2.",
                    confidence_score=0.98,
                )
            )

            matched = wait_for_paper_result(
                expected_paper_id="doc-77",
                queue=bridge,
                tracker=tracker,
                timeout_seconds=1,
                poll_interval=0.02,
                strapi_client=mock_strapi,
                expected_file_hash="new-hash-v2",
                expected_attachment_version="id=11|hash=v2",
            )

            self.assertIsNotNone(matched)
            self.assertEqual(matched.file_hash, "new-hash-v2")
            # Strapi must ONLY be called once with v2's acknowledgment, never v1!
            mock_strapi.sync_publication_acknowledgment.assert_called_once_with(
                document_id="doc-77",
                acknowledgment_text="Fresh grant text from v2.",
                expected_attachment_version="id=11|hash=v2",
                expected_pdf_path="https://airi.utcluj.ro/strapi/uploads/v2.pdf",
            )
            rec = tracker.get_record("doc-77")
            self.assertEqual(rec["file_hash"], "new-hash-v2")
            self.assertEqual(rec["attachment_version"], "id=11|hash=v2")
            self.assertEqual(rec["acknowledgment_text"], "Fresh grant text from v2.")
            self.assertEqual(rec["status"], PaperStatus.SYNCED_TO_STRAPI)

    def test_drain_results_queue(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)
            bridge = InMemoryQueueBridge(auto_run_worker=False)

            for i in range(3):
                tracker.mark_as_queued(f"paper-{i}", f"hash-{i}", f"http://strapi/p{i}.pdf")
                bridge.push_result(
                    ResultMessage(
                        paper_id=f"paper-{i}",
                        file_hash=f"hash-{i}",
                        status=TaskStatus.SUCCESS,
                        acknowledgment_text=f"Ack {i}",
                        confidence_score=0.9,
                    )
                )

            # Also push an unqueued rogue result -> must be ignored
            bridge.push_result(
                ResultMessage(
                    paper_id="rogue-untracked",
                    file_hash="hash-rogue",
                    status=TaskStatus.SUCCESS,
                    acknowledgment_text="Rogue ack",
                    confidence_score=0.9,
                )
            )

            drained = drain_results_queue(bridge, tracker)
            self.assertEqual(drained, 3)
            self.assertEqual(len(tracker.list_all()), 3)
            self.assertIsNone(tracker.get_record("rogue-untracked"))

    def test_wait_for_paper_result_timeout(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)
            bridge = InMemoryQueueBridge(auto_run_worker=False)

            # Looking for p99 which is not in queue; should return None after timeout
            res = wait_for_paper_result(
                expected_paper_id="p99",
                queue=bridge,
                tracker=tracker,
                timeout_seconds=0.2,
                poll_interval=0.05,
            )
            self.assertIsNone(res)


if __name__ == "__main__":
    unittest.main()
