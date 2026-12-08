"""Shared HTTP/PDF streaming primitives used by both coordinator_service and worker_service."""

from pathlib import Path
from typing import Any, Union
from urllib.parse import urlparse

STREAM_CHUNK_SIZE = 65536  # 64 KB chunks for bounded in-memory streaming


class PDFSizeLimitError(ValueError):
    """Raised when a PDF exceeds the configured MAX_PDF_SIZE_MB cap."""


def parse_content_length(headers: Any) -> int:
    """Parses the integer byte count from an HTTP Content-Length header, or 0 if absent/invalid."""
    if not headers:
        return 0
    raw_value = headers.get("content-length") or headers.get("Content-Length")
    if not raw_value:
        return 0
    try:
        return int(str(raw_value).strip())
    except (TypeError, ValueError):
        return 0


def is_http_url(source: Union[str, Path]) -> bool:
    """Returns True if the given source string is an HTTP or HTTPS URL."""
    if isinstance(source, Path):
        return False
    parsed = urlparse(str(source).strip())
    return parsed.scheme in ("http", "https")
