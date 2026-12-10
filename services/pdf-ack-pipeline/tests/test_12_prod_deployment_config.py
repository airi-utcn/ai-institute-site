"""
Static checks for the production deployment wiring.

The extraction tests cover the pipeline itself; these checks make sure the
production Compose file, CI image jobs, Dockerfiles, and environment template
stay consistent so a merge cannot silently leave the pipeline undeployable.
"""

import re
import unittest
from pathlib import Path

from helpers import PIPELINE_ROOT

REPO_ROOT = PIPELINE_ROOT.parent.parent


def _service_block(compose_text: str, service_name: str) -> str:
    """Returns the indented YAML block for a top-level compose service."""
    lines = compose_text.splitlines()
    start = None
    for index, line in enumerate(lines):
        if line == f"  {service_name}:":
            start = index + 1
            break

    if start is None:
        raise AssertionError(f"Service '{service_name}' not found in compose file")

    block = []
    for line in lines[start:]:
        if line and not line.startswith("  "):
            break
        if line.startswith("  ") and not line.startswith("    "):
            break
        block.append(line)
    return "\n".join(block)


class TestProdDeploymentConfig(unittest.TestCase):
    def setUp(self) -> None:
        self.compose_text = (REPO_ROOT / "compose.prod.yaml").read_text(encoding="utf-8")
        self.deploy_text = (REPO_ROOT / ".github/workflows/deploy.yml").read_text(encoding="utf-8")
        self.env_example = (REPO_ROOT / ".env.example").read_text(encoding="utf-8")
        self.readme = (PIPELINE_ROOT / "README.md").read_text(encoding="utf-8")

    def test_prod_compose_wires_pipeline_on_strapi_network(self) -> None:
        worker = _service_block(self.compose_text, "pdf-ack-worker")
        coordinator = _service_block(self.compose_text, "pdf-ack-coordinator")
        rabbitmq = _service_block(self.compose_text, "pdf-ack-rabbitmq")

        self.assertIn("ghcr.io/airi-utcn/ai-institute-site/pdf-ack-worker:latest", worker)
        self.assertIn("ghcr.io/airi-utcn/ai-institute-site/pdf-ack-coordinator:latest", coordinator)
        self.assertIn("public.ecr.aws/docker/library/rabbitmq:3.13-alpine", rabbitmq)

        # The pipeline must share the default Compose network with Strapi and
        # must not publish broker or application ports on the host.
        for name, block in (("rabbitmq", rabbitmq), ("worker", worker), ("coordinator", coordinator)):
            with self.subTest(service=name):
                self.assertNotRegex(block, r"(?m)^\s+network_mode:")
                self.assertNotRegex(block, r"(?m)^\s+ports:")
        self.assertNotIn("5672:5672", self.compose_text)
        self.assertNotIn("15672:", self.compose_text)
        self.assertIn("restart:", rabbitmq)
        self.assertIn("restart:", worker)
        self.assertIn("restart:", coordinator)

        # Resource limits and persistent state.
        self.assertIn("${WORKER_MEM_LIMIT:-5g}", worker)
        self.assertIn("${RABBITMQ_MEM_LIMIT:-512m}", rabbitmq)
        self.assertIn("${COORDINATOR_MEM_LIMIT:-512m}", coordinator)
        self.assertIn("pdf-ack-model-cache:/app/worker_service/.model_cache", worker)
        self.assertIn("MODEL_CACHE_DIR: /app/worker_service/.model_cache", worker)
        self.assertIn("pdf-ack-state:/data/state", coordinator)
        self.assertIn("STATE_DB_PATH: /data/state/processed_papers.db", coordinator)
        self.assertIn("pdf-ack-rabbitmq-data:/var/lib/rabbitmq", rabbitmq)

        # Strapi reachability inside the Compose network, including media URLs.
        for key in ("STRAPI_URL", "STRAPI_INTERNAL_URL", "PUBLIC_STRAPI_URL"):
            self.assertIn(f"{key}: ${{STRAPI_INTERNAL_URL:-http://strapi:1337}}", coordinator)
        self.assertIn("STRAPI_API_TOKEN: ${PDF_ACK_STRAPI_TOKEN:-${STRAPI_API_TOKEN:-}}", coordinator)
        self.assertRegex(coordinator, r"(?s)strapi:\s*\n\s+condition: service_healthy")

        # Broker credentials must fail fast instead of silently starting with
        # empty/guest credentials.
        self.assertIn("RABBITMQ_DEFAULT_USER: ${RABBITMQ_USER:?", rabbitmq)
        self.assertIn("RABBITMQ_DEFAULT_PASS: ${RABBITMQ_PASSWORD:?", rabbitmq)
        self.assertIn("RABBITMQ_USER: ${RABBITMQ_USER:?", worker)
        self.assertIn("RABBITMQ_USER: ${RABBITMQ_USER:?", coordinator)

        # Volumes must be declared at the top level, otherwise Compose creates
        # them with a different project prefix on every checkout.
        volumes_section = self.compose_text.split("\nvolumes:\n", 1)[1]
        for volume in ("pdf-ack-rabbitmq-data", "pdf-ack-model-cache", "pdf-ack-state"):
            self.assertRegex(volumes_section, rf"(?m)^  {re.escape(volume)}:$")

    def test_deploy_workflow_builds_both_pipeline_images(self) -> None:
        self.assertIn("pdf_ack: ${{ steps.filter.outputs.pdf_ack }}", self.deploy_text)
        self.assertIn("pdf_ack:", self.deploy_text)
        self.assertIn("services/pdf-ack-pipeline/**", self.deploy_text)

        self.assertIn("pdf_ack_worker:", self.deploy_text)
        self.assertIn("pdf_ack_coordinator:", self.deploy_text)
        self.assertIn("context: ./services/pdf-ack-pipeline", self.deploy_text)
        self.assertIn(
            "dockerfile: ./services/pdf-ack-pipeline/worker_service/Dockerfile",
            self.deploy_text,
        )
        self.assertIn(
            "dockerfile: ./services/pdf-ack-pipeline/coordinator_service/Dockerfile",
            self.deploy_text,
        )
        self.assertIn("image: pdf-ack-worker", self.deploy_text)
        self.assertIn("image: pdf-ack-coordinator", self.deploy_text)
        self.assertIn("needs.changes.outputs.pdf_ack == 'true'", self.deploy_text)

    def test_pipeline_dockerfiles_use_the_mirrored_python_base(self) -> None:
        for dockerfile in (
            PIPELINE_ROOT / "worker_service" / "Dockerfile",
            PIPELINE_ROOT / "coordinator_service" / "Dockerfile",
        ):
            with self.subTest(dockerfile=dockerfile.name):
                text = dockerfile.read_text(encoding="utf-8")
                self.assertIn("ARG PYTHON_IMAGE=python:3.12-slim", text)
                self.assertIn("FROM ${PYTHON_IMAGE}", text)
                self.assertNotIn("FROM python:3.12-slim", text)

    def test_env_example_and_readme_document_prod_pipeline(self) -> None:
        for name in (
            "RABBITMQ_USER=",
            "RABBITMQ_PASSWORD=",
            "RABBITMQ_VHOST=",
            "WORKER_MEM_LIMIT=",
            "PDF_ACK_STRAPI_TOKEN=",
            "ACK_SYNC_CRON=",
            "ACK_RUN_ON_STARTUP=",
        ):
            with self.subTest(variable=name):
                self.assertIn(name, self.env_example)

        self.assertIn("Production Deployment (`compose.prod.yaml`)", self.readme)
        self.assertIn("pdf-ack-worker", self.readme)
        self.assertIn("pdf-ack-coordinator", self.readme)
        self.assertIn("docker compose -f compose.prod.yaml up -d", self.readme)


if __name__ == "__main__":
    unittest.main()
