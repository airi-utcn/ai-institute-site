"""
Unit tests for StrapiAckClient in coordinator_service/utils.py.
Verifies:
- Draft-first discovery (`status=draft`) so PDFs removed from a draft are never queued,
  plus published acknowledgment lookup (`status=published`) so published-only acknowledgments
  still set `has_existing_acknowledgment=True`
- Atomic draft writeback (`POST /api/publications/{documentId}/acknowledgment-draft`)
  sending `acknowledgment`, `expectedAttachmentVersion`, and `expectedPdfUrl`
- Mapping of atomic server outcomes:
  - 200 `updated_draft` -> StrapiSyncOutcome.UPDATED_DRAFT
  - 200 `preserved_existing` -> StrapiSyncOutcome.PRESERVED_EXISTING
  - 409 `stale_attachment` -> StrapiSyncOutcome.STALE_ATTACHMENT
  - 404 `not_found` -> StrapiSyncOutcome.NOT_FOUND
  - 404 without route outcome / 401 / 403 / 500 -> StrapiSyncOutcome.ERROR
- Strict draft lookup (`status=draft` + exact `$eq`, never `$endsWith`) for `--pdf-url`
"""

import json
import unittest
from typing import Any, Dict, List

import httpx

from coordinator_service.utils import (
    StrapiAckClient,
    StrapiSyncOutcome,
    extract_media_identity,
    extract_pdf_url_suffix,
)


class TestStrapiClient(unittest.TestCase):
    def test_pagination_draft_discovery_and_published_ack_guard(self) -> None:
        draft_pages_called: List[str] = []
        published_queries: List[str] = []

        def mock_handler(request: httpx.Request) -> httpx.Response:
            status_param = request.url.params.get("status")
            page = request.url.params.get("pagination[page]", "1")

            if status_param == "published":
                published_queries.append(str(request.url))
                return httpx.Response(
                    200,
                    json={
                        "data": [
                            {
                                "documentId": "doc-pub-ack-only",
                                "acknowledgment": "Published editorial acknowledgment.",
                            },
                            {
                                "documentId": "doc-removed-pdf-in-draft",
                                "acknowledgment": None,
                                "pdfFile": {"id": 99, "url": "/uploads/old_pub.pdf", "hash": "old"},
                            },
                        ],
                        "meta": {"pagination": {"page": 1, "pageSize": 2, "pageCount": 1, "total": 2}},
                    },
                )

            self.assertEqual(status_param, "draft")
            draft_pages_called.append(page)
            if page == "1":
                data = {
                    "data": [
                        {
                            "documentId": "doc-str-1",
                            "title": "Paper with PDF",
                            "acknowledgment": None,
                            "pdfFile": {"id": 1, "url": "/uploads/p1.pdf", "hash": "h1"},
                        },
                        {
                            # PDF was removed from draft (even though published still had it)
                            "documentId": "doc-removed-pdf-in-draft",
                            "title": "Paper with PDF removed from draft",
                            "acknowledgment": None,
                            "pdfFile": None,
                        },
                    ],
                    "meta": {"pagination": {"page": 1, "pageSize": 2, "pageCount": 2, "total": 4}},
                }
            else:
                data = {
                    "data": [
                        {
                            "documentId": "doc-str-3",
                            "title": "Second Page Paper (Draft Ack)",
                            "acknowledgment": "Editor wrote this in draft.",
                            "pdfFile": {"id": 3, "url": "/uploads/p3.pdf", "hash": "h3"},
                        },
                        {
                            "documentId": "doc-pub-ack-only",
                            "title": "Blank draft ack, but published has ack",
                            "acknowledgment": "",
                            "pdfFile": {"id": 4, "url": "/uploads/p4.pdf", "hash": "h4"},
                        },
                    ],
                    "meta": {"pagination": {"page": 2, "pageSize": 2, "pageCount": 2, "total": 4}},
                }
            return httpx.Response(200, json=data)

        client = StrapiAckClient(
            api_base_url="https://airi.utcluj.ro/strapi",
            token="test-token",
            media_base_url="https://airi.utcluj.ro/strapi",
            page_size=2,
            timeout=5,
            transport=httpx.MockTransport(mock_handler),
        )

        papers = list(client.iter_publications_with_pdfs())

        self.assertEqual(len(published_queries), 1)
        self.assertEqual(draft_pages_called, ["1", "2"])
        self.assertEqual([p["paper_id"] for p in papers], ["doc-str-1", "doc-str-3", "doc-pub-ack-only"])
        self.assertEqual(papers[0]["pdf_path"], "https://airi.utcluj.ro/strapi/uploads/p1.pdf")
        self.assertFalse(papers[0]["has_existing_acknowledgment"])
        self.assertTrue(papers[1]["has_existing_acknowledgment"])
        self.assertTrue(papers[2]["has_existing_acknowledgment"])

    def test_atomic_draft_writeback_posts_expected_payload(self) -> None:
        post_calls: List[Dict[str, Any]] = []
        pdf_media = {"id": 42, "url": "/uploads/horizon_paper_abc.pdf", "hash": "horizon_abc"}
        expected_att = extract_media_identity(
            pdf_media,
            "https://airi.utcluj.ro/strapi/uploads/horizon_paper_abc.pdf",
        )

        def mock_handler(request: httpx.Request) -> httpx.Response:
            if (
                request.method == "POST"
                and request.url.path == "/strapi/api/publications/strapi-doc-xyz987/acknowledgment-draft"
            ):
                body = json.loads(request.content.decode("utf-8"))
                post_calls.append(
                    {
                        "body": body,
                        "auth": request.headers.get("Authorization"),
                    }
                )
                return httpx.Response(
                    200,
                    json={
                        "data": {
                            "outcome": "updated_draft",
                            "documentId": "strapi-doc-xyz987",
                        }
                    },
                )
            return httpx.Response(404, json={"error": "Not found"})

        client = StrapiAckClient(
            api_base_url="https://airi.utcluj.ro/strapi",
            token="secret-api-token",
            media_base_url="https://airi.utcluj.ro/strapi",
            transport=httpx.MockTransport(mock_handler),
        )

        self.assertEqual(
            extract_pdf_url_suffix("https://airi.utcluj.ro/strapi/uploads/horizon_paper_abc.pdf"),
            "/uploads/horizon_paper_abc.pdf",
        )

        outcome = client.sync_publication_acknowledgment(
            document_id="strapi-doc-xyz987",
            acknowledgment_text="This work was funded by Horizon Europe grant 101136216.",
            expected_attachment_version=expected_att,
            expected_pdf_path="https://airi.utcluj.ro/strapi/uploads/horizon_paper_abc.pdf",
        )

        self.assertEqual(outcome, StrapiSyncOutcome.UPDATED_DRAFT)
        self.assertEqual(len(post_calls), 1)
        self.assertEqual(post_calls[0]["auth"], "Bearer secret-api-token")
        self.assertEqual(
            post_calls[0]["body"],
            {
                "data": {
                    "acknowledgment": "This work was funded by Horizon Europe grant 101136216.",
                    "expectedAttachmentVersion": expected_att,
                    "expectedPdfUrl": "/uploads/horizon_paper_abc.pdf",
                }
            },
        )

    def test_atomic_editorial_guard_maps_preserved_existing(self) -> None:
        def mock_handler(request: httpx.Request) -> httpx.Response:
            self.assertEqual(request.method, "POST")
            self.assertEqual(request.url.path, "/strapi/api/publications/doc-edited/acknowledgment-draft")
            return httpx.Response(
                200,
                json={
                    "data": {
                        "outcome": "preserved_existing",
                        "documentId": "doc-edited",
                        "reason": "Existing acknowledgment found on draft or published version",
                    }
                },
            )

        client = StrapiAckClient(
            api_base_url="https://airi.utcluj.ro/strapi",
            token="token",
            transport=httpx.MockTransport(mock_handler),
        )

        outcome = client.sync_publication_acknowledgment(
            document_id="doc-edited",
            acknowledgment_text="AI extracted text that should NOT overwrite editor text.",
            expected_attachment_version="id=9|hash=ed_9|url=/uploads/editor_paper.pdf",
            expected_pdf_path="https://airi.utcluj.ro/strapi/uploads/editor_paper.pdf",
        )

        self.assertEqual(outcome, StrapiSyncOutcome.PRESERVED_EXISTING)

    def test_atomic_stale_attachment_and_no_basename_matching(self) -> None:
        def mock_handler(request: httpx.Request) -> httpx.Response:
            if request.method == "POST" and request.url.path == "/strapi/api/publications/doc-a/acknowledgment-draft":
                return httpx.Response(
                    409,
                    json={
                        "data": {
                            "outcome": "stale_attachment",
                            "documentId": "doc-a",
                            "reason": "Draft PDF attachment was removed or changed",
                        }
                    },
                )

            if request.method == "GET" and request.url.path == "/strapi/api/publications":
                # Must query draft state and exact `$eq` filter — NEVER `$endsWith`!
                self.assertEqual(request.url.params.get("status"), "draft")
                self.assertNotIn("filters[pdfFile][url][$endsWith]", str(request.url))
                return httpx.Response(
                    200,
                    json={
                        "data": [
                            {"documentId": "doc-1", "pdfFile": {"id": 1, "url": "/uploads/shared/main.pdf"}},
                            {"documentId": "doc-2", "pdfFile": {"id": 2, "url": "/uploads/shared/main.pdf"}},
                        ]
                    },
                )
            return httpx.Response(404, json={"error": "Not found"})

        client = StrapiAckClient(
            api_base_url="https://airi.utcluj.ro/strapi",
            token="token",
            transport=httpx.MockTransport(mock_handler),
        )

        # 1. Removed or replaced attachment on doc-a -> refused with STALE_ATTACHMENT
        outcome = client.sync_publication_acknowledgment(
            document_id="doc-a",
            acknowledgment_text="Old v1 extracted text",
            expected_attachment_version="id=100|hash=old_v1|url=/uploads/old_v1.pdf",
            expected_pdf_path="https://airi.utcluj.ro/strapi/uploads/old_v1.pdf",
        )
        self.assertEqual(outcome, StrapiSyncOutcome.STALE_ATTACHMENT)

        # 2. Ambiguous URL lookup -> returns None without guessing by basename
        self.assertIsNone(
            client.find_unique_publication_by_exact_pdf_url(
                "https://airi.utcluj.ro/strapi/uploads/shared/main.pdf"
            )
        )

    def test_atomic_not_found_and_refusal_errors(self) -> None:
        responses = [
            # 1. Explicit publication not_found from our route -> NOT_FOUND
            httpx.Response(404, json={"data": {"outcome": "not_found", "documentId": "missing-doc"}}),
            # 2. Generic 404 without outcome (e.g. Strapi server missing route) -> ERROR
            httpx.Response(404, json={"data": None, "error": {"status": 404, "message": "Not Found"}}),
            # 3. 403 Forbidden (read-only token refusing write) -> ERROR
            httpx.Response(403, json={"data": None, "error": {"status": 403, "message": "Forbidden"}}),
            # 4. 500 Server Error -> ERROR
            httpx.Response(500, json={"error": "Internal Server Error"}),
            # 5. Unexpected 200 payload missing `outcome` -> ERROR
            httpx.Response(200, json={"data": {"documentId": "doc-x"}}),
        ]
        call_idx = 0

        def mock_handler(_request: httpx.Request) -> httpx.Response:
            nonlocal call_idx
            resp = responses[call_idx]
            call_idx += 1
            return resp

        client = StrapiAckClient(
            api_base_url="https://airi.utcluj.ro/strapi",
            token="token",
            transport=httpx.MockTransport(mock_handler),
        )

        self.assertEqual(
            client.sync_publication_acknowledgment("missing-doc", "Ack text"),
            StrapiSyncOutcome.NOT_FOUND,
        )
        with self.assertLogs("coordinator_service.utils", level="ERROR"):
            self.assertEqual(
                client.sync_publication_acknowledgment("doc-x", "Ack text"),
                StrapiSyncOutcome.ERROR,
            )
            self.assertEqual(
                client.sync_publication_acknowledgment("doc-x", "Ack text"),
                StrapiSyncOutcome.ERROR,
            )
            self.assertEqual(
                client.sync_publication_acknowledgment("doc-x", "Ack text"),
                StrapiSyncOutcome.ERROR,
            )
            self.assertEqual(
                client.sync_publication_acknowledgment("doc-x", "Ack text"),
                StrapiSyncOutcome.ERROR,
            )


if __name__ == "__main__":
    unittest.main()
