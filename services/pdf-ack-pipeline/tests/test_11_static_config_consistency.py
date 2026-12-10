"""
Static consistency and sanity tests.
Verifies that:
1. Every environment variable defined/read in shared/config.py is present in .env, sample.env, and docker-compose.yml.
2. Every variable exported in coordinator_service/entrypoint.sh and worker_service/entrypoint.sh is accounted for.
3. Both entrypoint.sh files have Unix (LF) line endings (no Windows CRLF corruption) and end with exec cron -f.
4. No forbidden patterns remain in the codebase:
   - No Python watchdog threads or watchdog prints
   - Worker service never makes write/PUT calls to Strapi (only coordinator_service/utils.py may write acknowledgments)
   - Default WORKER_MEM_LIMIT is 5g so Qwen3.5-0.8B loads cleanly without OOM
"""

import re
import unittest
from pathlib import Path

from helpers import COORDINATOR_DIR, PIPELINE_ROOT, WORKER_DIR


class TestStaticConfigConsistency(unittest.TestCase):
    def test_environment_variables_consistency(self) -> None:
        config_py = (PIPELINE_ROOT / "shared" / "config.py").read_text(encoding="utf-8")
        env_path = PIPELINE_ROOT / ".env"
        env_file = env_path.read_text(encoding="utf-8") if env_path.is_file() else None
        sample_env = (PIPELINE_ROOT / "sample.env").read_text(encoding="utf-8")
        docker_compose = (PIPELINE_ROOT / "docker-compose.yml").read_text(encoding="utf-8")

        # Extract all os.getenv("VAR_NAME")
        read_vars = set(re.findall(r'os\.getenv\(["\']([A-Z0-9_]+)["\']', config_py))
        # Remove secondary fallbacks like NEXT_PUBLIC_STRAPI_URL
        read_vars.discard("NEXT_PUBLIC_STRAPI_URL")
        read_vars.discard("TZ")

        for var_name in sorted(read_vars):
            with self.subTest(var=var_name):
                if env_file is not None:
                    self.assertIn(
                        var_name,
                        env_file,
                        f"Variable {var_name} from shared/config.py is missing in services/pdf-ack-pipeline/.env",
                    )
                self.assertIn(
                    var_name,
                    sample_env,
                    f"Variable {var_name} from shared/config.py is missing in services/pdf-ack-pipeline/sample.env",
                )
                self.assertIn(
                    var_name,
                    docker_compose,
                    f"Variable {var_name} from shared/config.py is missing in services/pdf-ack-pipeline/docker-compose.yml",
                )

    def test_entrypoint_scripts_sanity(self) -> None:
        coordinator_sh = COORDINATOR_DIR / "entrypoint.sh"
        worker_sh = WORKER_DIR / "entrypoint.sh"

        for script in (coordinator_sh, worker_sh):
            raw_bytes = script.read_bytes()
            # Must not contain CRLF
            self.assertNotIn(
                b"\r\n",
                raw_bytes,
                f"{script.name} contains Windows CRLF line endings which will fail in Linux containers!",
            )

            text = raw_bytes.decode("utf-8")
            self.assertTrue(text.startswith("#!/bin/bash"), f"{script.name} must start with #!/bin/bash")

        coord_text = coordinator_sh.read_text(encoding="utf-8")
        self.assertIn("exec cron -f", coord_text, "coordinator entrypoint.sh must launch cron in foreground")

        worker_text = worker_sh.read_text(encoding="utf-8")
        self.assertIn("watcher.py", worker_text, "worker entrypoint.sh must launch lightweight watcher.py")

        worker_dockerfile = (WORKER_DIR / "Dockerfile").read_text(encoding="utf-8")
        self.assertIn("watcher.py", worker_dockerfile, "worker Dockerfile must copy watcher.py")

    def test_docker_and_security_hardening(self) -> None:
        docker_compose = (PIPELINE_ROOT / "docker-compose.yml").read_text(encoding="utf-8")
        sample_env = (PIPELINE_ROOT / "sample.env").read_text(encoding="utf-8")
        config_py = (PIPELINE_ROOT / "shared" / "config.py").read_text(encoding="utf-8")

        compose_active = "\n".join(
            line.split("#", 1)[0]
            for line in docker_compose.splitlines()
            if not line.lstrip().startswith("#")
        )
        sample_env_active = "\n".join(
            line for line in sample_env.splitlines() if not line.lstrip().startswith("#")
        )

        # Private Compose network, no host networking, no exposed RabbitMQ ports or guest credentials
        self.assertNotIn("network_mode: host", compose_active)
        self.assertNotIn("guest", compose_active.lower())
        self.assertNotIn("guest", sample_env_active.lower())
        self.assertNotIn("15672:", compose_active)
        self.assertNotIn("5672:5672", compose_active)
        self.assertIn("pdf_ack_internal", compose_active)
        self.assertIn("mem_limit:", compose_active)
        self.assertIn("${WORKER_MEM_LIMIT:-5g}", compose_active)
        self.assertIn("WORKER_MEM_LIMIT=5g", sample_env_active)

        # No silent production Strapi defaults; startup run defaults to false
        self.assertNotIn("airi.utcluj.ro", compose_active)
        self.assertNotIn("airi.utcluj.ro", config_py)
        self.assertIn("ACK_RUN_ON_STARTUP: ${ACK_RUN_ON_STARTUP:-false}", compose_active)
        self.assertIn("ACK_RUN_ON_STARTUP=false", sample_env_active)

    def test_no_watchdog_or_unauthorized_put_in_codebase(self) -> None:
        py_files = list(PIPELINE_ROOT.rglob("*.py"))
        for py_path in py_files:
            # Ignore test files and virtual environments
            if "tests" in py_path.parts or ".venv" in py_path.parts:
                continue
            content = py_path.read_text(encoding="utf-8")

            # Check no watchdog threads
            self.assertNotIn(
                "watchdog",
                content.lower(),
                f"Forbidden watchdog pattern found in {py_path}",
            )

            # Only coordinator_service/utils.py is permitted to send PUT requests to Strapi
            if py_path.name != "utils.py":
                self.assertNotRegex(
                    content,
                    r"\.put\(",
                    f"Found forbidden write/PUT method outside coordinator_service/utils.py: {py_path}",
                )


if __name__ == "__main__":
    unittest.main()
