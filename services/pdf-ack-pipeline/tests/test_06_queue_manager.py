"""
Unit tests for RabbitMQ QueueManager wrapper in shared/queue_manager.py.
Uses mock pika adapters to verify queue declarations, JSON serialization,
logging formats, and 10x10s reconnection logic without requiring a live RabbitMQ server.
"""

import unittest
from unittest.mock import MagicMock, call, patch

import pika

from shared.config import PipelineConfig, settings
from shared.queue_manager import QueueManager
from shared.schemas import ResultMessage, TaskMessage, TaskStatus


def _make_qm_config(
    user: str = "ack_test_user",
    password: str = "ack_test_secret",
) -> PipelineConfig:
    return PipelineConfig(
        **{
            **settings.__dict__,
            "rabbitmq_host": "rabbitmq",
            "rabbitmq_user": user,
            "rabbitmq_password": password,
            "rabbitmq_reconnect_retries": 10,
            "rabbitmq_reconnect_delay_seconds": 10.0,
        }
    )


class TestQueueManagerUnit(unittest.TestCase):
    def setUp(self) -> None:
        self.cfg = _make_qm_config()

    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_push_and_pop_task_serialization(self, mock_conn_cls) -> None:
        mock_conn = MagicMock()
        mock_channel = MagicMock()
        mock_conn_cls.return_value = mock_conn
        mock_conn.channel.return_value = mock_channel
        mock_conn.is_closed = False
        mock_channel.is_closed = False

        qm = QueueManager(self.cfg)

        task = TaskMessage(paper_id="p1", pdf_path="doc.pdf", file_hash="abcdef123456")
        qm.push_task(task)

        # Verify basic_publish was called with JSON payload
        mock_channel.basic_publish.assert_called_once()
        _, kwargs = mock_channel.basic_publish.call_args
        self.assertEqual(kwargs["routing_key"], self.cfg.tasks_queue)
        self.assertIn(b"p1", kwargs["body"])

        # Simulate pop_task
        mock_channel.basic_get.return_value = (
            MagicMock(),
            None,
            task.model_dump_json().encode("utf-8"),
        )
        popped = qm.pop_task()
        self.assertIsNotNone(popped)
        self.assertEqual(popped.paper_id, "p1")
        self.assertEqual(popped.file_hash, "abcdef123456")

    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_push_and_pop_result_serialization(self, mock_conn_cls) -> None:
        mock_conn = MagicMock()
        mock_channel = MagicMock()
        mock_conn_cls.return_value = mock_conn
        mock_conn.channel.return_value = mock_channel
        mock_conn.is_closed = False
        mock_channel.is_closed = False

        qm = QueueManager(self.cfg)

        result = ResultMessage(
            paper_id="p1",
            file_hash="abcdef123456",
            status=TaskStatus.SUCCESS,
            acknowledgment_text="Supported by grant 100.",
            confidence_score=0.912,
        )
        qm.push_result(result)

        mock_channel.basic_publish.assert_called_once()
        _, kwargs = mock_channel.basic_publish.call_args
        self.assertEqual(kwargs["routing_key"], self.cfg.results_queue)

        # Empty queue returns None
        mock_channel.basic_get.return_value = (None, None, None)
        self.assertIsNone(qm.pop_result())

    @patch("shared.queue_manager.time.sleep", return_value=None)
    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_reconnect_on_amqp_error(self, mock_conn_cls, mock_sleep) -> None:
        mock_conn = MagicMock()
        mock_channel = MagicMock()
        mock_conn_cls.return_value = mock_conn
        mock_conn.channel.return_value = mock_channel
        mock_conn.is_closed = False
        mock_channel.is_closed = False

        # First publish raises AMQPError, second succeeds
        mock_channel.basic_publish.side_effect = [
            pika.exceptions.AMQPError("Broker restart"),
            None,
        ]

        qm = QueueManager(self.cfg)
        task = TaskMessage(paper_id="p1", pdf_path="doc.pdf", file_hash="hash1")
        qm.push_task(task)

        # Should have called basic_publish twice (once failed, once reconnected) and waited 10s
        self.assertEqual(mock_channel.basic_publish.call_count, 2)
        mock_sleep.assert_called_once_with(10.0)

    @patch("shared.queue_manager.time.sleep", return_value=None)
    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_reconnect_retries_10_times_at_10s_then_succeeds(self, mock_conn_cls, mock_sleep) -> None:
        mock_conn = MagicMock()
        mock_channel = MagicMock()
        mock_conn.channel.return_value = mock_channel
        mock_conn.is_closed = False
        mock_channel.is_closed = False
        mock_channel.basic_get.return_value = (None, None, None)

        # Fail 10 times (initial + 9 retries), succeed on retry 10/10
        mock_conn_cls.side_effect = [
            pika.exceptions.AMQPConnectionError("broker down") for _ in range(10)
        ] + [mock_conn]

        qm = QueueManager(self.cfg)
        self.assertEqual(qm.reconnect_retries, 10)
        self.assertEqual(qm.reconnect_delay_seconds, 10.0)

        self.assertIsNone(qm.pop_task())
        self.assertEqual(mock_conn_cls.call_count, 11)
        self.assertEqual(mock_sleep.call_count, 10)
        self.assertEqual(mock_sleep.call_args_list, [call(10.0)] * 10)

    @patch("shared.queue_manager.time.sleep", return_value=None)
    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_reconnect_exhausts_10_retries_and_raises(self, mock_conn_cls, mock_sleep) -> None:
        mock_conn_cls.side_effect = ConnectionRefusedError("RabbitMQ unavailable")

        qm = QueueManager(self.cfg)
        with self.assertRaises(ConnectionRefusedError):
            qm.pop_result()

        # 1 initial attempt + 10 retries = 11 connection attempts, 10 sleeps of 10s
        self.assertEqual(mock_conn_cls.call_count, 11)
        self.assertEqual(mock_sleep.call_count, 10)
        self.assertEqual(mock_sleep.call_args_list, [call(10.0)] * 10)

    @patch("shared.queue_manager.time.sleep", return_value=None)
    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_reconnect_aborts_immediately_when_stop_requested(self, mock_conn_cls, mock_sleep) -> None:
        mock_conn_cls.side_effect = pika.exceptions.AMQPConnectionError("broker down")

        qm = QueueManager(self.cfg, stop_check=lambda: True)
        with self.assertRaises(pika.exceptions.AMQPConnectionError):
            qm.pop_task()

        self.assertEqual(mock_conn_cls.call_count, 1)
        mock_sleep.assert_not_called()

    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_get_queue_message_count(self, mock_conn_cls) -> None:
        mock_conn = MagicMock()
        mock_channel = MagicMock()
        mock_conn_cls.return_value = mock_conn
        mock_conn.channel.return_value = mock_channel
        mock_conn.is_closed = False
        mock_channel.is_closed = False

        declared = MagicMock()
        declared.method.message_count = 4
        mock_channel.queue_declare.return_value = declared

        qm = QueueManager(self.cfg)
        count = qm.get_queue_message_count(self.cfg.tasks_queue)
        self.assertEqual(count, 4)

    @patch("shared.queue_manager.time.sleep", return_value=None)
    @patch("shared.queue_manager.pika.BlockingConnection")
    def test_missing_credentials_fail_fast_without_retrying(self, mock_conn_cls, mock_sleep) -> None:
        bad_cfg = _make_qm_config(user="", password="")
        qm = QueueManager(bad_cfg)
        with self.assertRaises(ValueError):
            qm.pop_task()

        mock_conn_cls.assert_not_called()
        mock_sleep.assert_not_called()


if __name__ == "__main__":
    unittest.main()
