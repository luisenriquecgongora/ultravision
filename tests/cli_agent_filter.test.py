"""CLI --agent filtering (Emiliano/Local, Claude, unassigned). python tests/cli_agent_filter.test.py"""
import argparse
import importlib.util
import io
import json
import os
import pathlib
import tempfile
import unittest
from contextlib import redirect_stdout

_spec = importlib.util.spec_from_file_location("jefecito_cli", pathlib.Path(__file__).resolve().parent.parent / "cli" / "jefecito.py")
cli = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cli)


class AgentFilterCliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.saved = {k: os.environ.pop(k, None) for k in ("ULTRAVISION_DB", "JEFECITO_DB", "JEFECITO_API_URL", "JEFECITO_API_TOKEN")}
        os.environ["ULTRAVISION_DB"] = os.path.join(self.tmp.name, "uv.db")
        self.conn = cli.connect()
        cols = [r[1] for r in self.conn.execute("PRAGMA table_info(tasks)").fetchall()]
        if "preferred_harness" not in cols:
            self.conn.execute("ALTER TABLE tasks ADD COLUMN preferred_harness TEXT NOT NULL DEFAULT ''")
        if "preferred_model" not in cols:
            self.conn.execute("ALTER TABLE tasks ADD COLUMN preferred_model TEXT NOT NULL DEFAULT ''")
        pid = cli.ensure_default_project(self.conn)
        ts = cli.now()
        rows = [
            ("JEF-1", pid, "Local refactor", "ready", "emiliano"),
            ("JEF-2", pid, "Ollama doc pass", "ready", "local"),
            ("JEF-3", pid, "Complex arch", "ready", "claude"),
            ("JEF-4", pid, "Unassigned item", "ready", ""),
        ]
        for tid, p, title, status, harness in rows:
            self.conn.execute(
                "INSERT INTO tasks(id,project_id,title,status,created_at,updated_at,preferred_harness) VALUES(?,?,?,?,?,?,?)",
                (tid, p, title, status, ts, ts, harness),
            )
        self.conn.commit()

    def tearDown(self):
        self.conn.close()
        for k, v in self.saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        self.tmp.cleanup()

    def run_list(self, agent):
        out = io.StringIO()
        with redirect_stdout(out):
            cli.cmd_list(argparse.Namespace(status=None, project="all", repo=None, q=None, parent=None, agent=agent, format="json"))
        return [r["id"] for r in json.loads(out.getvalue())]

    def test_filters_by_agent_and_aliases(self):
        self.assertEqual(set(self.run_list("emiliano")), {"JEF-1", "JEF-2"})
        self.assertEqual(set(self.run_list("local")), {"JEF-1", "JEF-2"})
        self.assertEqual(self.run_list("claude"), ["JEF-3"])
        self.assertEqual(self.run_list("unassigned"), ["JEF-4"])
        self.assertEqual(len(self.run_list(None)), 4)


if __name__ == "__main__":
    unittest.main()
