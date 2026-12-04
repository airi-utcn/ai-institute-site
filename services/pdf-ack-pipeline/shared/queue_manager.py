import logging
import time
from typing import Callable, Optional, TypeVar

import pika
from pika.adapters.blocking_connection import BlockingChannel

from .config import PipelineConfig, settings
from .schemas import ResultMessage, TaskMessage

logger = logging.getLogger(__name__)

T = TypeVar("T")

_RECONNECTABLE_ERRORS = (pika.exceptions.AMQPError, OSError)


class QueueManager:
    """Manages RabbitMQ connections and message exchange across tasks_queue and results_queue."""

    def __init__(
        self,
        config: PipelineConfig = settings,
        reconnect_retries: Optional[int] = None,
        reconnect_delay_seconds: Optional[float] = None,
        stop_check: Optional[Callable[[], bool]] = None,
    ) -> None:
        self.config = config
        self.reconnect_retries = (
            max(0, int(reconnect_retries))
            if reconnect_retries is not None
            else max(0, int(getattr(config, "rabbitmq_reconnect_retries", 10)))
        )
        self.reconnect_delay_seconds = (
            max(0.0, float(reconnect_delay_seconds))
            if reconnect_delay_seconds is not None
            else max(0.0, float(getattr(config, "rabbitmq_reconnect_delay_seconds", 10.0)))
        )
        self._stop_check = stop_check
        self._connection: Optional[pika.BlockingConnection] = None
        self._channel: Optional[BlockingChannel] = None

    def _sleep_before_retry(self) -> bool:
        """
        Sleeps for `reconnect_delay_seconds` before the next reconnection attempt.
        Returns False if aborted early via `stop_check`, True otherwise.
        """
        delay = self.reconnect_delay_seconds
        if delay <= 0:
            return not (self._stop_check and self._stop_check())

        if self._stop_check is None:
            time.sleep(delay)
            return True

        deadline = time.monotonic() + delay
        while True:
            if self._stop_check():
                return False
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return True
            time.sleep(min(0.5, remaining))

    def _get_channel(self) -> BlockingChannel:
        """Establishes or re-establishes connection and declares durable queues."""
        if self._connection is None or self._connection.is_closed:
            if not (self.config.rabbitmq_user or "").strip() or not (self.config.rabbitmq_password or "").strip():
                raise ValueError(
                    "RABBITMQ_USER and RABBITMQ_PASSWORD must be explicitly configured "
                    "(default guest credentials are disabled)."
                )
            credentials = pika.PlainCredentials(
                self.config.rabbitmq_user,
                self.config.rabbitmq_password,
            )
            parameters = pika.ConnectionParameters(
                host=self.config.rabbitmq_host,
                port=self.config.rabbitmq_port,
                virtual_host=self.config.rabbitmq_vhost,
                credentials=credentials,
                heartbeat=600,
                blocked_connection_timeout=300,
            )
            self._connection = pika.BlockingConnection(parameters)
            self._channel = self._connection.channel()

            # Ensure both queues exist and survive broker restarts
            self._channel.queue_declare(queue=self.config.tasks_queue, durable=True)
            self._channel.queue_declare(queue=self.config.results_queue, durable=True)

        elif self._channel is None or self._channel.is_closed:
            self._channel = self._connection.channel()
            self._channel.queue_declare(queue=self.config.tasks_queue, durable=True)
            self._channel.queue_declare(queue=self.config.results_queue, durable=True)

        return self._channel

    def _execute_with_retry(
        self,
        operation_name: str,
        operation: Callable[[BlockingChannel], T],
    ) -> T:
        """
        Executes a RabbitMQ channel operation with automatic reconnection.
        If a broker/socket error occurs, closes the broken connection and retries
        up to `reconnect_retries` times (default: 10), waiting `reconnect_delay_seconds`
        (default: 10s) between attempts.
        """
        max_retries = self.reconnect_retries

        for attempt in range(max_retries + 1):
            try:
                channel = self._get_channel()
                result = operation(channel)
                if attempt > 0:
                    logger.info(
                        "[RABBITMQ RECONNECTED] Operation '%s' succeeded on retry %d/%d.",
                        operation_name,
                        attempt,
                        max_retries,
                    )
                return result
            except _RECONNECTABLE_ERRORS as exc:
                self.close()
                if attempt >= max_retries:
                    logger.error(
                        "[RABBITMQ FAILED] Operation '%s' failed after %d reconnect retries: %s",
                        operation_name,
                        max_retries,
                        exc,
                    )
                    raise

                next_retry = attempt + 1
                logger.warning(
                    "[RABBITMQ RECONNECT] Operation '%s' failed (%s). Retry %d/%d in %.1fs...",
                    operation_name,
                    exc,
                    next_retry,
                    max_retries,
                    self.reconnect_delay_seconds,
                )
                if not self._sleep_before_retry():
                    logger.info(
                        "[RABBITMQ RECONNECT] Shutdown requested; aborting reconnect retries for '%s'.",
                        operation_name,
                    )
                    raise

        raise RuntimeError(f"Unreachable retry state for RabbitMQ operation '{operation_name}'")

    def ensure_connected(self) -> None:
        """Establishes the RabbitMQ connection and declares queues using the configured retry policy."""
        self._execute_with_retry("connect", lambda _ch: None)

    def get_queue_message_count(self, queue_name: Optional[str] = None) -> int:
        """Returns the number of ready messages currently waiting in `queue_name` (defaults to `tasks_queue`)."""
        target_queue = queue_name or self.config.tasks_queue

        def _check(channel: BlockingChannel) -> int:
            declared = channel.queue_declare(queue=target_queue, durable=True)
            method = getattr(declared, "method", None)
            count = getattr(method, "message_count", 0) if method is not None else 0
            return int(count or 0)

        return self._execute_with_retry(f"inspect:{target_queue}", _check)

    def _publish(self, queue_name: str, payload_json: str) -> None:
        body = payload_json.encode("utf-8")
        props = pika.BasicProperties(
            delivery_mode=pika.DeliveryMode.Persistent,
            content_type="application/json",
        )
        self._execute_with_retry(
            f"publish:{queue_name}",
            lambda channel: channel.basic_publish(
                exchange="",
                routing_key=queue_name,
                body=body,
                properties=props,
            ),
        )

    def _consume_one(self, queue_name: str) -> Optional[str]:
        method_frame, _, body = self._execute_with_retry(
            f"consume:{queue_name}",
            lambda channel: channel.basic_get(queue=queue_name, auto_ack=True),
        )
        if method_frame is None or body is None:
            return None
        return body.decode("utf-8")

    def push_task(self, task: TaskMessage) -> None:
        """Pushes a TaskMessage into tasks_queue (Queue 1)."""
        self._publish(self.config.tasks_queue, task.model_dump_json())
        logger.info(
            "[PRODUCE -> %s] paper_id='%s' | file='%s' | hash=%s...",
            self.config.tasks_queue,
            task.paper_id,
            task.pdf_path,
            task.file_hash[:12],
        )

    def pop_task(self) -> Optional[TaskMessage]:
        """Pops a single TaskMessage from tasks_queue (Queue 1), or returns None if empty."""
        raw_body = self._consume_one(self.config.tasks_queue)
        if raw_body is None:
            return None
        task = TaskMessage.model_validate_json(raw_body)
        logger.info(
            "[CONSUME <- %s] paper_id='%s' | file='%s' | hash=%s...",
            self.config.tasks_queue,
            task.paper_id,
            task.pdf_path,
            task.file_hash[:12],
        )
        return task

    def push_result(self, result: ResultMessage) -> None:
        """Pushes a ResultMessage into results_queue (Queue 2)."""
        self._publish(self.config.results_queue, result.model_dump_json())
        logger.info(
            "[PRODUCE -> %s] paper_id='%s' | status=%s | confidence=%s | hash=%s...",
            self.config.results_queue,
            result.paper_id,
            result.status.value,
            f"{result.confidence_score:.4f}" if result.confidence_score is not None else "None",
            result.file_hash[:12],
        )

    def pop_result(self) -> Optional[ResultMessage]:
        """Pops a single ResultMessage from results_queue (Queue 2), or returns None if empty."""
        raw_body = self._consume_one(self.config.results_queue)
        if raw_body is None:
            return None
        result = ResultMessage.model_validate_json(raw_body)
        logger.info(
            "[CONSUME <- %s] paper_id='%s' | status=%s | confidence=%s | hash=%s...",
            self.config.results_queue,
            result.paper_id,
            result.status.value,
            f"{result.confidence_score:.4f}" if result.confidence_score is not None else "None",
            result.file_hash[:12],
        )
        return result

    def close(self) -> None:
        """Cleanly closes the RabbitMQ channel and connection."""
        try:
            if self._channel and self._channel.is_open:
                self._channel.close()
        except Exception:
            pass
        try:
            if self._connection and self._connection.is_open:
                self._connection.close()
        except Exception:
            pass
        self._channel = None
        self._connection = None


# Default shared instance and module-level helper functions
_default_manager = QueueManager()


def push_task(task: TaskMessage) -> None:
    """Pushes a TaskMessage into tasks_queue (Queue 1)."""
    _default_manager.push_task(task)


def pop_task() -> Optional[TaskMessage]:
    """Pops a TaskMessage from tasks_queue (Queue 1), or returns None if the queue is empty."""
    return _default_manager.pop_task()


def push_result(result: ResultMessage) -> None:
    """Pushes a ResultMessage into results_queue (Queue 2)."""
    _default_manager.push_result(result)


def pop_result() -> Optional[ResultMessage]:
    """Pops a ResultMessage from results_queue (Queue 2), or returns None if the queue is empty."""
    return _default_manager.pop_result()
