"""
Integration tests for the coordinator sync flow (ack_sync.py).
Tests the complete pipeline using in-memory queues:
- 1-by-1 paper dispatch
- Worker crash simulation and automatic retry
- Permanent failure after max retries
- ACK_MAX_PAPERS_PER_RUN batch limit stopping cleanly
- Stale QUEUED task recovery on startup
- Skipping already processed papers on second run WITHOUT downloading PDFs when Strapi media identity matches
- Skipping papers that already have editorial `acknowledgment` text in Strapi without downloading PDFs
- Full SQLite (COMPLETED) -> atomic Strapi draft POST -> SQLite (SYNCED_TO_STRAPI) flow
- Non-zero CLI exit code (1) whenever Strapi refuses a draft update (normal run, retry, or --drain-only)
- Clean handling of `STALE_ATTACHMENT` mid-run without writing stale text or blocking future uploads
"""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from helpers import InMemoryQueueBridge, create_sample_pdf_file, make_test_config
from coordinator_service.ack_sync import StrapiDiscoveryError, run_ack_sync
from coordinator_service import main as coordinator_main
from coordinator_service.state_tracker import PaperStatus, StateTracker
from coordinator_service.utils import PDFSizeLimitError, StrapiSyncOutcome
from shared.schemas import ResultMessage, TaskMessage, TaskStatus


def mock_worker_success(task: TaskMessage) -> ResultMessage:
    return ResultMessage(
        paper_id=task.paper_id,
        pdf_path=task.pdf_path,
        file_hash=task.file_hash,
        attachment_version=task.attachment_version,
        status=TaskStatus.SUCCESS,
        acknowledgment_text="Acknowledging support from National Research Grant 999.",
        confidence_score=0.92,
    )


class TestAckSyncIntegration(unittest.TestCase):
    def test_sync_with_auto_retry_and_skip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=0, retry_timeout=1, max_retries=3)

            pdf_path = cfg.pdf_storage_dir / "paper_alpha.pdf"
            create_sample_pdf_file(pdf_path, ack_text="Grant 999 support")

            tracker = StateTracker(
                db_path=cfg.state_db_path,
                retry_timeout_seconds=cfg.task_retry_timeout_seconds,
                max_retries=cfg.max_task_retries,
            )

            # Drop first attempt, succeed on second attempt
            bridge = InMemoryQueueBridge(
                worker_handler=mock_worker_success,
                auto_run_worker=True,
                fail_first_n_attempts=1,
            )

            # 1st run: should retry and succeed
            stats1 = run_ack_sync(config=cfg, tracker=tracker, queue=bridge)
            self.assertEqual(stats1["completed"], 1)
            self.assertEqual(stats1["skipped"], 0)
            self.assertEqual(stats1["failed"], 0)
            self.assertEqual(bridge.attempts_made, 2)

            # Check DB
            rec = tracker.get_record("paper_alpha")
            self.assertIsNotNone(rec)
            self.assertEqual(rec["status"], PaperStatus.COMPLETED)

            # 2nd run: should be skipped
            stats2 = run_ack_sync(config=cfg, tracker=tracker, queue=bridge)
            self.assertEqual(stats2["completed"], 0)
            self.assertEqual(stats2["skipped"], 1)
            self.assertEqual(bridge.attempts_made, 2)  # No new queue publish

    def test_sync_url_saves_to_sqlite_then_strapi_and_marks_synced(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            pdf_url = "https://airi.utcluj.ro/strapi/uploads/paper_horizon.pdf"
            cfg = make_test_config(
                tmp_path,
                max_papers=0,
                retry_timeout=1,
                max_retries=2,
                test_urls=(pdf_url,),
            )

            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            mock_strapi = MagicMock()
            # Synthetic `--pdf-url` ID is resolved through the exact URL lookup first;
            # no wasted POST to the synthetic documentId is made.
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.UPDATED_DRAFT
            mock_strapi.find_unique_publication_by_exact_pdf_url.return_value = (
                "real-strapi-doc-id",
                "id=42|hash=hz|url=/uploads/paper_horizon.pdf",
            )

            with patch("coordinator_service.ack_sync.resolve_pdf_hash", return_value="sha256-horizon-123"):
                stats = run_ack_sync(
                    config=cfg,
                    tracker=tracker,
                    queue=bridge,
                    strapi_client=mock_strapi,
                )

            self.assertEqual(stats["completed"], 1)
            self.assertEqual(stats["failed"], 0)
            mock_strapi.find_unique_publication_by_exact_pdf_url.assert_called_once_with(pdf_url)
            self.assertEqual(mock_strapi.sync_publication_acknowledgment.call_count, 1)

            records = tracker.list_all()
            self.assertEqual(len(records), 1)
            self.assertEqual(records[0]["pdf_path"], pdf_url)
            self.assertEqual(records[0]["status"], PaperStatus.SYNCED_TO_STRAPI)

    def test_strapi_writeback_refusal_counts_failed_and_exits_nonzero(self) -> None:
        """
        Reproduces the bug where Strapi refused the draft update (e.g. HTTP 403/500),
        the draft stayed blank, yet the coordinator exited with code 0.
        """
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=0, retry_timeout=1, max_retries=2)
            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            fixtures = [
                {
                    "paper_id": "doc-refused-403",
                    "title": "Refused Draft Paper",
                    "pdf_path": "https://airi.utcluj.ro/strapi/uploads/refused.pdf",
                    "strapi_hash": "ref_hash",
                    "attachment_version": "id=7|hash=ref_hash|url=/uploads/refused.pdf",
                    "has_existing_acknowledgment": False,
                }
            ]

            mock_strapi = MagicMock()
            mock_strapi.iter_publications_with_pdfs.side_effect = lambda: iter(fixtures)
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.ERROR

            with patch("coordinator_service.ack_sync.resolve_pdf_hash", return_value="sha256-refused"):
                with self.assertLogs("coordinator_service.ack_sync", level="ERROR"):
                    stats = run_ack_sync(
                        config=cfg,
                        tracker=tracker,
                        queue=bridge,
                        strapi_client=mock_strapi,
                    )

            self.assertEqual(stats["failed"], 1)
            self.assertEqual(stats["completed"], 0)
            # Worker should NOT be retried when extraction succeeded and only Strapi refused
            self.assertEqual(bridge.attempts_made, 1)
            rec = tracker.get_record("doc-refused-403")
            self.assertEqual(rec["status"], PaperStatus.COMPLETED)

            # Verify CLI main() returns exit code 1
            with (
                patch.object(coordinator_main, "settings", cfg),
                patch.object(coordinator_main, "build_strapi_client", return_value=mock_strapi),
                patch.object(coordinator_main, "run_ack_sync", return_value=stats),
            ):
                exit_code = coordinator_main.main([])
                self.assertEqual(exit_code, 1)

            # Verify subsequent `--drain-only` retrying the unsynced COMPLETED row also exits 1!
            with (
                patch.object(coordinator_main, "settings", cfg),
                patch.object(coordinator_main, "build_strapi_client", return_value=mock_strapi),
                patch.object(coordinator_main, "QueueManager", return_value=bridge),
            ):
                drain_exit = coordinator_main.main(["--drain-only"])
                self.assertEqual(drain_exit, 1)

    def test_failed_pending_writeback_is_not_retried_twice_in_the_same_run(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=1, retry_timeout=1, max_retries=2)
            tracker = StateTracker(db_path=cfg.state_db_path)
            pdf_url = "https://airi.utcluj.ro/strapi/uploads/already.pdf"
            att_ver = "id=5|hash=already|url=/uploads/already.pdf"

            tracker.mark_as_queued("doc-already", "hash-already", pdf_url, attachment_version=att_ver)
            tracker.mark_as_completed(
                "doc-already",
                "hash-already",
                "Existing extracted acknowledgment.",
                0.9,
                pdf_path=pdf_url,
                attachment_version=att_ver,
            )

            bridge = InMemoryQueueBridge(auto_run_worker=False)
            fixtures = [
                {
                    "paper_id": "doc-already",
                    "title": "Already extracted",
                    "pdf_path": pdf_url,
                    "strapi_hash": "already",
                    "attachment_version": att_ver,
                    "has_existing_acknowledgment": False,
                }
            ]
            mock_strapi = MagicMock()
            mock_strapi.iter_publications_with_pdfs.side_effect = lambda: iter(fixtures)
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.ERROR

            with self.assertLogs("coordinator_service.ack_sync", level="ERROR"):
                stats = run_ack_sync(
                    config=cfg,
                    tracker=tracker,
                    queue=bridge,
                    strapi_client=mock_strapi,
                )

            # The pending-sync pass attempts the writeback; discovery must not post it again.
            self.assertEqual(mock_strapi.sync_publication_acknowledgment.call_count, 1)
            self.assertEqual(stats["failed"], 1)
            self.assertEqual(tracker.get_record("doc-already")["status"], PaperStatus.COMPLETED)

    def test_stale_attachment_mid_run_skips_and_invalidates_sqlite_row(self) -> None:
        """
        Reproduces the case where an editor removes or replaces a PDF from the draft while
        the worker is processing it: Strapi returns 409 STALE_ATTACHMENT, draft stays blank,
        and the stale SQLite row is invalidated so re-attaching a PDF works cleanly.
        """
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=0, retry_timeout=1, max_retries=2)
            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            fixtures = [
                {
                    "paper_id": "doc-removed-midrun",
                    "title": "PDF Removed Mid-Run",
                    "pdf_path": "https://airi.utcluj.ro/strapi/uploads/old_midrun.pdf",
                    "strapi_hash": "old_hash",
                    "attachment_version": "id=21|hash=old_hash|url=/uploads/old_midrun.pdf",
                    "has_existing_acknowledgment": False,
                }
            ]

            mock_strapi = MagicMock()
            mock_strapi.iter_publications_with_pdfs.side_effect = lambda: iter(fixtures)
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.STALE_ATTACHMENT

            with patch("coordinator_service.ack_sync.resolve_pdf_hash", return_value="sha256-old"):
                stats = run_ack_sync(
                    config=cfg,
                    tracker=tracker,
                    queue=bridge,
                    strapi_client=mock_strapi,
                )

            self.assertEqual(stats["skipped"], 1)
            self.assertEqual(stats["completed"], 0)
            self.assertEqual(stats["failed"], 0)
            rec = tracker.get_record("doc-removed-midrun")
            self.assertEqual(rec["status"], PaperStatus.FAILED)
            self.assertEqual(tracker.get_unsynced_completed_papers(), [])

    def test_limit_rescan_skips_unchanged_and_editor_curated_strapi_pdfs_without_downloading(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=0)

            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            fixtures = [
                {
                    "paper_id": "doc-fixture-1",
                    "title": "Fixture One",
                    "pdf_path": "https://airi.utcluj.ro/strapi/uploads/f1.pdf",
                    "strapi_hash": "f1_hash",
                    "attachment_version": "id=1|hash=f1_hash|url=/uploads/f1.pdf",
                    "has_existing_acknowledgment": False,
                },
                {
                    "paper_id": "doc-fixture-2",
                    "title": "Fixture Two",
                    "pdf_path": "https://airi.utcluj.ro/strapi/uploads/f2.pdf",
                    "strapi_hash": "f2_hash",
                    "attachment_version": "id=2|hash=f2_hash|url=/uploads/f2.pdf",
                    "has_existing_acknowledgment": False,
                },
                {
                    "paper_id": "doc-editor-curated",
                    "title": "Already Has Editorial Ack",
                    "pdf_path": "https://airi.utcluj.ro/strapi/uploads/f3.pdf",
                    "strapi_hash": "f3_hash",
                    "attachment_version": "id=3|hash=f3_hash|url=/uploads/f3.pdf",
                    "has_existing_acknowledgment": True,
                },
            ]

            mock_strapi = MagicMock()
            mock_strapi.iter_publications_with_pdfs.side_effect = lambda: iter(fixtures)
            mock_strapi.sync_publication_acknowledgment.return_value = StrapiSyncOutcome.UPDATED_DRAFT

            # Initial sync downloads ONLY the 2 papers without existing acknowledgments (skips doc-editor-curated)
            with patch(
                "coordinator_service.ack_sync.resolve_pdf_hash",
                side_effect=["sha256-f1", "sha256-f2"],
            ) as mock_hash:
                stats1 = run_ack_sync(
                    config=cfg,
                    tracker=tracker,
                    queue=bridge,
                    strapi_client=mock_strapi,
                )
                self.assertEqual(stats1["completed"], 2)
                self.assertEqual(stats1["skipped"], 1)
                self.assertEqual(mock_hash.call_count, 2)

            # Subsequent `--limit 1` rescan must NOT download ANY unchanged PDFs!
            with patch("coordinator_service.ack_sync.resolve_pdf_hash") as mock_hash_rescan:
                stats2 = run_ack_sync(
                    config=cfg,
                    max_papers=1,
                    tracker=tracker,
                    queue=bridge,
                    strapi_client=mock_strapi,
                )
                self.assertEqual(stats2["completed"], 0)
                self.assertEqual(stats2["skipped"], 3)
                mock_hash_rescan.assert_not_called()

            # Now update ONLY Fixture Two's attachment in Strapi -> rescan downloads ONLY Fixture Two!
            fixtures[1] = {
                "paper_id": "doc-fixture-2",
                "title": "Fixture Two Updated",
                "pdf_path": "https://airi.utcluj.ro/strapi/uploads/f2_v2.pdf",
                "strapi_hash": "f2_v2_hash",
                "attachment_version": "id=4|hash=f2_v2_hash|url=/uploads/f2_v2.pdf",
                "has_existing_acknowledgment": False,
            }
            with patch(
                "coordinator_service.ack_sync.resolve_pdf_hash",
                return_value="sha256-f2-v2",
            ) as mock_hash_update:
                stats3 = run_ack_sync(
                    config=cfg,
                    max_papers=1,
                    tracker=tracker,
                    queue=bridge,
                    strapi_client=mock_strapi,
                )
                self.assertEqual(stats3["skipped"], 1)
                self.assertEqual(stats3["completed"], 1)
                mock_hash_update.assert_called_once()

    def test_sync_max_papers_limit(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            # Limit to 2 papers per run
            cfg = make_test_config(tmp_path, max_papers=2)

            for i in range(4):
                p = cfg.pdf_storage_dir / f"paper_{i:02d}.pdf"
                create_sample_pdf_file(p, ack_text=f"Ack {i}")

            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            # First run processes exactly 2 papers
            stats1 = run_ack_sync(config=cfg, tracker=tracker, queue=bridge)
            self.assertEqual(stats1["completed"], 2)

            # Second run processes the remaining 2 papers
            stats2 = run_ack_sync(config=cfg, tracker=tracker, queue=bridge)
            self.assertEqual(stats2["completed"], 2)
            self.assertEqual(stats2["skipped"], 2)

            self.assertEqual(len(tracker.list_all()), 4)

    def test_stale_queued_recovery(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=0, retry_timeout=0)

            pdf_path = cfg.pdf_storage_dir / "interrupted.pdf"
            create_sample_pdf_file(pdf_path, ack_text="Ack interrupted")

            tracker = StateTracker(db_path=cfg.state_db_path, retry_timeout_seconds=0)
            # Insert a stale QUEUED record simulating a crash mid-run
            tracker.mark_as_queued("interrupted", "dummy_hash", str(pdf_path))

            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)
            stats = run_ack_sync(config=cfg, tracker=tracker, queue=bridge)

            self.assertEqual(stats["completed"], 1)
            rec = tracker.get_record("interrupted")
            self.assertEqual(rec["status"], PaperStatus.COMPLETED)

    def test_unreachable_strapi_raises_discovery_error_and_exits_nonzero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=0)
            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            mock_strapi = MagicMock()
            mock_strapi.api_url = "http://unreachable-strapi:1337/api"
            mock_strapi.iter_publications_with_pdfs.side_effect = ConnectionError("Connection refused")

            with self.assertLogs("coordinator_service.ack_sync", level="ERROR"):
                with self.assertRaises(StrapiDiscoveryError):
                    run_ack_sync(
                        config=cfg,
                        tracker=tracker,
                        queue=bridge,
                        strapi_client=mock_strapi,
                    )

            # Verify coordinator CLI main() propagates discovery failure as exit code 1
            with (
                patch.object(coordinator_main, "settings", cfg),
                patch.object(coordinator_main, "build_strapi_client", return_value=mock_strapi),
                patch.object(coordinator_main, "run_ack_sync", side_effect=StrapiDiscoveryError("Strapi down")),
            ):
                exit_code = coordinator_main.main([])
                self.assertEqual(exit_code, 1)

    def test_missing_strapi_target_raises_discovery_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            base_cfg = make_test_config(tmp_path, max_papers=0)
            cfg = type(base_cfg)(
                **{
                    **base_cfg.__dict__,
                    "strapi_url": "",
                    "strapi_internal_url": "",
                    "public_strapi_url": "",
                }
            )
            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            with self.assertRaises(StrapiDiscoveryError) as ctx:
                run_ack_sync(config=cfg, tracker=tracker, queue=bridge)
            self.assertIn("STRAPI_URL", str(ctx.exception))

    def test_processing_failure_exits_nonzero_in_cli(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            cfg = make_test_config(tmp_path, max_papers=1, retry_timeout=1, max_retries=1)
            pdf_path = cfg.pdf_storage_dir / "orphan_paper.pdf"
            create_sample_pdf_file(pdf_path, ack_text="Grant 123")

            tracker = StateTracker(
                db_path=cfg.state_db_path,
                retry_timeout_seconds=1,
                max_retries=1,
            )
            # No worker consuming tasks -> times out and fails
            bridge = InMemoryQueueBridge(worker_handler=None, auto_run_worker=False)

            stats = run_ack_sync(config=cfg, tracker=tracker, queue=bridge)
            self.assertEqual(stats["failed"], 1)
            self.assertEqual(stats["completed"], 0)

            with (
                patch.object(coordinator_main, "settings", cfg),
                patch.object(coordinator_main, "build_strapi_client", return_value=MagicMock()),
                patch.object(coordinator_main, "run_ack_sync", return_value=stats),
            ):
                exit_code = coordinator_main.main([])
                self.assertEqual(exit_code, 1)

    def test_oversized_pdf_rejected_before_and_during_download(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            base_cfg = make_test_config(tmp_path, max_papers=0)
            cfg = type(base_cfg)(**{**base_cfg.__dict__, "max_pdf_size_mb": 10.0})

            tracker = StateTracker(db_path=cfg.state_db_path)
            bridge = InMemoryQueueBridge(worker_handler=mock_worker_success)

            # Case 1: Strapi metadata reports pdf_size_kb = 15 MB (> 10 MB) -> rejected BEFORE download
            fixtures = [
                {
                    "paper_id": "doc-huge-meta",
                    "title": "Huge Book PDF",
                    "pdf_path": "https://airi.utcluj.ro/strapi/uploads/huge_book.pdf",
                    "strapi_hash": "huge_hash",
                    "attachment_version": "id=10|hash=huge_hash|url=/uploads/huge_book.pdf",
                    "pdf_size_kb": 15360.0,
                    "has_existing_acknowledgment": False,
                },
                {
                    "paper_id": "doc-huge-stream",
                    "title": "Unreported Huge PDF",
                    "pdf_path": "https://airi.utcluj.ro/strapi/uploads/huge_stream.pdf",
                    "strapi_hash": "huge_stream_hash",
                    "attachment_version": "id=11|hash=huge_stream_hash|url=/uploads/huge_stream.pdf",
                    "pdf_size_kb": None,
                    "has_existing_acknowledgment": False,
                },
            ]

            mock_strapi = MagicMock()
            mock_strapi.iter_publications_with_pdfs.return_value = iter(fixtures)

            with patch(
                "coordinator_service.ack_sync.resolve_pdf_hash",
                side_effect=PDFSizeLimitError("Exceeded 10 MB limit"),
            ) as mock_hash:
                stats = run_ack_sync(
                    config=cfg,
                    tracker=tracker,
                    queue=bridge,
                    strapi_client=mock_strapi,
                )

            # Only the 2nd paper (without pdf_size_kb) even attempted resolve_pdf_hash
            self.assertEqual(mock_hash.call_count, 1)
            self.assertEqual(stats["failed"], 2)
            self.assertEqual(stats["completed"], 0)
            self.assertEqual(tracker.get_record("doc-huge-meta")["status"], PaperStatus.FAILED)
            self.assertIn("MAX_PDF_SIZE_MB", tracker.get_record("doc-huge-meta")["error_message"])
            self.assertEqual(tracker.get_record("doc-huge-stream")["status"], PaperStatus.FAILED)


if __name__ == "__main__":
    unittest.main()
