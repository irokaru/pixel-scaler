#!/usr/bin/env python3
"""Regression tests for local patches to the vendored OKF validator."""

import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
import validate  # noqa: E402


class SpdxExpressionTests(unittest.TestCase):
    def test_valid_expressions(self):
        for value in (
            "MIT",
            "Apache-2.0 OR MIT",
            "(MIT OR Apache-2.0)",
            "(MIT AND (Apache-2.0 OR BSD-3-Clause))",
            "GPL-2.0+ WITH Classpath-exception-2.0",
            "(DocumentRef-foo:LicenseRef-bar OR MIT)",
            "((MIT))",
        ):
            with self.subTest(value=value):
                self.assertTrue(validate.is_spdx_expression(value))

    def test_invalid_expressions(self):
        for value in (
            "",
            "(MIT",
            "MIT)",
            "MIT AND",
            "AND MIT",
            "(MIT OR)",
            "MIT WITH",
            "MIT WITH (Classpath-exception-2.0)",
            "MIT OR Apache-2.0)",
            "MIT;Apache-2.0",
            "-",
            ".",
        ):
            with self.subTest(value=value):
                self.assertFalse(validate.is_spdx_expression(value))


class LoaderTests(unittest.TestCase):
    def test_yaml12_scalars_and_keys(self):
        meta = yaml.load(
            "on: 1\nyes: 2\ntrue: 3\n"
            "flag: on\nenabled: true\n"
            "octal: 0o10\nhex: 0x10\ndecimal: 0123\n"
            "binary: !!int 0b101\n"
            "at: 2026-09-07T00:00:00Z\n",
            Loader=validate._Loader,
        )
        self.assertEqual(meta["on"], 1)
        self.assertEqual(meta["yes"], 2)
        self.assertEqual(meta[True], 3)
        self.assertEqual(meta["flag"], "on")
        self.assertIs(meta["enabled"], True)
        self.assertEqual(meta["octal"], 8)
        self.assertEqual(meta["hex"], 16)
        self.assertEqual(meta["decimal"], 123)
        self.assertEqual(meta["binary"], 5)
        self.assertEqual(meta["at"], "2026-09-07T00:00:00Z")

    def test_duplicate_keys_still_rejected(self):
        with self.assertRaises(validate.DuplicateKeyError):
            yaml.load("a: 1\na: 2\n", Loader=validate._Loader)


class FenceTests(unittest.TestCase):
    def test_four_backtick_fence_wraps_triple_backticks(self):
        body = "before\n````markdown\n```md\n[x](missing.md)\n```\n````\nafter [y](missing.md)\n"
        lines = [line for _, line in validate.prose_lines(body)]
        self.assertEqual(lines, ["before", "after [y](missing.md)"])

    def test_computation_fence_tracks_delimiter_length(self):
        body = "# Computation\n\n````markdown\n```sql\nSELECT 1\n```\n````\n\n# Next\n"
        self.assertEqual(validate.computation_fences(body), 1)


class FrontmatterTests(unittest.TestCase):
    def test_malformed_yaml_returns_invalid_state(self):
        for frontmatter in (
            "type: Concept\nx-count: !!int abc\n",
            "type: Concept\n? [a, b]\n: value\n",
            "type: Concept\nx-bool: !!bool maybe\n",
            "type: Concept\nx-timestamp: !!timestamp nonsense\n",
            'type: Concept\nx-float: !!float ""\n',
        ):
            with self.subTest(frontmatter=frontmatter):
                state, _, _, _ = validate.split_frontmatter(f"---\n{frontmatter}---\n\n# Bad\n")
                self.assertTrue(state.startswith("invalid YAML"))


class PathFieldTests(unittest.TestCase):
    def test_non_string_path_fields_warn(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "index.md").write_text('---\nokf_version: "0.3"\n---\n\n# Test\n', encoding="utf-8")
            (root / "bad.md").write_text(
                "---\ntype: Concept\nstatus: deprecated\nsuperseded_by: [missing.md]\n"
                "sources:\n  - id: s\n    resource: [missing.md]\n---\n\n# Bad\n",
                encoding="utf-8",
            )
            (root / "computation.md").write_text(
                "---\ntype: Attested Computation\nruntime: python\ncomputation: 123\n---\n\n# Computation\n",
                encoding="utf-8",
            )
            checker = validate.Checker(root, datetime.now(timezone.utc))
            checker.run()
            messages = [f.message for f in checker.findings if f.code == "W116"]
            self.assertEqual(len(messages), 3)
            self.assertTrue(any("superseded_by" in message for message in messages))
            self.assertTrue(any("sources[0].resource" in message for message in messages))
            self.assertTrue(any("computation" in message for message in messages))

    def test_non_string_license_warns(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "index.md").write_text(
                '---\nokf_version: "0.3"\nlicense: [LICENSE.md]\n---\n\n# Test\n',
                encoding="utf-8",
            )
            checker = validate.Checker(root, datetime.now(timezone.utc))
            checker.run()
            self.assertTrue(
                any(f.code == "W117" and "license" in f.message for f in checker.findings)
            )


if __name__ == "__main__":
    unittest.main()
