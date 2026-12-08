import hashlib
import logging
import sys
from enum import Enum
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Set, Tuple, Union
from urllib.parse import urlparse

import httpx

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from shared.http_utils import (  # noqa: E402
    PDFSizeLimitError,
    STREAM_CHUNK_SIZE as HASH_CHUNK_SIZE,
    is_http_url,
    parse_content_length as _parse_content_length,
)

logger = logging.getLogger(__name__)


class StrapiSyncOutcome(str, Enum):
    UPDATED_DRAFT = "updated_draft"
    PRESERVED_EXISTING = "preserved_existing"
    STALE_ATTACHMENT = "stale_attachment"
    NOT_FOUND = "not_found"
    ERROR = "error"


def normalize_base_url(url: Optional[str]) -> str:
    """Normalizes a base URL by stripping whitespace and trailing slashes."""
    if not url:
        return ""
    return str(url).strip().rstrip("/")


def compute_bytes_sha256(data: bytes) -> str:
    """Computes the SHA-256 hex digest of an in-memory byte buffer."""
    return hashlib.sha256(data).hexdigest()


def compute_text_sha256(text: str) -> str:
    """Computes the SHA-256 hex digest of a UTF-8 string."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def compute_file_sha256(file_path: Union[str, Path], max_size_bytes: int = 0) -> str:
    """Computes the SHA-256 hex digest of a local file in 64 KB chunks."""
    path = Path(file_path)
    if max_size_bytes > 0:
        file_size = path.stat().st_size
        if file_size > max_size_bytes:
            raise PDFSizeLimitError(
                f"Local PDF '{path}' size ({file_size} bytes) exceeds limit of {max_size_bytes} bytes."
            )
    hasher = hashlib.sha256()
    total_read = 0
    with open(path, "rb") as handle:
        while True:
            chunk = handle.read(HASH_CHUNK_SIZE)
            if not chunk:
                break
            total_read += len(chunk)
            if max_size_bytes > 0 and total_read > max_size_bytes:
                raise PDFSizeLimitError(
                    f"Local PDF '{path}' exceeded limit of {max_size_bytes} bytes while reading."
                )
            hasher.update(chunk)
    return hasher.hexdigest()


def compute_url_sha256(
    pdf_url: str,
    timeout: int = 30,
    headers: Optional[Dict[str, str]] = None,
    max_size_bytes: int = 0,
) -> str:
    """
    Streams a remote PDF in 64 KB chunks in memory and returns its SHA-256 hex digest
    without writing any file to disk.
    """
    hasher = hashlib.sha256()
    with httpx.stream(
        "GET",
        pdf_url,
        headers=headers,
        follow_redirects=True,
        timeout=float(timeout),
    ) as response:
        response.raise_for_status()
        if max_size_bytes > 0:
            declared_size = _parse_content_length(getattr(response, "headers", None))
            if declared_size > max_size_bytes:
                raise PDFSizeLimitError(
                    f"Remote PDF '{pdf_url}' declares Content-Length={declared_size} bytes, "
                    f"exceeding limit of {max_size_bytes} bytes."
                )
        total_bytes = 0
        for chunk in response.iter_bytes(chunk_size=HASH_CHUNK_SIZE):
            if chunk:
                total_bytes += len(chunk)
                if max_size_bytes > 0 and total_bytes > max_size_bytes:
                    raise PDFSizeLimitError(
                        f"Remote PDF '{pdf_url}' exceeded limit of {max_size_bytes} bytes while streaming."
                    )
                hasher.update(chunk)
    return hasher.hexdigest()


def resolve_pdf_hash(
    pdf_source: Union[str, Path],
    strapi_hash: Optional[str] = None,
    compute_stream: bool = True,
    timeout: int = 30,
    max_size_bytes: int = 0,
) -> str:
    """
    Determines the fingerprint (SHA-256) of a PDF:
    - For local files: computes exact SHA-256 from file bytes.
    - For remote URLs: streams SHA-256 in memory if compute_stream=True;
      falls back to Strapi's media hash or URL digest if streaming is disabled.
    """
    if not is_http_url(pdf_source):
        return compute_file_sha256(pdf_source, max_size_bytes=max_size_bytes)

    url = str(pdf_source).strip()
    if compute_stream:
        return compute_url_sha256(url, timeout=timeout, max_size_bytes=max_size_bytes)

    if strapi_hash and str(strapi_hash).strip():
        return compute_text_sha256(str(strapi_hash).strip())

    return compute_text_sha256(url)


def _unwrap_media_dict(media: Any) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    """Unwraps Strapi v4 (`data.attributes`) or v5 flat media objects into `(data, attrs)`."""
    if isinstance(media, list):
        return _unwrap_media_dict(media[0]) if media else (None, None)
    if not isinstance(media, dict):
        return None, None
    data = media.get("data") if "data" in media else media
    if isinstance(data, list):
        data = data[0] if data else None
    if not isinstance(data, dict):
        return None, None
    attrs = data.get("attributes") if isinstance(data.get("attributes"), dict) else data
    return data, attrs


def resolve_media_url(media: Any, base_url: str) -> Optional[str]:
    """
    Extracts and normalizes a media file URL from Strapi v4 or v5 response payloads
    (mirrors `resolveMediaUrl` in `web/src/lib/strapi.js`).
    """
    if not media:
        return None

    clean_base = normalize_base_url(base_url)

    if isinstance(media, str):
        raw_url = media.strip()
        if not raw_url:
            return None
        if is_http_url(raw_url):
            return raw_url
        return f"{clean_base}{raw_url if raw_url.startswith('/') else f'/{raw_url}'}"

    _, attrs = _unwrap_media_dict(media)
    if not isinstance(attrs, dict):
        return None

    url = attrs.get("url")
    if not url or not isinstance(url, str):
        return None

    url = url.strip()
    if is_http_url(url):
        return url
    return f"{clean_base}{url if url.startswith('/') else f'/{url}'}"


def extract_media_hash(media: Any) -> Optional[str]:
    """Extracts the Strapi media `hash` field if present on `pdfFile`."""
    _, attrs = _unwrap_media_dict(media)
    if not isinstance(attrs, dict):
        return None
    raw_hash = attrs.get("hash")
    return str(raw_hash).strip() if raw_hash else None


def extract_media_size_kb(media: Any) -> Optional[float]:
    """Extracts the Strapi media `size` (in KB) if present on `pdfFile`."""
    _, attrs = _unwrap_media_dict(media)
    if not isinstance(attrs, dict):
        return None
    raw_size = attrs.get("size")
    if raw_size is None:
        return None
    try:
        return float(raw_size)
    except (TypeError, ValueError):
        return None


def extract_pdf_url_suffix(pdf_path: str) -> Optional[str]:
    """
    Extracts the canonical `/uploads/...` suffix from a full PDF URL or path.
    Does NOT fall back to bare filenames to avoid ambiguous cross-publication matches.
    """
    if not pdf_path or not str(pdf_path).strip():
        return None
    raw = str(pdf_path).strip()
    parsed = urlparse(raw)
    path_part = parsed.path if parsed.scheme in ("http", "https") else raw.replace("\\", "/")
    path_part = path_part.strip()
    if "/uploads/" in path_part:
        return "/uploads/" + path_part.split("/uploads/", 1)[1].lstrip("/")
    if path_part.endswith(".pdf"):
        return "/" + path_part.lstrip("/")
    return None


def extract_media_identity(media: Any, pdf_url: Optional[str] = None) -> str:
    """
    Builds a deterministic Strapi attachment identity string from media metadata
    (`documentId`/`id`, `hash`, `updatedAt`, and canonical `/uploads/...` URL suffix)
    without downloading the PDF bytes.
    """
    data, attrs = _unwrap_media_dict(media)
    if data is None or attrs is None:
        return ""

    media_doc_id = str(data.get("documentId") or attrs.get("documentId") or "").strip()
    media_id = str(data.get("id") or attrs.get("id") or "").strip()
    media_hash = str(attrs.get("hash") or "").strip()
    updated_at = str(attrs.get("updatedAt") or "").strip()
    raw_url = str(attrs.get("url") or "").strip()
    url_source = raw_url or (pdf_url or "")
    url_key = extract_pdf_url_suffix(url_source) or url_source.strip()

    parts: List[str] = []
    if media_doc_id:
        parts.append(f"doc_id={media_doc_id}")
    elif media_id:
        parts.append(f"id={media_id}")
    if media_hash:
        parts.append(f"hash={media_hash}")
    if updated_at:
        parts.append(f"updated={updated_at}")
    if url_key:
        parts.append(f"url={url_key}")

    return "|".join(parts)


class StrapiAckClient:
    """
    Handles read/write communication with Strapi for the acknowledgment pipeline:
    - Discovers publications from live drafts (`status=draft`) that currently have a `pdfFile`
      attachment, while also checking published rows for existing `acknowledgment` text.
    - Delegates writeback to Strapi's atomic draft endpoint
      (`POST /api/publications/{documentId}/acknowledgment-draft`), which verifies the draft
      `pdfFile` identity and guards existing editorial `acknowledgment` text across BOTH draft
      and published versions (all locales) inside a single DB transaction without publishing
      pending draft edits.
    """

    def __init__(
        self,
        api_base_url: str,
        token: Optional[str] = None,
        media_base_url: Optional[str] = None,
        page_size: int = 100,
        timeout: int = 30,
        transport: Optional[httpx.BaseTransport] = None,
    ) -> None:
        raw_api = normalize_base_url(api_base_url)
        self.api_url = raw_api if raw_api.endswith("/api") else f"{raw_api}/api"
        base_origin = self.api_url[:-4] if self.api_url.endswith("/api") else self.api_url
        self.media_base_url = normalize_base_url(media_base_url) if media_base_url else base_origin
        self.page_size = max(1, min(int(page_size or 100), 100))
        self.timeout = float(max(1, int(timeout)))
        self.transport = transport

        clean_token = (token or "").strip()
        self.headers: Dict[str, str] = {
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        if clean_token:
            self.headers["Authorization"] = f"Bearer {clean_token}"

    def _client_kwargs(self) -> Dict[str, Any]:
        kwargs: Dict[str, Any] = {
            "timeout": self.timeout,
            "follow_redirects": True,
        }
        if self.transport is not None:
            kwargs["transport"] = self.transport
        return kwargs

    def _iter_publication_pages(
        self,
        client: httpx.Client,
        base_params: Dict[str, Any],
    ) -> Iterator[Dict[str, Any]]:
        """Paginates through `/api/publications` and yields raw Strapi entries one by one."""
        page = 1
        while True:
            params = {
                **base_params,
                "pagination[page]": page,
                "pagination[pageSize]": self.page_size,
            }
            response = client.get(
                f"{self.api_url}/publications",
                headers=self.headers,
                params=params,
                follow_redirects=True,
            )
            response.raise_for_status()
            payload = response.json()
            for entry in payload.get("data") or []:
                yield entry

            meta = payload.get("meta", {}).get("pagination", {})
            page_count = meta.get("pageCount") or 0
            if not page_count or page >= page_count:
                break
            page += 1

    def _fetch_published_ack_document_ids(self, client: httpx.Client) -> Set[str]:
        """
        Collects `documentId`s of published publications that already have a non-empty
        `acknowledgment` so discovery skips downloading PDFs even if the draft field is blank.
        """
        ack_doc_ids: Set[str] = set()
        entries = self._iter_publication_pages(
            client,
            {
                "status": "published",
                "filters[acknowledgment][$notNull]": "true",
                "fields[0]": "documentId",
                "fields[1]": "acknowledgment",
            },
        )
        for entry in entries:
            attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else entry
            doc_id = str(entry.get("documentId") or entry.get("id") or "").strip()
            ack = str(attrs.get("acknowledgment") or "").strip()
            if doc_id and ack:
                ack_doc_ids.add(doc_id)
        return ack_doc_ids

    def iter_publications_with_pdfs(self) -> Iterator[Dict[str, Any]]:
        """
        Paginates through `/api/publications?status=draft` and yields publications whose
        live draft currently has a `pdfFile` URL, one by one so no bulk PDF data is held in memory.
        Also checks published rows so `has_existing_acknowledgment` is True if EITHER draft OR
        published already contains editorial acknowledgment text.
        """
        with httpx.Client(**self._client_kwargs()) as client:
            published_ack_ids = self._fetch_published_ack_document_ids(client)
            draft_entries = self._iter_publication_pages(
                client,
                {
                    "status": "draft",
                    "fields[0]": "documentId",
                    "fields[1]": "title",
                    "fields[2]": "slug",
                    "fields[3]": "acknowledgment",
                    "populate[pdfFile][fields][0]": "name",
                    "populate[pdfFile][fields][1]": "url",
                    "populate[pdfFile][fields][2]": "hash",
                    "populate[pdfFile][fields][3]": "mime",
                    "populate[pdfFile][fields][4]": "size",
                    "populate[pdfFile][fields][5]": "updatedAt",
                },
            )

            for entry in draft_entries:
                attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else entry
                document_id = str(entry.get("documentId") or entry.get("id") or "").strip()
                if not document_id:
                    continue

                pdf_media = attrs.get("pdfFile") or attrs.get("pdf")
                pdf_url = resolve_media_url(pdf_media, self.media_base_url)
                if not pdf_url:
                    continue

                existing_draft_ack = str(attrs.get("acknowledgment") or "").strip()

                yield {
                    "paper_id": document_id,
                    "title": attrs.get("title") or document_id,
                    "pdf_path": pdf_url,
                    "strapi_hash": extract_media_hash(pdf_media),
                    "attachment_version": extract_media_identity(pdf_media, pdf_url),
                    "pdf_size_kb": extract_media_size_kb(pdf_media),
                    "has_existing_acknowledgment": bool(existing_draft_ack) or (document_id in published_ack_ids),
                }

    def find_unique_publication_by_exact_pdf_url(self, pdf_path: str) -> Optional[Tuple[str, str]]:
        """
        Strict fallback used ONLY for manual `--pdf-url` CLI runs (where no Strapi `documentId`
        was provided upfront): queries Strapi drafts (`status=draft`) by exact `/uploads/...`
        path (`$eq`), NEVER by basename, and returns `(documentId, attachment_version)` ONLY if
        a single unambiguous publication draft owns that exact media path.
        """
        suffix = extract_pdf_url_suffix(pdf_path)
        if not suffix or not suffix.startswith("/uploads/"):
            return None

        with httpx.Client(**self._client_kwargs()) as client:
            params = {
                "status": "draft",
                "filters[pdfFile][url][$eq]": suffix,
                "pagination[pageSize]": 2,
                "fields[0]": "documentId",
                "populate[pdfFile][fields][0]": "url",
                "populate[pdfFile][fields][1]": "hash",
                "populate[pdfFile][fields][2]": "updatedAt",
            }
            try:
                response = client.get(
                    f"{self.api_url}/publications",
                    headers=self.headers,
                    params=params,
                    follow_redirects=True,
                )
                response.raise_for_status()
                entries = response.json().get("data") or []
            except Exception as exc:
                logger.warning("Exact PDF URL lookup failed for '%s': %s", suffix, exc)
                return None

        matches: List[Tuple[str, str]] = []
        for entry in entries:
            doc_id = str(entry.get("documentId") or entry.get("id") or "").strip()
            if not doc_id:
                continue
            attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else entry
            pdf_media = attrs.get("pdfFile") or attrs.get("pdf")
            pdf_url = resolve_media_url(pdf_media, self.media_base_url)
            att_ver = extract_media_identity(pdf_media, pdf_url) if pdf_media else ""
            matches.append((doc_id, att_ver))

        unique_ids = {doc_id for doc_id, _ in matches}
        if len(unique_ids) != 1:
            if len(unique_ids) > 1:
                logger.warning(
                    "Refusing ambiguous writeback for '%s': matched %d distinct publications.",
                    suffix,
                    len(unique_ids),
                )
            return None

        return matches[0]

    @staticmethod
    def _parse_atomic_response(response: httpx.Response) -> Tuple[str, str]:
        """Extracts `(outcome, reason)` from Strapi's atomic acknowledgment-draft JSON payload."""
        try:
            body = response.json()
        except Exception:
            return "", ""
        if not isinstance(body, dict):
            return "", ""
        data = body.get("data")
        if not isinstance(data, dict):
            return "", ""
        outcome = str(data.get("outcome") or "").strip().lower()
        reason = str(data.get("reason") or "").strip()
        return outcome, reason

    def sync_publication_acknowledgment(
        self,
        document_id: str,
        acknowledgment_text: str,
        expected_attachment_version: str = "",
        expected_pdf_path: str = "",
    ) -> StrapiSyncOutcome:
        """
        Atomically writes an extracted acknowledgment to a publication's draft via Strapi's
        transactional endpoint `POST /api/publications/{documentId}/acknowledgment-draft`:
        1. Strapi verifies inside a DB transaction that the publication's draft still has the
           exact expected `pdfFile` (refusing with HTTP 409 `stale_attachment` if removed or
           replaced in the draft, even if the published version still has the old PDF).
        2. Strapi checks BOTH draft AND published rows (across all locales) for existing
           editorial `acknowledgment` text (returning HTTP 200 `preserved_existing` if present).
        3. Strapi updates ONLY the draft row(s) (`publishedAt IS NULL`) conditionally so
           concurrent editor saves are never overwritten and pending draft edits are never published.
        """
        clean_id = str(document_id or "").strip()
        clean_ack = (acknowledgment_text or "").strip()
        if not clean_id:
            logger.warning("Cannot sync acknowledgment: document_id is empty.")
            return StrapiSyncOutcome.NOT_FOUND
        if not clean_ack:
            return StrapiSyncOutcome.PRESERVED_EXISTING

        url = f"{self.api_url}/publications/{clean_id}/acknowledgment-draft"
        payload = {
            "data": {
                "acknowledgment": clean_ack,
                "expectedAttachmentVersion": (expected_attachment_version or "").strip(),
                "expectedPdfUrl": extract_pdf_url_suffix(expected_pdf_path) or "",
            }
        }

        with httpx.Client(**self._client_kwargs()) as client:
            try:
                response = client.post(
                    url,
                    headers=self.headers,
                    json=payload,
                    follow_redirects=True,
                )
            except Exception as exc:
                logger.error("Strapi atomic draft POST %s connection error: %s", url, exc)
                return StrapiSyncOutcome.ERROR

        outcome, reason = self._parse_atomic_response(response)

        if 200 <= response.status_code < 300:
            if outcome == StrapiSyncOutcome.UPDATED_DRAFT.value:
                logger.info(
                    "[STRAPI DRAFT UPDATED] documentId='%s' | saved acknowledgment as draft (%d chars).",
                    clean_id,
                    len(clean_ack),
                )
                return StrapiSyncOutcome.UPDATED_DRAFT
            if outcome == StrapiSyncOutcome.PRESERVED_EXISTING.value:
                logger.info(
                    "[GUARD] Preserving existing acknowledgment on documentId='%s' (%s); skipping overwrite.",
                    clean_id,
                    reason or "existing text found",
                )
                return StrapiSyncOutcome.PRESERVED_EXISTING
            logger.error(
                "Strapi atomic draft POST %s returned unexpected HTTP %d payload: %s",
                url,
                response.status_code,
                response.text[:200],
            )
            return StrapiSyncOutcome.ERROR

        if response.status_code == 409:
            logger.warning(
                "[STALE ATTACHMENT] Strapi refused writeback for documentId='%s' (%s).",
                clean_id,
                reason or "draft PDF attachment was removed or changed",
            )
            return StrapiSyncOutcome.STALE_ATTACHMENT

        if response.status_code == 404:
            if outcome == StrapiSyncOutcome.NOT_FOUND.value:
                logger.warning(
                    "Publication documentId='%s' not found in Strapi (%s).",
                    clean_id,
                    reason or "not_found",
                )
                return StrapiSyncOutcome.NOT_FOUND
            logger.error(
                "Strapi atomic draft endpoint %s returned HTTP 404 without a publication outcome "
                "(ensure the Strapi server includes the /acknowledgment-draft route): %s",
                url,
                response.text[:200],
            )
            return StrapiSyncOutcome.ERROR

        logger.error(
            "Strapi atomic draft POST %s failed with HTTP %d: %s",
            url,
            response.status_code,
            response.text[:200],
        )
        return StrapiSyncOutcome.ERROR
