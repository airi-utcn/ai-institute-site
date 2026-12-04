"""
Unit tests for StrapiAckClient in coordinator_service/utils.py.
Verifies:
- Correct pagination over Strapi v4 and v5 payloads + `has_existing_acknowledgment` detection
- Draft-only writeback (`PUT /api/publications/{documentId}?status=draft`) so pending draft edits
  (e.g. unpublished draft title/slug) are NEVER published to the public API
- Editorial text guard: preserves existing `acknowledgment` on either draft or published state
- Strict attachment version verification: refuses writeback if the PDF attachment changed in Strapi
- No bare filename matching: two publications sharing a basename (`main.pdf`) never cross-contaminate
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
    def test_pagination_and_pdf_filtering(self) -> None:
        methods_called: List[str] = []

        def mock_handler(request: httpx.Request) -> httpx.Response:
            methods_called.append(request.method)
            url = str(request.url)
            if "pagination%5Bpage%5D=1" in url or "page=1" in url:
                data = {
                    "data": [
                        {
                            "documentId": "doc-str-1",
                            "title": "Paper with PDF",
                            "acknowledgment": None,
                            "pdfFile": {"id": 1, "url": "/uploads/p1.pdf", "hash": "h1"},
                        },
                        {
                            "documentId": "doc-str-2",
                            "title": "Paper without PDF",
                            "pdfFile": None,
                        },
                    ],
                    "meta": {
                        "pagination": {
                            "page": 1,
                            "pageSize": 2,
                            "pageCount": 2,
                            "total": 3,
                        }
                    },
                }
            else:
                data = {
                    "data": [
                        {
                            "documentId": "doc-str-3",
                            "title": "Second Page Paper",
                            "acknowledgment": "Editor wrote this.",
                            "pdfFile": {"id": 3, "url": "/uploads/p3.pdf", "hash": "h3"},
                        }
                    ],
                    "meta": {
                        "pagination": {
                            "page": 2,
                            "pageSize": 2,
                            "pageCount": 2,
                            "total": 3,
                        }
                    },
                }
            return httpx.Response(200, json=data)

        transport = httpx.MockTransport(mock_handler)
        client = StrapiAckClient(
            api_base_url="https://airi.utcluj.ro/strapi",
            token="test-token",
            media_base_url="https://airi.utcluj.ro/strapi",
            page_size=2,
            timeout=5,
            transport=transport,
        )

        papers = list(client.iter_publications_with_pdfs())

        self.assertEqual(methods_called, ["GET", "GET"])
        self.assertEqual(len(papers), 2)
        self.assertEqual(papers[0]["paper_id"], "doc-str-1")
        self.assertEqual(papers[0]["pdf_path"], "https://airi.utcluj.ro/strapi/uploads/p1.pdf")
        self.assertFalse(papers[0]["has_existing_acknowledgment"])
        self.assertEqual(papers[1]["paper_id"], "doc-str-3")
        self.assertTrue(papers[1]["has_existing_acknowledgment"])

    def test_draft_only_writeback_does_not_publish_pending_edits(self) -> None:
        put_calls: List[Dict[str, Any]] = []
        pdf_media = {"id": 42, "url": "/uploads/horizon_paper_abc.pdf", "hash": "horizon_abc"}
        expected_att = extract_media_identity(
            pdf_media,
            "https://airi.utcluj.ro/strapi/uploads/horizon_paper_abc.pdf",
        )

        # Simulate a Strapi v5 publication with a public title AND an unpublished draft title!
        live_published = {
            "documentId": "strapi-doc-xyz987",
            "title": "Public Reviewed Title",
            "slug": "public-reviewed-title",
            "acknowledgment": "",
            "pdfFile": pdf_media,
        }
        pending_draft = {
            "documentId": "strapi-doc-xyz987",
            "title": "Unpublished Draft Title WIP",
            "slug": "unpublished-draft-title-wip",
            "acknowledgment": None,
            "pdfFile": pdf_media,
        }

        def mock_handler(request: httpx.Request) -> httpx.Response:
            status_param = request.url.params.get("status")
            if request.method == "GET" and request.url.path == "/strapi/api/publications/strapi-doc-xyz987":
                if status_param == "draft":
                    return httpx.Response(200, json={"data": pending_draft})
                return httpx.Response(200, json={"data": live_published})

            if request.method == "PUT" and request.url.path == "/strapi/api/publications/strapi-doc-xyz987":
                body = json.loads(request.content.decode("utf-8"))
                put_calls.append(
                    {
                        "status_param": status_param,
                        "body": body,
                        "auth": request.headers.get("Authorization"),
                    }
                )
                # Mirror Strapi v5 behavior: status=draft updates draft ONLY; missing status publishes draft!
                if status_param == "draft":
                    pending_draft["acknowledgment"] = body["data"]["acknowledgment"]
                else:
                    live_published["title"] = pending_draft["title"]
                    live_published["slug"] = pending_draft["slug"]
                    live_published["acknowledgment"] = body["data"]["acknowledgment"]
                return httpx.Response(200, json={"data": pending_draft})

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
        self.assertEqual(len(put_calls), 1)
        self.assertEqual(put_calls[0]["status_param"], "draft")
        self.assertEqual(put_calls[0]["auth"], "Bearer secret-api-token")
        self.assertEqual(
            put_calls[0]["body"],
            {"data": {"acknowledgment": "This work was funded by Horizon Europe grant 101136216."}},
        )
        # Public title & slug remained untouched!
        self.assertEqual(live_published["title"], "Public Reviewed Title")
        self.assertEqual(live_published["slug"], "public-reviewed-title")
        self.assertEqual(
            pending_draft["acknowledgment"],
            "This work was funded by Horizon Europe grant 101136216.",
        )

    def test_editorial_acknowledgment_guard_prevents_overwrite(self) -> None:
        put_called = False
        pdf_media = {"id": 9, "url": "/uploads/editor_paper.pdf", "hash": "ed_9"}
        expected_att = extract_media_identity(pdf_media, "https://airi.utcluj.ro/strapi/uploads/editor_paper.pdf")

        def mock_handler(request: httpx.Request) -> httpx.Response:
            nonlocal put_called
            if request.method == "PUT":
                put_called = True
                return httpx.Response(200, json={"data": {}})

            status_param = request.url.params.get("status")
            if status_param == "draft":
                return httpx.Response(
                    200,
                    json={
                        "data": {
                            "documentId": "doc-edited",
                            "acknowledgment": "Hand-curated acknowledgment by editor.",
                            "pdfFile": pdf_media,
                        }
                    },
                )
            return httpx.Response(
                200,
                json={
                    "data": {
                        "documentId": "doc-edited",
                        "acknowledgment": "",
                        "pdfFile": pdf_media,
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
            expected_attachment_version=expected_att,
            expected_pdf_path="https://airi.utcluj.ro/strapi/uploads/editor_paper.pdf",
        )

        self.assertEqual(outcome, StrapiSyncOutcome.PRESERVED_EXISTING)
        self.assertFalse(put_called)

    def test_attachment_version_mismatch_and_no_basename_matching(self) -> None:
        put_called = False

        def mock_handler(request: httpx.Request) -> httpx.Response:
            nonlocal put_called
            if request.method == "PUT":
                put_called = True
                return httpx.Response(200, json={"data": {}})

            if request.url.path == "/strapi/api/publications/doc-a":
                # Attachment on doc-a was replaced with v2 while v1 was in the queue!
                return httpx.Response(
                    200,
                    json={
                        "data": {
                            "documentId": "doc-a",
                            "acknowledgment": "",
                            "pdfFile": {"id": 200, "url": "/uploads/new_v2.pdf", "hash": "new_v2"},
                        }
                    },
                )

            if request.url.path == "/strapi/api/publications":
                # Exact `$eq` filter check: ensure `$endsWith` is NEVER used!
                self.assertNotIn("filters[pdfFile][url][$endsWith]", str(request.url))
                # Simulate two different documents sharing the same path (ambiguous) -> must refuse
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

        # 1. Replaced attachment on doc-a -> refused with STALE_ATTACHMENT
        outcome = client.sync_publication_acknowledgment(
            document_id="doc-a",
            acknowledgment_text="Old v1 extracted text",
            expected_attachment_version="id=100|hash=old_v1|url=/uploads/old_v1.pdf",
            expected_pdf_path="https://airi.utcluj.ro/strapi/uploads/old_v1.pdf",
        )
        self.assertEqual(outcome, StrapiSyncOutcome.STALE_ATTACHMENT)
        self.assertFalse(put_called)

        # 2. Ambiguous URL lookup -> returns None without guessing by basename
        self.assertIsNone(
            client.find_unique_publication_by_exact_pdf_url(
                "https://airi.utcluj.ro/strapi/uploads/shared/main.pdf"
            )
        )


if __name__ == "__main__":
    unittest.main()
