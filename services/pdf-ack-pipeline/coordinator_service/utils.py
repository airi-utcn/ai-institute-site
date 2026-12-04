import hashlib
import logging
from enum import Enum
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple, Union
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

HASH_CHUNK_SIZE = 65536  # 64 KB chunks for streaming SHA-256 without saving PDFs to disk


class PDFSizeLimitError(ValueError):
    """Raised when a PDF exceeds the configured MAX_PDF_SIZE_MB cap."""


def _parse_content_length(headers: Any) -> int:
    if not headers:
        return 0
    raw_value = headers.get("content-length") or headers.get("Content-Length")
    if not raw_value:
        return 0
    try:
        return int(str(raw_value).strip())
    except (TypeError, ValueError):
        return 0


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


def is_http_url(source: Union[str, Path]) -> bool:
    """Returns True if the given source string is an HTTP or HTTPS URL."""
    if isinstance(source, Path):
        return False
    parsed = urlparse(str(source).strip())
    return parsed.scheme in ("http", "https")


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
    - Discovers publications that have a `pdfFile` attachment.
    - Verifies the exact `documentId` and current attachment identity (`attachment_version` / URL)
      before writing, never matching by bare filename.
    - Protects editor-reviewed `acknowledgment` text on both draft and published versions.
    - Updates ONLY the draft (`PUT /api/publications/{documentId}?status=draft`) so pending
      editorial changes (title, slug, etc.) are never inadvertently published.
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

    def iter_publications_with_pdfs(self) -> Iterator[Dict[str, Any]]:
        """
        Paginates through `/api/publications` and yields publications that have a PDF URL
        one by one so no bulk PDF data is held in memory.
        """
        page = 1

        with httpx.Client(**self._client_kwargs()) as client:
            while True:
                params = {
                    "pagination[page]": page,
                    "pagination[pageSize]": self.page_size,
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
                }
                response = client.get(
                    f"{self.api_url}/publications",
                    headers=self.headers,
                    params=params,
                    follow_redirects=True,
                )
                response.raise_for_status()
                payload = response.json()
                entries: List[Dict[str, Any]] = payload.get("data") or []

                for entry in entries:
                    attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else entry
                    document_id = str(entry.get("documentId") or entry.get("id") or "").strip()
                    if not document_id:
                        continue

                    pdf_media = attrs.get("pdfFile") or attrs.get("pdf")
                    pdf_url = resolve_media_url(pdf_media, self.media_base_url)
                    if not pdf_url:
                        continue

                    existing_ack = str(attrs.get("acknowledgment") or "").strip()

                    yield {
                        "paper_id": document_id,
                        "title": attrs.get("title") or document_id,
                        "pdf_path": pdf_url,
                        "strapi_hash": extract_media_hash(pdf_media),
                        "attachment_version": extract_media_identity(pdf_media, pdf_url),
                        "pdf_size_kb": extract_media_size_kb(pdf_media),
                        "has_existing_acknowledgment": bool(existing_ack),
                    }

                meta = payload.get("meta", {}).get("pagination", {})
                page_count = meta.get("pageCount") or 0
                if not page_count or page >= page_count:
                    break
                page += 1

    def _fetch_publication_state(
        self,
        client: httpx.Client,
        document_id: str,
        status: str,
    ) -> Tuple[Optional[Dict[str, Any]], int]:
        """Fetches a single publication version (`draft` or `published`) by exact `documentId`."""
        params = {
            "status": status,
            "fields[0]": "documentId",
            "fields[1]": "title",
            "fields[2]": "acknowledgment",
            "populate[pdfFile][fields][0]": "name",
            "populate[pdfFile][fields][1]": "url",
            "populate[pdfFile][fields][2]": "hash",
            "populate[pdfFile][fields][3]": "mime",
            "populate[pdfFile][fields][4]": "size",
            "populate[pdfFile][fields][5]": "updatedAt",
        }
        response = client.get(
            f"{self.api_url}/publications/{document_id}",
            headers=self.headers,
            params=params,
            follow_redirects=True,
        )
        if response.status_code == 404:
            return None, 404
        response.raise_for_status()
        payload = response.json()
        data = payload.get("data")
        if not isinstance(data, dict):
            return None, response.status_code
        return data, response.status_code

    def _extract_entry_ack_and_attachment(
        self,
        entry: Optional[Dict[str, Any]],
    ) -> Tuple[str, str, Optional[str]]:
        """Returns `(acknowledgment_text, attachment_version, resolved_pdf_url)` from a Strapi entry."""
        if not isinstance(entry, dict):
            return "", "", None
        attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else entry
        ack = str(attrs.get("acknowledgment") or "").strip()
        pdf_media = attrs.get("pdfFile") or attrs.get("pdf")
        pdf_url = resolve_media_url(pdf_media, self.media_base_url)
        att_ver = extract_media_identity(pdf_media, pdf_url) if pdf_media else ""
        return ack, att_ver, pdf_url

    @staticmethod
    def _attachment_matches(
        expected_attachment_version: str,
        expected_pdf_path: str,
        current_attachment_version: str,
        current_pdf_url: Optional[str],
    ) -> bool:
        """
        Checks whether the live Strapi attachment matches the task's originating attachment.
        Requires `attachment_version` match when available, and exact canonical `/uploads/...`
        path match (never bare filename!).
        """
        if not current_attachment_version and not current_pdf_url:
            return False

        if expected_attachment_version and current_attachment_version:
            return expected_attachment_version == current_attachment_version

        if expected_pdf_path and current_pdf_url:
            expected_clean = expected_pdf_path.strip()
            current_clean = current_pdf_url.strip()
            if expected_clean == current_clean:
                return True
            exp_suffix = extract_pdf_url_suffix(expected_clean)
            cur_suffix = extract_pdf_url_suffix(current_clean)
            # Only compare full `/uploads/...` paths, never bare basenames
            if exp_suffix and cur_suffix and exp_suffix.startswith("/uploads/"):
                return exp_suffix == cur_suffix

        return False

    def find_unique_publication_by_exact_pdf_url(self, pdf_path: str) -> Optional[Tuple[str, str]]:
        """
        Strict fallback used ONLY for manual `--pdf-url` CLI runs (where no Strapi `documentId`
        was provided upfront): queries Strapi by exact `/uploads/...` path (`$eq`), NEVER by
        basename, and returns `(documentId, attachment_version)` ONLY if a single unambiguous
        publication owns that exact media path.
        """
        suffix = extract_pdf_url_suffix(pdf_path)
        if not suffix or not suffix.startswith("/uploads/"):
            return None

        with httpx.Client(**self._client_kwargs()) as client:
            params = {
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

        doc_ids: List[Tuple[str, str]] = []
        for entry in entries:
            doc_id = str(entry.get("documentId") or entry.get("id") or "").strip()
            if not doc_id:
                continue
            _, att_ver, _ = self._extract_entry_ack_and_attachment(entry)
            doc_ids.append((doc_id, att_ver))

        unique_ids = {d for d, _ in doc_ids}
        if len(unique_ids) != 1:
            if len(unique_ids) > 1:
                logger.warning(
                    "Refusing ambiguous writeback for '%s': matched %d distinct publications.",
                    suffix,
                    len(unique_ids),
                )
            return None

        return doc_ids[0]

    def sync_publication_acknowledgment(
        self,
        document_id: str,
        acknowledgment_text: str,
        expected_attachment_version: str = "",
        expected_pdf_path: str = "",
    ) -> StrapiSyncOutcome:
        """
        Safely writes an extracted acknowledgment to Strapi:
        1. Requires an exact `document_id` and fetches both `draft` and `published` states.
        2. Verifies the publication's current attachment still matches `(expected_attachment_version,
           expected_pdf_path)` so a replaced PDF is never overwritten by a stale extraction.
        3. Guards existing editorial text: if either `draft` or `published` already has a
           non-empty `acknowledgment`, preserves it without overwriting.
        4. Sends `PUT /api/publications/{documentId}?status=draft` so pending draft edits
           (e.g. unpublished title/slug changes) are NEVER published to the public API.
        """
        clean_id = str(document_id or "").strip()
        clean_ack = (acknowledgment_text or "").strip()
        if not clean_id:
            logger.warning("Cannot sync acknowledgment: document_id is empty.")
            return StrapiSyncOutcome.NOT_FOUND
        if not clean_ack:
            return StrapiSyncOutcome.PRESERVED_EXISTING

        with httpx.Client(**self._client_kwargs()) as client:
            try:
                draft_entry, _ = self._fetch_publication_state(client, clean_id, status="draft")
                pub_entry, _ = self._fetch_publication_state(client, clean_id, status="published")
            except httpx.HTTPStatusError as http_err:
                logger.error(
                    "Strapi GET /publications/%s failed with HTTP %d: %s",
                    clean_id,
                    http_err.response.status_code,
                    http_err.response.text[:200],
                )
                return StrapiSyncOutcome.ERROR
            except Exception as exc:
                logger.error("Strapi GET /publications/%s connection error: %s", clean_id, exc)
                return StrapiSyncOutcome.ERROR

            if draft_entry is None and pub_entry is None:
                logger.warning("Publication documentId='%s' no longer exists in Strapi.", clean_id)
                return StrapiSyncOutcome.NOT_FOUND

            draft_ack, draft_att, draft_url = self._extract_entry_ack_and_attachment(draft_entry)
            pub_ack, pub_att, pub_url = self._extract_entry_ack_and_attachment(pub_entry)

            # Verify attachment identity against the active document state before touching anything
            if expected_attachment_version or expected_pdf_path:
                # If the draft exists and has a PDF, it represents the latest attachment state;
                # otherwise fall back to the published entry's attachment.
                active_att = draft_att or pub_att
                active_url = draft_url or pub_url
                if not self._attachment_matches(
                    expected_attachment_version=expected_attachment_version,
                    expected_pdf_path=expected_pdf_path,
                    current_attachment_version=active_att,
                    current_pdf_url=active_url,
                ):
                    logger.warning(
                        "[STALE ATTACHMENT] Refusing Strapi writeback for documentId='%s': "
                        "expected attachment='%s' ('%s'), found='%s' ('%s').",
                        clean_id,
                        expected_attachment_version,
                        expected_pdf_path,
                        active_att,
                        active_url,
                    )
                    return StrapiSyncOutcome.STALE_ATTACHMENT

            # Guard existing editorial or previously reviewed acknowledgment text
            if draft_ack or pub_ack:
                logger.info(
                    "[GUARD] Preserving existing acknowledgment on documentId='%s' "
                    "(draft_len=%d, published_len=%d); skipping overwrite.",
                    clean_id,
                    len(draft_ack),
                    len(pub_ack),
                )
                return StrapiSyncOutcome.PRESERVED_EXISTING

            # Update ONLY the draft so unpublished edits (title, slug, etc.) stay unpublished!
            url = f"{self.api_url}/publications/{clean_id}"
            payload = {"data": {"acknowledgment": clean_ack}}
            try:
                response = client.put(
                    url,
                    headers=self.headers,
                    params={"status": "draft"},
                    json=payload,
                    follow_redirects=True,
                )
                response.raise_for_status()
                logger.info(
                    "[STRAPI DRAFT UPDATED] documentId='%s' | saved acknowledgment as draft (%d chars).",
                    clean_id,
                    len(clean_ack),
                )
                return StrapiSyncOutcome.UPDATED_DRAFT
            except httpx.HTTPStatusError as http_err:
                logger.error(
                    "Strapi draft PUT %s failed with HTTP %d: %s",
                    url,
                    http_err.response.status_code,
                    http_err.response.text[:200],
                )
                return StrapiSyncOutcome.ERROR
            except Exception as exc:
                logger.error("Strapi draft PUT %s connection error: %s", url, exc)
                return StrapiSyncOutcome.ERROR
