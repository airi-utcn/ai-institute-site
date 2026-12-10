"""
Unit tests for services/strapi-populate/seed_local_strapi.py.
Reproduces and verifies the fix for the seeder publishing unrelated pending draft edits:
- When attaching a PDF to an existing local publication, `PUT /api/publications/{doc_id}`
  MUST include `status=draft` so a pending draft title change is NEVER published.
- When an editor has already edited the draft title, `find_existing_local_publication`
  still finds the existing publication via stable identifiers (`openAlexId`/`doi`/`slug`)
  or via published title fallback -> draft fetch instead of creating a duplicate.
"""

import json
import sys
import unittest
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import patch

import httpx

SEEDER_DIR = Path(__file__).resolve().parent
if str(SEEDER_DIR) not in sys.path:
    sys.path.insert(0, str(SEEDER_DIR))

import seed_local_strapi as seeder  # noqa: E402


class TestSeedLocalStrapiDraftSafety(unittest.TestCase):
    def test_attaching_pdf_to_existing_publication_never_publishes_pending_draft_title(self) -> None:
        # Simulate local Strapi v5 state: publication already exists with a published title
        # AND an unpublished pending draft title change (and no PDF attached yet).
        published_row: Dict[str, Any] = {
            "documentId": "doc-existing-1",
            "title": "Original Published Title",
            "slug": "original-paper-slug",
            "openAlexId": "W123456789",
            "pdfFile": None,
        }
        draft_row: Dict[str, Any] = {
            "documentId": "doc-existing-1",
            "title": "Pending Unpublished Draft Title WIP",
            "slug": "original-paper-slug",
            "openAlexId": "W123456789",
            "pdfFile": None,
        }
        put_calls: List[Dict[str, Any]] = []

        def mock_handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            status_param = request.url.params.get("status")

            if request.method == "GET" and path == "/public/paper.pdf":
                return httpx.Response(200, content=b"%PDF-1.4 fake pdf", headers={"content-type": "application/pdf"})

            if request.method == "GET" and path == "/uploads/paper.pdf":
                return httpx.Response(200, content=b"%PDF-1.4 fake pdf", headers={"content-type": "application/pdf"})

            if request.method == "POST" and path == "/api/upload":
                return httpx.Response(200, json=[{"id": 77, "url": "/uploads/paper.pdf"}])

            if request.method == "GET" and path == "/api/publications":
                row = draft_row if status_param == "draft" else published_row
                for field in ("openAlexId", "doi", "slug", "title"):
                    expected = request.url.params.get(f"filters[{field}][$eq]")
                    if expected is not None:
                        matches = row.get(field) == expected
                        return httpx.Response(200, json={"data": [dict(row)] if matches else []})
                return httpx.Response(200, json={"data": []})

            if request.method == "GET" and path == "/api/publications/doc-existing-1":
                row = draft_row if status_param == "draft" else published_row
                return httpx.Response(200, json={"data": dict(row)})

            if request.method == "PUT" and path == "/api/publications/doc-existing-1":
                body = json.loads(request.content.decode("utf-8"))
                put_calls.append({"status": status_param, "body": body})
                if status_param == "draft":
                    # Strapi v5 draft-only PUT updates draft WITHOUT publishing pending edits
                    draft_row["pdfFile"] = {"id": body["data"]["pdfFile"], "url": "/uploads/paper.pdf"}
                else:
                    # Strapi v5 PUT without status=draft publishes the entire draft (the bug!)
                    draft_row["pdfFile"] = {"id": body["data"]["pdfFile"], "url": "/uploads/paper.pdf"}
                    published_row["title"] = draft_row["title"]
                    published_row["pdfFile"] = draft_row["pdfFile"]
                return httpx.Response(200, json={"data": dict(draft_row)})

            return httpx.Response(404, json={"error": f"Unexpected {request.method} {request.url}"})

        public_papers = [
            {
                "title": "Original Published Title",
                "slug": "original-paper-slug",
                "openAlexId": "W123456789",
                "doi": None,
                "year": 2025,
                "kind": "article",
                "cited_by": 3,
                "abstract": "Sample abstract",
                "pdf_url": "http://localhost:1337/public/paper.pdf",
                "pdf_name": "paper.pdf",
            }
        ]

        with patch.object(seeder, "fetch_public_publications_with_pdfs", return_value=public_papers):
            rc = seeder.seed_publications(
                public_url="https://airi.utcluj.ro/research/publications",
                local_url="http://localhost:1337",
                token="test-token",
                transport=httpx.MockTransport(mock_handler),
            )

        self.assertEqual(rc, 0)
        self.assertEqual(len(put_calls), 1)
        self.assertEqual(put_calls[0]["status"], "draft")
        self.assertEqual(put_calls[0]["body"], {"data": {"pdfFile": 77}})
        # Published title MUST remain untouched while draft receives the PDF!
        self.assertEqual(published_row["title"], "Original Published Title")
        self.assertIsNone(published_row["pdfFile"])
        self.assertEqual(draft_row["title"], "Pending Unpublished Draft Title WIP")
        self.assertEqual(draft_row["pdfFile"]["id"], 77)

    def test_broken_existing_pdf_link_fails_the_seed_run(self) -> None:
        existing_row: Dict[str, Any] = {
            "documentId": "doc-broken-pdf",
            "title": "Existing Paper With Missing PDF",
            "openAlexId": "W987654321",
            "pdfFile": {"id": 5, "url": "/uploads/missing.pdf"},
        }

        def mock_handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            if request.method == "GET" and path == "/api/publications":
                return httpx.Response(200, json={"data": [dict(existing_row)]})
            if request.method == "GET" and path == "/uploads/missing.pdf":
                return httpx.Response(404)
            return httpx.Response(404, json={"error": f"Unexpected {request.method} {request.url}"})

        public_papers = [
            {
                "title": "Source Title That Does Not Matter",
                "slug": "source-title",
                "openAlexId": "W987654321",
                "doi": None,
                "year": 2025,
                "kind": "article",
                "cited_by": 0,
                "abstract": None,
                "pdf_url": "http://localhost:1337/public/source.pdf",
                "pdf_name": "source.pdf",
            }
        ]

        with patch.object(seeder, "fetch_public_publications_with_pdfs", return_value=public_papers):
            rc = seeder.seed_publications(
                public_url="https://airi.utcluj.ro/research/publications",
                local_url="http://localhost:1337",
                token="test-token",
                transport=httpx.MockTransport(mock_handler),
            )

        self.assertEqual(rc, 2)

    def test_title_only_publication_with_edited_draft_title_matches_existing_without_duplicate(self) -> None:
        published_row: Dict[str, Any] = {
            "documentId": "doc-title-only",
            "title": "Published Title Only",
            "pdfFile": None,
        }
        draft_row: Dict[str, Any] = {
            "documentId": "doc-title-only",
            "title": "Edited Draft Title WIP",
            "pdfFile": None,
        }
        post_created = False
        put_statuses: List[Any] = []

        def mock_handler(request: httpx.Request) -> httpx.Response:
            nonlocal post_created
            path = request.url.path
            status_param = request.url.params.get("status")

            if request.method == "GET" and path in ("/public/p2.pdf", "/uploads/p2.pdf"):
                return httpx.Response(200, content=b"%PDF-1.4 fake pdf", headers={"content-type": "application/pdf"})
            if request.method == "POST" and path == "/api/upload":
                return httpx.Response(200, json=[{"id": 88, "url": "/uploads/p2.pdf"}])
            if request.method == "GET" and path == "/api/publications":
                row = draft_row if status_param == "draft" else published_row
                expected_title = request.url.params.get("filters[title][$eq]")
                return httpx.Response(200, json={"data": [dict(row)] if row["title"] == expected_title else []})
            if request.method == "GET" and path == "/api/publications/doc-title-only":
                return httpx.Response(200, json={"data": dict(draft_row)})
            if request.method == "POST" and path == "/api/publications":
                post_created = True
                return httpx.Response(201, json={"data": {"documentId": "duplicate-should-not-happen"}})
            if request.method == "PUT" and path == "/api/publications/doc-title-only":
                put_statuses.append(status_param)
                if status_param == "draft":
                    draft_row["pdfFile"] = {"id": 88, "url": "/uploads/p2.pdf"}
                else:
                    published_row["title"] = draft_row["title"]
                return httpx.Response(200, json={"data": dict(draft_row)})
            return httpx.Response(404, json={"error": "Not found"})

        public_papers = [
            {
                "title": "Published Title Only",
                "slug": None,
                "openAlexId": None,
                "doi": None,
                "year": 2025,
                "kind": "article",
                "cited_by": 0,
                "abstract": None,
                "pdf_url": "http://localhost:1337/public/p2.pdf",
                "pdf_name": "p2.pdf",
            }
        ]

        with patch.object(seeder, "fetch_public_publications_with_pdfs", return_value=public_papers):
            rc = seeder.seed_publications(
                public_url="https://airi.utcluj.ro/research/publications",
                local_url="http://localhost:1337",
                token="test-token",
                transport=httpx.MockTransport(mock_handler),
            )

        self.assertEqual(rc, 0)
        self.assertFalse(post_created)
        self.assertEqual(put_statuses, ["draft"])
        self.assertEqual(published_row["title"], "Published Title Only")
        self.assertEqual(draft_row["title"], "Edited Draft Title WIP")
        self.assertEqual(draft_row["pdfFile"]["id"], 88)


if __name__ == "__main__":
    unittest.main()
