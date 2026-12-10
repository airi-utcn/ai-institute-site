import hashlib
import logging
import math
import sys
from pathlib import Path
from typing import List, Tuple, Union

import httpx

PIPELINE_ROOT = Path(__file__).resolve().parent.parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from shared.http_utils import (
    PDFSizeLimitError,
    STREAM_CHUNK_SIZE as DOWNLOAD_CHUNK_SIZE,
    is_http_url as _is_url,
    parse_content_length as _parse_content_length,
)

try:
    import pymupdf
except ImportError:
    import fitz as pymupdf

logger = logging.getLogger(__name__)

# Blocks shorter than this (e.g., "Acknowledgments", "VI. FUNDING") are treated as titles
# and merged into the paragraph immediately following them.
MAX_TITLE_LENGTH = 45


def _is_soft_hyphen_break(previous_line: str, next_line: str) -> bool:
    """
    Decides whether a trailing hyphen is a PDF line-break artifact (rejoin the word) or a
    meaningful part of an identifier/compound (keep the hyphen).

    Grant identifiers and acronyms such as `PN-III-P4-ID-PCE-2020-0001`, `EU-funded` or
    `Horizon-Europe` have an uppercase letter or digit on at least one side, so preserving
    those is far safer than dropping the hyphen. Only lowercase-to-lowercase breaks are
    treated as soft hyphenation.
    """
    left = previous_line.rstrip()
    right = next_line.lstrip()
    if not left.endswith("-") or len(left) < 2 or not right:
        return False

    char_before = left[-2]
    char_after = right[0]
    if char_before.isupper() or char_before.isdigit() or char_after.isupper() or char_after.isdigit():
        return False
    return char_after.islower()


def clean_paragraph(text: str) -> str:
    """
    Normalizes a paragraph extracted from a PDF:
    - Joins words split by a soft hyphen at a line break
    - Preserves hyphens that are part of grant IDs and capitalized compounds
    - Collapses line breaks and multiple spaces into a single space
    """
    if not text:
        return ""

    # 1. Rejoin only soft hyphenation; keep identifier/compound hyphens intact
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    merged_lines: List[str] = []

    for line in lines:
        if merged_lines and merged_lines[-1].endswith("-"):
            if _is_soft_hyphen_break(merged_lines[-1], line):
                # Soft line-break hyphen: drop it and rejoin the split word.
                merged_lines[-1] = merged_lines[-1].rstrip()[:-1] + line.lstrip()
            else:
                # Identifier/compound hyphen: keep it and join without inserting a space.
                merged_lines[-1] = merged_lines[-1] + line.lstrip()
        else:
            merged_lines.append(line)

    # 2. Normalize whitespace across lines
    cleaned = " ".join(" ".join(merged_lines).split())
    return cleaned


def get_target_page_indices(total_pages: int, tail_percentage: float = 0.33) -> List[int]:
    """
    Returns the page indices relevant for acknowledgment extraction:
    - First page (index 0), where grant/funding footnotes frequently appear
    - The tail portion of the document specified by tail_percentage (e.g. 0.33 or 33.0 for ~33%),
      where the Acknowledgments section typically resides.
    """
    if total_pages <= 0:
        return []

    ratio = tail_percentage / 100.0 if tail_percentage > 1.0 else tail_percentage
    ratio = max(0.0, min(1.0, ratio))

    tail_count = max(1, math.ceil(total_pages * ratio))
    if tail_count >= total_pages:
        return list(range(total_pages))

    tail_start = max(1, total_pages - tail_count)
    return [0] + list(range(tail_start, total_pages))


def _download_pdf_bytes_bounded(url: str, max_size_bytes: int = 0, timeout: float = 30.0) -> bytes:
    """
    Streams a PDF from an HTTP/HTTPS URL into memory while enforcing `max_size_bytes`
    both via the `Content-Length` header and while reading chunks.
    """
    buffer = bytearray()
    with httpx.stream("GET", url, follow_redirects=True, timeout=timeout) as response:
        response.raise_for_status()
        if max_size_bytes > 0:
            declared_size = _parse_content_length(getattr(response, "headers", None))
            if declared_size > max_size_bytes:
                raise PDFSizeLimitError(
                    f"Remote PDF '{url}' declares Content-Length={declared_size} bytes, "
                    f"exceeding limit of {max_size_bytes} bytes."
                )

        for chunk in response.iter_bytes(chunk_size=DOWNLOAD_CHUNK_SIZE):
            if not chunk:
                continue
            buffer.extend(chunk)
            if max_size_bytes > 0 and len(buffer) > max_size_bytes:
                raise PDFSizeLimitError(
                    f"Remote PDF '{url}' exceeded size limit of {max_size_bytes} bytes during download."
                )

    return bytes(buffer)


def _open_pdf_document(
    pdf_source: Union[str, Path], max_size_bytes: int = 0
) -> Tuple["pymupdf.Document", str, str]:
    """
    Opens a PDF either directly from an HTTP/HTTPS URL (in RAM, without saving to disk,
    enforcing `max_size_bytes`) or from a local filesystem path.

    Returns `(document, label, sha256)` so the worker can prove it extracted exactly the
    bytes the coordinator fingerprinted, not a later re-upload at the same URL.
    """
    if _is_url(pdf_source):
        url = str(pdf_source).strip()
        logger.info("Fetching PDF in memory from URL: %s", url)
        raw_bytes = _download_pdf_bytes_bounded(url, max_size_bytes=max_size_bytes)
        doc_label = url.split("/")[-1] or url
        digest = hashlib.sha256(raw_bytes).hexdigest()
        return pymupdf.open(stream=raw_bytes, filetype="pdf"), doc_label, digest

    path = Path(pdf_source)
    if not path.is_file():
        raise FileNotFoundError(f"PDF file not found: {path}")
    if max_size_bytes > 0:
        file_size = path.stat().st_size
        if file_size > max_size_bytes:
            raise PDFSizeLimitError(
                f"Local PDF '{path}' size ({file_size} bytes) exceeds limit of {max_size_bytes} bytes."
            )
    raw_bytes = path.read_bytes()
    digest = hashlib.sha256(raw_bytes).hexdigest()
    return pymupdf.open(stream=raw_bytes, filetype="pdf"), path.name, digest


def extract_candidate_chunks(
    pdf_source: Union[str, Path],
    tail_percentage: float = 0.33,
    max_size_bytes: int = 0,
) -> List[str]:
    """Extracts candidate paragraphs; see `extract_candidate_chunks_with_hash`."""
    chunks, _ = extract_candidate_chunks_with_hash(
        pdf_source,
        tail_percentage=tail_percentage,
        max_size_bytes=max_size_bytes,
    )
    return chunks


def extract_candidate_chunks_with_hash(
    pdf_source: Union[str, Path],
    tail_percentage: float = 0.33,
    max_size_bytes: int = 0,
) -> Tuple[List[str], str]:
    """
    Opens a PDF from a URL (in RAM) or local file path using PyMuPDF (fitz), extracts
    normalized candidate paragraphs, and returns `(chunks, sha256_of_exact_bytes_read)`.
    """
    chunks: List[str] = []
    seen_chunks = set()

    doc, doc_label, digest = _open_pdf_document(pdf_source, max_size_bytes=max_size_bytes)
    with doc:
        total_pages = len(doc)
        if total_pages == 0:
            logger.warning("Empty PDF document (0 pages): %s", doc_label)
            return [], digest

        target_pages = get_target_page_indices(total_pages, tail_percentage=tail_percentage)
        logger.info(
            "Extracting paragraphs from '%s' (total pages: %d, selected pages: %s)",
            doc_label,
            total_pages,
            target_pages,
        )

        pending_title = ""

        for page_idx in target_pages:
            page = doc[page_idx]
            blocks = page.get_text("blocks")

            for block in blocks:
                block_type = block[6] if len(block) > 6 else 0
                if block_type != 0:  # Skip image blocks
                    continue

                raw_block_text = block[4]
                if not raw_block_text or not raw_block_text.strip():
                    continue

                for raw_para in raw_block_text.split("\n\n"):
                    cleaned = clean_paragraph(raw_para)
                    if not cleaned:
                        continue

                    # Keep only the most recent short heading immediately above a body paragraph
                    if len(cleaned) <= MAX_TITLE_LENGTH and not cleaned.endswith("."):
                        pending_title = cleaned
                        continue

                    if pending_title:
                        cleaned = f"{pending_title}: {cleaned}"
                        pending_title = ""

                    if cleaned not in seen_chunks:
                        seen_chunks.add(cleaned)
                        chunks.append(cleaned)

    logger.info("Extracted %d candidate paragraphs from '%s'.", len(chunks), doc_label)
    return chunks, digest
