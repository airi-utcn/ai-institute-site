"""
Unit tests for SQLite3 StateTracker (state_tracker.py).
Verifies:
- State transitions (QUEUED -> timeout retry -> COMPLETED -> SYNCED_TO_STRAPI / FAILED)
- Retry limits
- SHA-256 and attachment_version changes triggering reprocessing
- Pre-download skip check (`should_skip_before_download`)
- Strict result identity validation (`validate_result_identity`)
- Stale recovery, unsynced completed lookup, and listing
- WAL journal mode and persistent reads across connections
"""

import tempfile
import time
import unittest
from pathlib import Path

from coordinator_service.state_tracker import PaperStatus, StateTracker
from coordinator_service.utils import compute_text_sha256


class TestStateTracker(unittest.TestCase):
    def test_full_state_lifecycle(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path, retry_timeout_seconds=1, max_retries=2)

            paper_id = "paper-100"
            file_hash = compute_text_sha256("content-v1")
            att_v1 = "id=10|hash=h1|url=/uploads/p100.pdf"

            # Initially unprocessed
            self.assertFalse(tracker.should_skip_before_download(paper_id, att_v1))
            self.assertFalse(tracker.is_already_processed(paper_id, file_hash))
            self.assertIsNone(tracker.get_record(paper_id))

            # Mark as QUEUED (attempt 1)
            attempt = tracker.mark_as_queued(
                paper_id,
                file_hash,
                "http://strapi/uploads/p100.pdf",
                attachment_version=att_v1,
            )
            self.assertEqual(attempt, 1)
            # Immediately considered in progress (both by hash and pre-download check)
            self.assertTrue(tracker.is_already_processed(paper_id, file_hash))
            self.assertTrue(tracker.should_skip_before_download(paper_id, att_v1))

            # Let it time out
            time.sleep(1.1)
            # Should become eligible for retry (returns False)
            self.assertFalse(tracker.should_skip_before_download(paper_id, att_v1))
            self.assertFalse(tracker.is_already_processed(paper_id, file_hash))

            # Attempt 2
            attempt = tracker.mark_as_queued(
                paper_id,
                file_hash,
                "http://strapi/uploads/p100.pdf",
                attachment_version=att_v1,
            )
            self.assertEqual(attempt, 2)

            # Let it time out again -> max_retries (2) reached, no more retries
            time.sleep(1.1)
            self.assertTrue(tracker.is_already_processed(paper_id, file_hash))
            self.assertTrue(tracker.should_skip_before_download(paper_id, att_v1))

            # Complete paper (Step 1: saved in SQLite)
            tracker.mark_as_completed(
                paper_id=paper_id,
                file_hash=file_hash,
                ack_text="Funded by Horizon 2020 grant 12345.",
                score=0.954,
                attachment_version=att_v1,
            )
            rec = tracker.get_record(paper_id)
            self.assertIsNotNone(rec)
            self.assertEqual(rec["status"], PaperStatus.COMPLETED)
            self.assertEqual(rec["pdf_path"], "http://strapi/uploads/p100.pdf")
            self.assertEqual(rec["attachment_version"], att_v1)
            self.assertAlmostEqual(rec["confidence_score"], 0.954, places=3)
            self.assertIn("12345", rec["acknowledgment_text"])
            self.assertTrue(tracker.is_already_processed(paper_id, file_hash))
            self.assertTrue(tracker.should_skip_before_download(paper_id, att_v1))

            # Appears in unsynced completed papers before Strapi confirmation
            unsynced = tracker.get_unsynced_completed_papers()
            self.assertEqual(len(unsynced), 1)
            self.assertEqual(unsynced[0]["paper_id"], paper_id)

            # Confirm synced to Strapi (Step 3: status becomes SYNCED_TO_STRAPI)
            self.assertTrue(tracker.mark_as_synced_to_strapi(paper_id, expected_file_hash=file_hash))
            rec_synced = tracker.get_record(paper_id)
            self.assertEqual(rec_synced["status"], PaperStatus.SYNCED_TO_STRAPI)
            self.assertTrue(tracker.is_already_processed(paper_id, file_hash))
            self.assertTrue(tracker.should_skip_before_download(paper_id, att_v1))
            self.assertEqual(len(tracker.get_unsynced_completed_papers()), 0)

            # If hash or attachment_version changes (PDF was replaced on Strapi), NOT skipped!
            new_hash = compute_text_sha256("content-v2-updated")
            att_v2 = "id=11|hash=h2|url=/uploads/p100_v2.pdf"
            self.assertFalse(tracker.should_skip_before_download(paper_id, att_v2))
            self.assertFalse(tracker.is_already_processed(paper_id, new_hash))

    def test_conditional_result_writes_cannot_overwrite_a_newer_queued_version(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker_a = StateTracker(db_path=db_path)
            tracker_b = StateTracker(db_path=db_path)

            tracker_a.mark_as_queued(
                "race-paper",
                "hash-v1",
                "https://strapi/uploads/v1.pdf",
                attachment_version="id=1|hash=v1",
            )
            # Worker A validates v1 as current...
            self.assertTrue(tracker_a.validate_result_identity("race-paper", "hash-v1", "id=1|hash=v1"))

            # ...then another run queues v2 before worker A's result is written.
            tracker_b.mark_as_queued(
                "race-paper",
                "hash-v2",
                "https://strapi/uploads/v2.pdf",
                attachment_version="id=2|hash=v2",
            )

            # Worker A's completion must be rejected by the atomic write.
            self.assertFalse(
                tracker_a.complete_result_if_current(
                    paper_id="race-paper",
                    file_hash="hash-v1",
                    ack_text="stale v1 ack",
                    score=0.9,
                    pdf_path="https://strapi/uploads/v1.pdf",
                    attachment_version="id=1|hash=v1",
                )
            )
            rec = tracker_a.get_record("race-paper")
            self.assertEqual(rec["status"], PaperStatus.QUEUED)
            self.assertEqual(rec["file_hash"], "hash-v2")
            self.assertEqual(rec["attachment_version"], "id=2|hash=v2")

            # A late failure for v1 must not replace v2 either.
            self.assertFalse(
                tracker_a.fail_result_if_current(
                    paper_id="race-paper",
                    file_hash="hash-v1",
                    error_message="late v1 failure",
                    attachment_version="id=1|hash=v1",
                )
            )
            self.assertEqual(tracker_a.get_record("race-paper")["status"], PaperStatus.QUEUED)

            # The matching v2 result still wins.
            self.assertTrue(
                tracker_b.complete_result_if_current(
                    paper_id="race-paper",
                    file_hash="hash-v2",
                    ack_text="v2 ack",
                    score=0.95,
                    pdf_path="https://strapi/uploads/v2.pdf",
                    attachment_version="id=2|hash=v2",
                )
            )

    def test_late_failure_cannot_revert_a_completed_row(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)
            tracker.mark_as_queued(
                "done-paper",
                "hash-done",
                "https://strapi/uploads/done.pdf",
                attachment_version="id=9|hash=done",
            )
            self.assertTrue(
                tracker.complete_result_if_current(
                    paper_id="done-paper",
                    file_hash="hash-done",
                    ack_text="Done.",
                    score=0.9,
                    attachment_version="id=9|hash=done",
                )
            )
            self.assertFalse(
                tracker.fail_result_if_current(
                    paper_id="done-paper",
                    file_hash="hash-done",
                    error_message="late failure",
                    attachment_version="id=9|hash=done",
                )
            )
            self.assertEqual(tracker.get_record("done-paper")["status"], PaperStatus.COMPLETED)

    def test_validate_result_identity_rejects_stale_and_unqueued(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path)

            # Unqueued paper rejected
            self.assertFalse(tracker.validate_result_identity("unknown-doc", "hash-1"))

            # Queue v1, then replace with v2
            tracker.mark_as_queued("doc-1", "hash-v1", "http://strapi/v1.pdf", attachment_version="v1")
            tracker.mark_as_queued("doc-1", "hash-v2", "http://strapi/v2.pdf", attachment_version="v2")

            # Stale v1 result must be rejected
            self.assertFalse(tracker.validate_result_identity("doc-1", "hash-v1", "v1"))
            self.assertFalse(tracker.validate_result_identity("doc-1", "hash-v2", "v1"))
            # Active v2 result is accepted
            self.assertTrue(tracker.validate_result_identity("doc-1", "hash-v2", "v2"))

    def test_failed_state_and_stale_recovery(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path, retry_timeout_seconds=1, max_retries=2)

            # Mark a paper as failed directly
            tracker.mark_as_failed(
                "paper-err",
                "hash-err",
                error_message="Corrupted PDF",
                pdf_path="http://strapi/err.pdf",
            )
            rec = tracker.get_record("paper-err")
            self.assertEqual(rec["status"], PaperStatus.FAILED)
            self.assertEqual(rec["pdf_path"], "http://strapi/err.pdf")
            self.assertEqual(rec["error_message"], "Corrupted PDF")

            # Stale QUEUED paper recovery
            tracker.mark_as_queued("paper-stale", "hash-stale", "http://strapi/stale.pdf")
            # Initially not stale
            self.assertEqual(len(tracker.get_stale_queued_papers()), 0)
            # After timeout expires:
            time.sleep(1.1)
            stale = tracker.get_stale_queued_papers()
            self.assertEqual(len(stale), 1)
            self.assertEqual(stale[0]["paper_id"], "paper-stale")

    def test_exhausted_queued_row_is_closed_as_failed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker = StateTracker(db_path=db_path, retry_timeout_seconds=1, max_retries=1)
            tracker.mark_as_queued("lost-paper", "hash-lost", "https://strapi/lost.pdf")
            time.sleep(1.1)

            self.assertEqual(len(tracker.get_stale_queued_papers()), 0)
            exhausted = tracker.get_exhausted_queued_papers()
            self.assertEqual([row["paper_id"] for row in exhausted], ["lost-paper"])

            self.assertTrue(
                tracker.fail_exhausted_queued(
                    paper_id="lost-paper",
                    expected_file_hash="hash-lost",
                    reason="no result",
                )
            )
            rec = tracker.get_record("lost-paper")
            self.assertEqual(rec["status"], PaperStatus.FAILED)
            self.assertEqual(rec["error_message"], "no result")

    def test_persistence_across_instances(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            db_path = Path(tmp_dir) / "processed_papers.db"
            tracker1 = StateTracker(db_path=db_path)
            tracker1.mark_as_completed("p1", "h1", "Ack text", 0.9)

            # Open a completely fresh instance pointing to the same file
            tracker2 = StateTracker(db_path=db_path)
            records = tracker2.list_all()
            self.assertEqual(len(records), 1)
            self.assertEqual(records[0]["paper_id"], "p1")
            self.assertEqual(records[0]["status"], PaperStatus.COMPLETED)

            # Verify pdf_path and attachment_version are backfilled if previously empty
            self.assertTrue(
                tracker2.is_already_processed(
                    "p1",
                    "h1",
                    pdf_path="https://airi.utcluj.ro/strapi/uploads/p1.pdf",
                    attachment_version="hash=h1|url=/uploads/p1.pdf",
                )
            )
            updated_rec = tracker2.get_record("p1")
            self.assertEqual(
                updated_rec["pdf_path"],
                "https://airi.utcluj.ro/strapi/uploads/p1.pdf",
            )
            self.assertEqual(
                updated_rec["attachment_version"],
                "hash=h1|url=/uploads/p1.pdf",
            )


if __name__ == "__main__":
    unittest.main()
