#!/usr/bin/env python3
"""
Standalone script to populate a local/private Strapi instance (`http://localhost:1337`)
with publications and their PDF files fetched from the public AIRI website
(`https://airi.utcluj.ro/research/publications`) or a public Strapi API.

This script has ZERO internal project dependencies and can be moved to any
separate folder or standalone Git repository.

Requirements:
    pip install httpx

Configuration:
    Reads settings from environment variables or a `.env` file in the current
    or script directory (see `sample.env`):
      - STRAPI_API_TOKEN       (required: Full-access API token from local Strapi)
      - SEED_PUBLIC_STRAPI_URL (optional, default: https://airi.utcluj.ro/research/publications)
      - LOCAL_STRAPI_URL       (optional, default: http://localhost:1337)

Usage:
    python seed_local_strapi.py                 # copy ALL publications with PDFs
    python seed_local_strapi.py --limit 10      # copy only the first 10
    python seed_local_strapi.py --list          # only list local publications + PDF links
    python seed_local_strapi.py --token <YOUR_LOCAL_FULL_ACCESS_TOKEN>
"""

import argparse
import datetime
import json
import logging
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlsplit

import httpx

logger = logging.getLogger("seed_local_strapi")

DEFAULT_PUBLIC_STRAPI = "https://airi.utcluj.ro/research/publications"
DEFAULT_LOCAL_STRAPI = "http://localhost:1337"

_NEXT_F_PUSH_RE = re.compile(r'self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)')
_RSC_TEXT_ROW_RE = re.compile(rb"([0-9a-fA-F]+):T([0-9a-fA-F]+),")
_RSC_REF_RE = re.compile(r"^\$([0-9a-fA-F]+)$")


def load_standalone_dotenv() -> None:
    """
    Lightweight built-in `.env` loader (no `python-dotenv` dependency needed).
    Searches for `.env` in:
      1. Current working directory
      2. Directory containing this script
    """
    script_dir = Path(__file__).resolve().parent
    candidates = [
        Path.cwd() / ".env",
        script_dir / ".env",
    ]
    for env_path in candidates:
        if not env_path.is_file():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, _, val = line.partition("=")
                key = key.strip()
                val = val.strip()
                if val and val[0] in ('"', "'") and val[-1] == val[0]:
                    val = val[1:-1]
                elif "#" in val:
                    val = val.split("#", 1)[0].strip()
                if key and key not in os.environ:
                    os.environ[key] = val
        except Exception as exc:
            logger.debug("Could not read %s: %s", env_path, exc)


def normalize_base_url(url: str) -> str:
    """Normalizes a Strapi URL by stripping trailing slashes and `/api` suffix."""
    cleaned = (url or "").strip().rstrip("/")
    if cleaned.endswith("/api"):
        cleaned = cleaned[:-4].rstrip("/")
    return cleaned


def extract_origin(url: str) -> str:
    """Returns `scheme://netloc` for a URL."""
    parts = urlsplit((url or "").strip())
    if parts.scheme and parts.netloc:
        return f"{parts.scheme}://{parts.netloc}"
    return normalize_base_url(url)


def resolve_media_url(media_obj: Any, base_url: str) -> Optional[str]:
    """Extracts and resolves a full URL from a Strapi v4/v5 media field (`pdfFile`)."""
    if not media_obj:
        return None

    raw_url: Optional[str] = None
    if isinstance(media_obj, str):
        raw_url = media_obj.strip()
    elif isinstance(media_obj, dict):
        inner = media_obj.get("data") if "data" in media_obj else media_obj
        if isinstance(inner, list) and inner:
            inner = inner[0]
        if isinstance(inner, dict):
            attrs = inner.get("attributes") if isinstance(inner.get("attributes"), dict) else inner
            raw_url = attrs.get("url")
    elif isinstance(media_obj, list) and media_obj:
        return resolve_media_url(media_obj[0], base_url)

    if not raw_url:
        return None

    raw_url = raw_url.strip()
    if raw_url.startswith(("http://", "https://")):
        return raw_url

    norm_base = normalize_base_url(base_url)
    if raw_url.startswith("/"):
        return urljoin(f"{extract_origin(norm_base)}/", raw_url)
    return urljoin(f"{norm_base}/", raw_url.lstrip("/"))


def utc_iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def verify_pdf_accessible(client: httpx.Client, pdf_url: str) -> Tuple[bool, str]:
    """
    Checks that a PDF URL can actually be downloaded (HTTP 200 + PDF content).
    Returns (ok, short description).
    """
    try:
        resp = client.get(pdf_url)
        content_type = resp.headers.get("content-type", "")
        if resp.status_code != 200:
            return False, f"HTTP {resp.status_code}"
        if "pdf" not in content_type.lower() and not resp.content.startswith(b"%PDF"):
            return False, f"not a PDF (content-type={content_type or 'unknown'})"
        return True, f"{len(resp.content) // 1024} KB"
    except Exception as exc:
        return False, f"{type(exc).__name__}: {exc}"


def _extract_rsc_text_chunks(stream: str) -> Dict[str, str]:
    """
    Parses React Server Component (RSC) text chunks (`<hex_id>:T<hex_len>,<utf8_bytes>`)
    from a concatenated Next.js flight stream so `$<id>` string references resolve cleanly.
    """
    text_chunks: Dict[str, str] = {}
    raw = stream.encode("utf-8")
    total = len(raw)
    pos = 0

    while pos < total:
        match = _RSC_TEXT_ROW_RE.match(raw, pos)
        if match:
            chunk_id = match.group(1).decode("ascii")
            byte_len = int(match.group(2), 16)
            start = match.end()
            end = min(start + byte_len, total)
            text_chunks[chunk_id] = raw[start:end].decode("utf-8", errors="replace")
            pos = end
            if pos < total and raw[pos : pos + 1] == b"\n":
                pos += 1
            continue

        nl = raw.find(b"\n", pos)
        if nl == -1:
            break
        pos = nl + 1

    return text_chunks


def _resolve_rsc_value(value: Any, text_chunks: Dict[str, str]) -> Any:
    """Resolves Next.js RSC string placeholders (`$undefined`, `$35`, etc.)."""
    if not isinstance(value, str):
        return value
    if value == "$undefined":
        return None
    ref_match = _RSC_REF_RE.match(value)
    if ref_match:
        return text_chunks.get(ref_match.group(1))
    return value


def _extract_pdf_name(pdf_media: Any, pdf_url: str) -> str:
    pdf_name: Optional[str] = None
    if isinstance(pdf_media, dict):
        inner = pdf_media.get("data") or pdf_media
        if isinstance(inner, dict):
            inner_attrs = inner.get("attributes") or inner
            raw_name = inner_attrs.get("name")
            if isinstance(raw_name, str) and raw_name.strip():
                pdf_name = raw_name.strip()
    if not pdf_name:
        pdf_name = pdf_url.rstrip("/").split("/")[-1] or "paper.pdf"
    if not pdf_name.lower().endswith(".pdf"):
        pdf_name = f"{pdf_name}.pdf"
    return pdf_name


def _normalize_publication_entry(
    attrs: Dict[str, Any],
    base_url: str,
    text_chunks: Optional[Dict[str, str]] = None,
) -> Optional[Dict[str, Any]]:
    """Normalizes a publication dict (from Strapi API or Next.js RSC payload)."""
    chunks = text_chunks or {}
    pdf_media = attrs.get("pdfFile") or attrs.get("pdf")
    if isinstance(pdf_media, dict):
        resolved_media = {
            k: _resolve_rsc_value(v, chunks) for k, v in pdf_media.items()
        }
    else:
        resolved_media = _resolve_rsc_value(pdf_media, chunks)

    pdf_url = resolve_media_url(resolved_media, base_url)
    if not pdf_url:
        return None

    strapi_raw = attrs.get("_strapi") if isinstance(attrs.get("_strapi"), dict) else {}
    strapi_attrs = (
        strapi_raw.get("attributes")
        if isinstance(strapi_raw.get("attributes"), dict)
        else strapi_raw
    )

    cited_by = attrs.get("cited_by")
    if cited_by is None and isinstance(strapi_attrs, dict):
        cited_by = strapi_attrs.get("cited_by")
    try:
        cited_by_int = int(cited_by) if cited_by is not None else 0
    except (TypeError, ValueError):
        cited_by_int = 0

    year_val = _resolve_rsc_value(attrs.get("year"), chunks)
    if isinstance(year_val, str) and year_val.isdigit():
        year_val = int(year_val)
    elif not isinstance(year_val, int):
        year_val = None

    title = _resolve_rsc_value(attrs.get("title"), chunks) or "Untitled Publication"
    if not isinstance(title, str) or not title.strip():
        title = "Untitled Publication"

    return {
        "title": title.strip(),
        "slug": _resolve_rsc_value(attrs.get("slug"), chunks),
        "openAlexId": _resolve_rsc_value(attrs.get("openAlexId"), chunks),
        "doi": _resolve_rsc_value(attrs.get("doi"), chunks),
        "year": year_val,
        "kind": _resolve_rsc_value(attrs.get("kind"), chunks),
        "cited_by": cited_by_int,
        "abstract": _resolve_rsc_value(attrs.get("abstract"), chunks),
        "pdf_url": pdf_url,
        "pdf_name": _extract_pdf_name(resolved_media, pdf_url),
    }


def fetch_publications_from_web_page(
    page_url: str,
    limit: int = 0,
    timeout: int = 60,
) -> List[Dict[str, Any]]:
    """
    Fetches publications with PDFs from the public Next.js publications page
    (e.g. `https://airi.utcluj.ro/research/publications`) by parsing its embedded
    React Server Components (`self.__next_f.push`) payload.
    """
    read_timeout = max(float(timeout), 60.0)
    with httpx.Client(timeout=read_timeout, follow_redirects=True) as client:
        resp = client.get(page_url)
        resp.raise_for_status()
        html = resp.text

    raw_chunks = _NEXT_F_PUSH_RE.findall(html)
    if not raw_chunks:
        raise RuntimeError(
            f"No Next.js RSC data chunks found on {page_url}. "
            "Verify the URL points to the public publications page."
        )

    decoded_parts: List[str] = []
    for chunk in raw_chunks:
        try:
            decoded_parts.append(json.loads(f'"{chunk}"'))
        except json.JSONDecodeError:
            continue

    stream = "".join(decoded_parts)
    text_chunks = _extract_rsc_text_chunks(stream)

    marker = '"publications":['
    decoder = json.JSONDecoder()
    publications_raw: Optional[List[Any]] = None
    search_pos = 0

    while True:
        idx = stream.find(marker, search_pos)
        if idx == -1:
            break
        array_start = idx + len('"publications":')
        try:
            candidate, _ = decoder.raw_decode(stream, array_start)
        except json.JSONDecodeError:
            search_pos = idx + len(marker)
            continue
        if isinstance(candidate, list) and any(
            isinstance(item, dict) and ("pdfFile" in item or "title" in item)
            for item in candidate
        ):
            publications_raw = candidate
            break
        search_pos = idx + len(marker)

    if publications_raw is None:
        raise RuntimeError(
            f"Could not find a `publications` array in the RSC payload of {page_url}."
        )

    origin = extract_origin(page_url)
    collected: List[Dict[str, Any]] = []
    seen_urls = set()

    for entry in publications_raw:
        if not isinstance(entry, dict):
            continue
        normalized = _normalize_publication_entry(entry, origin, text_chunks=text_chunks)
        if not normalized:
            continue
        if normalized["pdf_url"] in seen_urls:
            continue
        seen_urls.add(normalized["pdf_url"])
        collected.append(normalized)
        if limit > 0 and len(collected) >= limit:
            break

    return collected


def _fetch_publications_from_strapi_api(
    public_base_url: str,
    limit: int = 0,
    timeout: int = 30,
) -> List[Dict[str, Any]]:
    """Fetches publications with PDFs directly from a Strapi REST `/api/publications` endpoint."""
    api_url = f"{normalize_base_url(public_base_url)}/api/publications"
    collected: List[Dict[str, Any]] = []
    page = 1

    with httpx.Client(timeout=float(timeout), follow_redirects=True) as client:
        while True:
            if limit > 0 and len(collected) >= limit:
                break

            params = {
                "pagination[page]": page,
                "pagination[pageSize]": 100,
                "fields[0]": "documentId",
                "fields[1]": "title",
                "fields[2]": "slug",
                "fields[3]": "openAlexId",
                "fields[4]": "doi",
                "fields[5]": "year",
                "fields[6]": "kind",
                "fields[7]": "cited_by",
                "fields[8]": "abstract",
                "populate[pdfFile][fields][0]": "name",
                "populate[pdfFile][fields][1]": "url",
            }
            resp = client.get(api_url, params=params)
            resp.raise_for_status()
            payload = resp.json()
            entries = payload.get("data") or []
            if not entries:
                break

            for entry in entries:
                attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else entry
                normalized = _normalize_publication_entry(attrs, public_base_url)
                if not normalized:
                    continue
                collected.append(normalized)
                if limit > 0 and len(collected) >= limit:
                    break

            meta = payload.get("meta", {}).get("pagination", {})
            page_count = meta.get("pageCount") or 0
            if not page_count or page >= page_count:
                break
            page += 1

    return collected


def _looks_like_web_publications_page(url: str) -> bool:
    path = urlsplit((url or "").strip()).path.rstrip("/").lower()
    return path.endswith("/research/publications") or path.endswith("/publications")


def fetch_public_publications_with_pdfs(
    public_base_url: str,
    limit: int = 0,
    timeout: int = 60,
) -> List[Dict[str, Any]]:
    """
    Fetches publications that have a PDF file from either:
      1. The public Next.js publications page (e.g. `https://airi.utcluj.ro/research/publications`), OR
      2. A Strapi REST API (`/api/publications`), with automatic fallback to
         `{origin}/research/publications` if `/api/publications` returns 403/404.
    If `limit <= 0`, fetches ALL publications with PDFs.
    """
    cleaned_url = (public_base_url or DEFAULT_PUBLIC_STRAPI).strip().rstrip("/")

    if _looks_like_web_publications_page(cleaned_url):
        return fetch_publications_from_web_page(cleaned_url, limit=limit, timeout=timeout)

    try:
        return _fetch_publications_from_strapi_api(cleaned_url, limit=limit, timeout=timeout)
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code in (403, 404):
            fallback_page = f"{extract_origin(cleaned_url)}/research/publications"
            logger.warning(
                "Strapi API returned HTTP %d at %s/api/publications (likely restricted by nginx). "
                "Falling back to public publications page: %s",
                exc.response.status_code,
                normalize_base_url(cleaned_url),
                fallback_page,
            )
            return fetch_publications_from_web_page(fallback_page, limit=limit, timeout=timeout)
        raise


def find_existing_local_publication(
    client: httpx.Client,
    local_api_url: str,
    headers: Dict[str, str],
    title: str,
    open_alex_id: Optional[str] = None,
    doi: Optional[str] = None,
    slug: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Checks if a publication already exists in local Strapi by querying live drafts
    (`status=draft`) using stable identifiers (`openAlexId`, `doi`, `slug`) first,
    then `title`. If not found in drafts (e.g., an editor edited an unpublished draft
    title), falls back to matching the published `title` and fetches its draft record
    so pending edits are respected and inspected accurately.
    """
    base_fields = {
        "pagination[pageSize]": 1,
        "fields[0]": "documentId",
        "fields[1]": "title",
        "populate[pdfFile][fields][0]": "id",
        "populate[pdfFile][fields][1]": "url",
    }

    lookup_filters: List[Tuple[str, str]] = []
    for field_name, raw_val in (
        ("openAlexId", open_alex_id),
        ("doi", doi),
        ("slug", slug),
        ("title", title),
    ):
        clean_val = str(raw_val or "").strip()
        if clean_val:
            lookup_filters.append((field_name, clean_val))

    for field_name, value in lookup_filters:
        resp = client.get(
            f"{local_api_url}/publications",
            headers=headers,
            params={
                "status": "draft",
                f"filters[{field_name}][$eq]": value,
                **base_fields,
            },
        )
        resp.raise_for_status()
        data = resp.json().get("data") or []
        if data:
            return data[0]

    clean_title = str(title or "").strip()
    if clean_title:
        resp = client.get(
            f"{local_api_url}/publications",
            headers=headers,
            params={
                "status": "published",
                "filters[title][$eq]": clean_title,
                **base_fields,
            },
        )
        resp.raise_for_status()
        data = resp.json().get("data") or []
        if data:
            pub_entry = data[0]
            doc_id = str(pub_entry.get("documentId") or pub_entry.get("id") or "").strip()
            if doc_id:
                draft_resp = client.get(
                    f"{local_api_url}/publications/{doc_id}",
                    headers=headers,
                    params={
                        "status": "draft",
                        "fields[0]": "documentId",
                        "fields[1]": "title",
                        "populate[pdfFile][fields][0]": "id",
                        "populate[pdfFile][fields][1]": "url",
                    },
                )
                if draft_resp.status_code == 200:
                    draft_data = draft_resp.json().get("data")
                    if isinstance(draft_data, dict):
                        return draft_data
            return pub_entry

    return None


def fetch_local_publications_with_pdfs(
    client: httpx.Client,
    local_base: str,
    headers: Dict[str, str],
) -> List[Dict[str, Any]]:
    """Returns all local publication drafts that currently have a PDF."""
    local_api = f"{local_base}/api"
    results: List[Dict[str, Any]] = []
    page = 1
    while True:
        resp = client.get(
            f"{local_api}/publications",
            headers=headers,
            params={
                "status": "draft",
                "pagination[page]": page,
                "pagination[pageSize]": 100,
                "fields[0]": "documentId",
                "fields[1]": "title",
                "fields[2]": "acknowledgment",
                "populate[pdfFile][fields][0]": "name",
                "populate[pdfFile][fields][1]": "url",
            },
        )
        resp.raise_for_status()
        payload = resp.json()
        for entry in payload.get("data") or []:
            attrs = entry.get("attributes") if isinstance(entry.get("attributes"), dict) else entry
            pdf_url = resolve_media_url(attrs.get("pdfFile"), local_base)
            if not pdf_url:
                continue
            results.append(
                {
                    "documentId": entry.get("documentId") or entry.get("id"),
                    "title": attrs.get("title") or "",
                    "pdf_url": pdf_url,
                    "has_ack": bool((attrs.get("acknowledgment") or "").strip()),
                }
            )
        meta = payload.get("meta", {}).get("pagination", {})
        page_count = meta.get("pageCount") or 0
        if not page_count or page >= page_count:
            break
        page += 1
    return results


def list_local_publications(local_url: str, token: str, verify: bool = True, timeout: int = 60) -> int:
    """Prints all local publications with PDFs and their links."""
    local_base = normalize_base_url(local_url)
    headers = {"Authorization": f"Bearer {token.strip()}"} if token and token.strip() else {}

    with httpx.Client(timeout=float(timeout), follow_redirects=True) as client:
        try:
            pubs = fetch_local_publications_with_pdfs(client, local_base, headers)
        except Exception as exc:
            logger.error("Could not list publications from local Strapi at %s: %s", local_base, exc)
            return 1

        logger.info("Local Strapi (%s) has %d publications with PDFs:", local_base, len(pubs))
        broken = 0
        for idx, pub in enumerate(pubs, start=1):
            status = ""
            if verify:
                ok, desc = verify_pdf_accessible(client, pub["pdf_url"])
                status = f"[OK {desc}]" if ok else f"[BROKEN {desc}]"
                broken += 0 if ok else 1
            ack = "ack=yes" if pub["has_ack"] else "ack=no"
            logger.info("  %3d. %s %s | documentId=%s | %s", idx, status, ack, pub["documentId"], pub["title"][:70])
            logger.info("       PDF: %s", pub["pdf_url"])

    if verify and broken:
        logger.warning("%d PDF link(s) are NOT accessible from this machine.", broken)
    return 0


def upload_pdf_to_local_strapi(
    client: httpx.Client,
    local_api_url: str,
    token: str,
    pdf_bytes: bytes,
    filename: str,
) -> Dict[str, Any]:
    """Uploads PDF bytes to local Strapi `/api/upload` and returns the uploaded file metadata."""
    upload_headers = {"Authorization": f"Bearer {token}"}
    files = {"files": (filename, pdf_bytes, "application/pdf")}
    resp = client.post(
        f"{local_api_url}/upload",
        headers=upload_headers,
        files=files,
    )
    resp.raise_for_status()
    uploaded_list = resp.json()
    if not isinstance(uploaded_list, list) or not uploaded_list:
        raise RuntimeError(f"Unexpected /api/upload response: {uploaded_list}")
    return uploaded_list[0]


def seed_publications(
    public_url: str,
    local_url: str,
    token: str,
    limit: int = 0,
    timeout: int = 60,
    transport: Optional[httpx.BaseTransport] = None,
) -> int:
    if not token or not token.strip():
        logger.error(
            "Missing STRAPI_API_TOKEN! Create a 'Full access' API Token in your local Strapi Admin "
            "(http://localhost:1337/strapi/admin -> Settings -> API Tokens) and put it in .env "
            "next to this script (see sample.env) or pass --token."
        )
        return 1

    clean_token = token.strip()
    local_base = normalize_base_url(local_url)
    local_api = f"{local_base}/api"
    json_headers = {
        "Authorization": f"Bearer {clean_token}",
        "Content-Type": "application/json",
    }

    limit_desc = f"up to {limit}" if limit > 0 else "ALL"
    logger.info("1. Fetching %s publications with PDFs from public source (%s)...", limit_desc, public_url)
    public_papers = fetch_public_publications_with_pdfs(public_url, limit=limit, timeout=timeout)
    logger.info("   Found %d publications with PDFs from public source.", len(public_papers))

    if not public_papers:
        logger.warning("No publications with PDFs found from public source.")
        return 0

    created_count = 0
    skipped_count = 0
    failed_count = 0
    seeded_links: List[Tuple[str, str, bool]] = []

    client_kwargs: Dict[str, Any] = {"timeout": float(timeout), "follow_redirects": True}
    if transport is not None:
        client_kwargs["transport"] = transport

    logger.info("2. Copying publications + PDFs into local Strapi (%s)...", local_base)
    with httpx.Client(**client_kwargs) as client:
        for idx, paper in enumerate(public_papers, start=1):
            title = paper["title"]
            pdf_url = paper["pdf_url"]
            pdf_name = paper["pdf_name"]

            logger.info("[%d/%d] Processing: '%s'", idx, len(public_papers), title[:75])

            try:
                existing = find_existing_local_publication(
                    client,
                    local_api,
                    json_headers,
                    title,
                    open_alex_id=paper.get("openAlexId"),
                    doi=paper.get("doi"),
                    slug=paper.get("slug"),
                )
            except httpx.HTTPStatusError as http_err:
                logger.error(
                    "Local Strapi returned HTTP %d at %s/publications. "
                    "Make sure your STRAPI_API_TOKEN is a valid 'Full access' token from local Strapi!",
                    http_err.response.status_code,
                    local_api,
                )
                return 1
            except Exception as conn_err:
                logger.error(
                    "Could not connect to local Strapi at %s (%s). Is local Strapi running on port 1337?",
                    local_base,
                    conn_err,
                )
                return 1

            existing_attrs = (existing or {}).get("attributes") or existing or {}
            existing_pdf_url = resolve_media_url(existing_attrs.get("pdfFile"), local_base) if existing else None

            if existing and existing_pdf_url:
                doc_id = existing.get("documentId") or existing.get("id")
                ok, desc = verify_pdf_accessible(client, existing_pdf_url)
                logger.info(
                    "   -> Already exists in local Strapi (documentId=%s). Skipping. PDF %s: %s",
                    doc_id,
                    "OK" if ok else f"BROKEN ({desc})",
                    existing_pdf_url,
                )
                seeded_links.append((title, existing_pdf_url, ok))
                skipped_count += 1
                continue

            try:
                logger.info("   -> Downloading PDF from public source: %s", pdf_url)
                pdf_resp = client.get(pdf_url)
                pdf_resp.raise_for_status()
                pdf_bytes = pdf_resp.content

                logger.info(
                    "   -> Uploading PDF (%d KB) to local Strapi (%s/upload)...",
                    len(pdf_bytes) // 1024,
                    local_api,
                )
                uploaded_file = upload_pdf_to_local_strapi(
                    client=client,
                    local_api_url=local_api,
                    token=clean_token,
                    pdf_bytes=pdf_bytes,
                    filename=pdf_name,
                )
                attachment_id = uploaded_file.get("id")
                local_pdf_url = resolve_media_url(uploaded_file.get("url"), local_base) or ""

                pub_payload: Dict[str, Any] = {
                    "title": title,
                    "slug": paper.get("slug"),
                    "openAlexId": paper.get("openAlexId"),
                    "doi": paper.get("doi"),
                    "year": paper.get("year"),
                    "kind": paper.get("kind"),
                    "cited_by": paper.get("cited_by", 0),
                    "abstract": paper.get("abstract"),
                    "pdfFile": attachment_id,
                    "publishedAt": utc_iso_now(),
                }
                pub_payload = {
                    k: v for k, v in pub_payload.items() if v is not None and (not isinstance(v, str) or v.strip() != "")
                }

                if existing:
                    doc_id = existing.get("documentId") or existing.get("id")
                    # Always target `status=draft` so attaching a PDF to an existing publication
                    # NEVER inadvertently publishes unrelated pending draft edits (e.g. title).
                    resp = client.put(
                        f"{local_api}/publications/{doc_id}",
                        headers=json_headers,
                        params={"status": "draft"},
                        json={"data": {"pdfFile": attachment_id}},
                    )
                    resp.raise_for_status()
                    action = "Attached PDF to existing local publication draft"
                else:
                    resp = client.post(
                        f"{local_api}/publications",
                        headers=json_headers,
                        json={"data": pub_payload},
                    )
                    resp.raise_for_status()
                    created_data = resp.json().get("data") or {}
                    doc_id = created_data.get("documentId") or created_data.get("id")
                    action = "Created in local Strapi"

                ok, desc = verify_pdf_accessible(client, local_pdf_url)
                logger.info(
                    "   -> %s! documentId=%s | PDF %s: %s",
                    action,
                    doc_id,
                    "OK" if ok else f"BROKEN ({desc})",
                    local_pdf_url,
                )
                seeded_links.append((title, local_pdf_url, ok))
                created_count += 1
            except Exception as item_err:
                failed_count += 1
                logger.error("   -> Failed to seed '%s': %s", title[:60], item_err)

    broken_count = sum(1 for _, _, ok in seeded_links if not ok)

    logger.info("============================================================")
    logger.info(
        "Seeding finished! Created/Updated=%d | Skipped=%d | Failed=%d | Broken PDF links=%d",
        created_count,
        skipped_count,
        failed_count,
        broken_count,
    )
    logger.info("Local PDF links:")
    for title, link, ok in seeded_links:
        logger.info("  %s %s  <- %s", "[OK]    " if ok else "[BROKEN]", link, title[:60])
    logger.info("Strapi Admin: %s/strapi/admin", local_base)
    logger.info("============================================================")
    # A broken PDF link is a seeding failure too: the pipeline cannot process it.
    if failed_count == 0 and broken_count == 0:
        return 0
    logger.error(
        "Seeding finished with failures (failed=%d, broken_pdf_links=%d).",
        failed_count,
        broken_count,
    )
    return 2


def main() -> int:
    load_standalone_dotenv()

    default_local = normalize_base_url(
        os.getenv("LOCAL_STRAPI_URL")
        or os.getenv("STRAPI_URL")
        or DEFAULT_LOCAL_STRAPI
    )
    if "airi.utcluj.ro" in default_local:
        default_local = DEFAULT_LOCAL_STRAPI

    parser = argparse.ArgumentParser(
        description="Standalone script to populate local Strapi with publications and PDFs from the public AIRI site."
    )
    parser.add_argument(
        "--public-url",
        default=os.getenv("SEED_PUBLIC_STRAPI_URL", DEFAULT_PUBLIC_STRAPI),
        help=f"Source public publications page or Strapi URL (default: {DEFAULT_PUBLIC_STRAPI})",
    )
    parser.add_argument(
        "--local-url",
        default=default_local,
        help=f"Target local Strapi URL (default: {DEFAULT_LOCAL_STRAPI})",
    )
    parser.add_argument(
        "--token",
        default=os.getenv("STRAPI_API_TOKEN", ""),
        help="Full-access API Token from your local Strapi Admin (defaults to STRAPI_API_TOKEN from .env)",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=0,
        help="Max publications to copy (default: 0 = ALL publications with PDFs)",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="Do not seed; only list local publications with PDFs",
    )
    parser.add_argument(
        "--no-verify",
        action="store_true",
        help="With --list: skip downloading each PDF to check it is accessible",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    if args.list:
        return list_local_publications(args.local_url, args.token, verify=not args.no_verify)

    return seed_publications(
        public_url=args.public_url,
        local_url=args.local_url,
        token=args.token,
        limit=args.limit,
    )


if __name__ == "__main__":
    raise SystemExit(main())
