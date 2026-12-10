"""
Integration tests for worker_service lifecycle and batch loop (worker_service/main.py).
Verifies:
- Worker process_task returns SUCCESS or FAILED with clean exception handling
- Worker process_task invokes SLMCleaner when enabled and falls back cleanly
- SLMCleaner uses torch.bfloat16 on CPU to cut memory footprint in half, with float32 fallback
- Worker loop exits cleanly when max_papers limit is reached
- Worker loop exits after worker_idle_exit_seconds when the queue is empty
"""

import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import torch

from helpers import WORKER_DIR, create_sample_pdf_file
from shared.schemas import ResultMessage, TaskMessage, TaskStatus
from worker_service.main import process_task, run_worker
from worker_service.watcher import run_watcher
from worker_service.src.slm_cleaner import SLMCleaner


class _LoopGuard(BaseException):
    """
    Raised by the mocked queue after too many polls. It bypasses the worker's
    `except Exception` retry handler, so a broken exit condition fails the test
    instead of hanging it forever.
    """


class TestWorkerLoop(unittest.TestCase):
    def test_process_task_success_and_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            pdf_path = Path(tmp_dir) / "doc.pdf"
            create_sample_pdf_file(pdf_path, ack_text="Supported by grant ABC.")

            mock_extractor = MagicMock()
            mock_extractor.extract.return_value = [
                {"text": "Supported by grant ABC.", "confidence": 0.88}
            ]

            task = TaskMessage(
                paper_id="doc-1",
                pdf_path=str(pdf_path),
                file_hash=hashlib.sha256(pdf_path.read_bytes()).hexdigest(),
            )
            res = process_task(task, mock_extractor)

            self.assertEqual(res.status, TaskStatus.SUCCESS)
            self.assertEqual(res.acknowledgment_text, "Supported by grant ABC.")
            self.assertAlmostEqual(res.confidence_score, 0.88, places=2)

    def test_process_task_rejects_changed_pdf_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            pdf_path = Path(tmp_dir) / "doc.pdf"
            create_sample_pdf_file(pdf_path, ack_text="Supported by grant ABC.")

            mock_extractor = MagicMock()
            task = TaskMessage(
                paper_id="doc-changed",
                pdf_path=str(pdf_path),
                file_hash="0" * 64,  # coordinator fingerprinted a different byte stream
            )
            res = process_task(task, mock_extractor)

            self.assertEqual(res.status, TaskStatus.FAILED)
            self.assertIn("integrity mismatch", res.error_message or "")
            mock_extractor.extract.assert_not_called()

    def test_process_task_accepts_media_identity_without_byte_verification(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            pdf_path = Path(tmp_dir) / "doc.pdf"
            create_sample_pdf_file(pdf_path, ack_text="Supported by grant ABC.")
            mock_extractor = MagicMock()
            mock_extractor.extract.return_value = [{"text": "Supported by grant ABC.", "confidence": 0.8}]
            task = TaskMessage(
                paper_id="doc-media",
                pdf_path=str(pdf_path),
                file_hash="sha256-of-strapi-media-hash",
                file_hash_kind="media",
            )
            res = process_task(task, mock_extractor)
            self.assertEqual(res.status, TaskStatus.SUCCESS)

    def test_process_task_with_slm_cleaner(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            pdf_path = Path(tmp_dir) / "doc.pdf"
            create_sample_pdf_file(pdf_path, ack_text="Sup- ported by grant ABC. Page 12")

            mock_extractor = MagicMock()
            mock_extractor.extract.return_value = [
                {"text": "Sup- ported by grant ABC. Page 12", "confidence": 0.91}
            ]

            mock_slm = MagicMock()
            mock_slm.enabled = True
            mock_slm.clean.return_value = "Supported by grant ABC."

            task = TaskMessage(
                paper_id="doc-slm",
                pdf_path=str(pdf_path),
                file_hash=hashlib.sha256(pdf_path.read_bytes()).hexdigest(),
            )
            res = process_task(task, mock_extractor, mock_slm)

            self.assertEqual(res.status, TaskStatus.SUCCESS)
            self.assertEqual(res.acknowledgment_text, "Supported by grant ABC.")
            mock_slm.clean.assert_called_once_with("Sup- ported by grant ABC. Page 12")

    def test_slm_cleaner_strip_artifacts(self) -> None:
        cleaner = SLMCleaner(enabled=False)
        self.assertTrue(len(cleaner.system_prompt) > 20)
        self.assertEqual(cleaner.clean("Raw text with artifact"), "Raw text with artifact")
        self.assertEqual(
            SLMCleaner._strip_artifacts("assistant\nClean acknowledgment text."),
            "Clean acknowledgment text.",
        )
        self.assertEqual(
            SLMCleaner._strip_artifacts("```\nClean acknowledgment text.\n```"),
            "Clean acknowledgment text.",
        )

    def test_slm_cleaner_prefers_bfloat16_on_cpu_with_float32_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            # 1. Default CPU load uses torch.bfloat16
            seen_dtypes = []

            def fake_load_ok(_model_name, **kwargs):
                seen_dtypes.append(kwargs.get("torch_dtype"))
                model = MagicMock()
                model.to.return_value = model
                return model

            cleaner_bf16 = SLMCleaner(cache_dir=Path(tmp_dir), device="cpu")
            with (
                patch("worker_service.src.slm_cleaner.AutoTokenizer.from_pretrained", return_value=MagicMock()),
                patch("worker_service.src.slm_cleaner.AutoModelForCausalLM.from_pretrained", side_effect=fake_load_ok),
            ):
                cleaner_bf16._ensure_model_loaded()

            self.assertEqual(seen_dtypes, [torch.bfloat16])
            self.assertEqual(cleaner_bf16._loaded_dtype, torch.bfloat16)

            # 2. If bfloat16 load fails on CPU, falls back automatically to torch.float32
            fallback_dtypes = []

            def fake_load_bf16_unsupported(_model_name, **kwargs):
                dt = kwargs.get("torch_dtype")
                fallback_dtypes.append(dt)
                if dt == torch.bfloat16:
                    raise RuntimeError("bfloat16 not supported on this CPU")
                model = MagicMock()
                model.to.return_value = model
                return model

            cleaner_fp32 = SLMCleaner(cache_dir=Path(tmp_dir), device="cpu")
            with (
                patch("worker_service.src.slm_cleaner.AutoTokenizer.from_pretrained", return_value=MagicMock()),
                patch(
                    "worker_service.src.slm_cleaner.AutoModelForCausalLM.from_pretrained",
                    side_effect=fake_load_bf16_unsupported,
                ),
            ):
                cleaner_fp32._ensure_model_loaded()

            self.assertIn(torch.bfloat16, fallback_dtypes)
            self.assertEqual(fallback_dtypes[-1], torch.float32)
            self.assertEqual(cleaner_fp32._loaded_dtype, torch.float32)

    def test_process_task_no_acknowledgment_found(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            pdf_path = Path(tmp_dir) / "doc.pdf"
            create_sample_pdf_file(pdf_path, ack_text=None)

            mock_extractor = MagicMock()
            mock_extractor.extract.return_value = []

            task = TaskMessage(
                paper_id="doc-2",
                pdf_path=str(pdf_path),
                file_hash=hashlib.sha256(pdf_path.read_bytes()).hexdigest(),
            )
            res = process_task(task, mock_extractor)

            # A PDF without acknowledgments is still a successful run, just with no text
            self.assertEqual(res.status, TaskStatus.SUCCESS)
            self.assertIsNone(res.acknowledgment_text)
            self.assertIsNone(res.confidence_score)

    def test_process_task_handles_corrupt_file_cleanly(self) -> None:
        mock_extractor = MagicMock()
        task = TaskMessage(paper_id="bad", pdf_path="missing_file.pdf", file_hash="bad_hash")

        # Capture the expected error log instead of letting the traceback spam the console
        with self.assertLogs("worker_service", level="ERROR") as captured:
            res = process_task(task, mock_extractor)

        self.assertEqual(res.status, TaskStatus.FAILED)
        self.assertIn("PDF file not found", res.error_message)
        self.assertTrue(any("paper_id='bad'" in line for line in captured.output))
        mock_extractor.extract.assert_not_called()

    @patch("worker_service.main.time.sleep", return_value=None)
    @patch("worker_service.main.SLMCleaner")
    @patch("worker_service.main.SemanticExtractor")
    @patch("worker_service.main.QueueManager")
    def test_worker_exits_on_max_papers_limit(self, mock_qm_cls, mock_ext_cls, mock_slm_cls, _sleep) -> None:
        mock_qm = MagicMock()
        mock_qm_cls.return_value = mock_qm
        mock_slm_cls.return_value.max_new_tokens = 512
        mock_slm_cls.return_value.temperature = 0.2

        # 3 tasks available, then an empty queue, then a hard guard so nothing can hang
        tasks = [
            TaskMessage(paper_id=f"p{i}", pdf_path="doc.pdf", file_hash=f"h{i}")
            for i in range(3)
        ]
        mock_qm.pop_task.side_effect = tasks + [None] * 50 + [_LoopGuard()]

        with patch("worker_service.main.process_task") as mock_proc:
            mock_proc.return_value = ResultMessage(
                paper_id="p", file_hash="h", status=TaskStatus.SUCCESS
            )
            processed = run_worker(max_papers=2, idle_exit_seconds=0.01)

        # Must stop after exactly 2 tasks, leaving the 3rd in the queue
        self.assertEqual(processed, 2)
        self.assertEqual(mock_qm.push_result.call_count, 2)
        self.assertEqual(mock_qm.pop_task.call_count, 2)
        mock_qm.close.assert_called_once()

    @patch("worker_service.main.SLMCleaner")
    @patch("worker_service.main.SemanticExtractor")
    @patch("worker_service.main.QueueManager")
    def test_worker_exits_on_idle_timeout(self, mock_qm_cls, mock_ext_cls, mock_slm_cls) -> None:
        mock_qm = MagicMock()
        mock_qm_cls.return_value = mock_qm
        mock_slm_cls.return_value.max_new_tokens = 512
        mock_slm_cls.return_value.temperature = 0.2
        # Empty queue; the guard fires after ~200 polls (~10s) if idle exit is broken
        mock_qm.pop_task.side_effect = [None] * 200 + [_LoopGuard()]

        with patch("worker_service.main.settings") as mock_settings:
            mock_settings.worker_poll_interval_seconds = 0.05
            mock_settings.ai_confidence_threshold = 0.55
            mock_settings.max_pdf_size_mb = 50.0
            mock_settings.ai_bi_threshold = 0.60
            mock_settings.ai_cross_threshold = 0.05
            mock_settings.ai_top_k = 5
            processed = run_worker(max_papers=0, idle_exit_seconds=0.1)

        self.assertEqual(processed, 0)
        self.assertLess(mock_qm.pop_task.call_count, 20)
        mock_qm.push_result.assert_not_called()
        mock_qm.close.assert_called_once()

    def test_watcher_wakes_worker_on_queued_tasks_and_stays_idle_when_empty(self) -> None:
        mock_qm = MagicMock()
        # Cycle 1: empty (0), Cycle 2: 2 tasks queued -> spawns worker, Cycle 3: empty (0)
        mock_qm.get_queue_message_count.side_effect = [0, 2, 0]
        launcher = MagicMock(return_value=0)

        batches = run_watcher(
            queue=mock_qm,
            worker_launcher=launcher,
            poll_interval_seconds=0.0,
            error_backoff_seconds=0.0,
            max_cycles=3,
        )

        self.assertEqual(batches, 1)
        launcher.assert_called_once()
        self.assertGreaterEqual(mock_qm.close.call_count, 2)

    def test_watcher_backs_off_when_worker_exits_nonzero(self) -> None:
        mock_qm = MagicMock()
        mock_qm.get_queue_message_count.side_effect = [1, 0]
        launcher = MagicMock(return_value=1)

        with patch("worker_service.watcher._sleep_interruptible") as mock_sleep:
            batches = run_watcher(
                queue=mock_qm,
                worker_launcher=launcher,
                poll_interval_seconds=0.5,
                error_backoff_seconds=5.0,
                max_cycles=2,
            )

        self.assertEqual(batches, 1)
        # First sleep is error backoff (5.0s) after worker exit code 1
        self.assertEqual(mock_sleep.call_args_list[0][0][0], 5.0)

    def test_watcher_stays_lightweight_with_no_ai_imports(self) -> None:
        watcher_src = (WORKER_DIR / "watcher.py").read_text(encoding="utf-8")
        for heavy_pkg in ("torch", "transformers", "sentence_transformers", "pymupdf", "fitz"):
            self.assertNotIn(f"import {heavy_pkg}", watcher_src)
            self.assertNotIn(f"from {heavy_pkg}", watcher_src)


if __name__ == "__main__":
    unittest.main()
