"""Offline security regression checks; never publish or use real credentials."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

WORKFLOW = Path(__file__).resolve().parents[1] / '.github/workflows/release.yml'


class ReleaseWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.source = WORKFLOW.read_text()
        self.validation, self.release = self.source.split('  release-please:\n', 1)

    def test_pr_boundary(self):
        self.assertNotIn('secrets.', self.validation)
        self.assertNotIn(': write', self.validation)
        self.assertNotIn('publish.mjs', self.validation)
        self.assertNotIn('actions-gh-pages', self.validation)
        self.assertIn("    if: github.event_name == 'push' && github.ref == 'refs/heads/main'\n", self.release)
        self.assertIn('    needs: validation\n', self.release)
        self.assertNotIn('    env:\n', self.release.split('    steps:\n', 1)[0])
        for checkout in self.source.split('- uses: actions/checkout@')[1:]:
            self.assertIn('persist-credentials: false', checkout.split('\n\n', 1)[0])

    def test_oidc_is_publish_only(self):
        before, publisher = self.source.split('  npm-publish:\n', 1)
        self.assertNotIn('id-token: write', before)
        self.assertIn('id-token: write', publisher)
        self.assertIn('environment: npm', publisher)
        self.assertNotIn('secrets.', publisher)
        self.assertNotIn('NPM_TOKEN', self.source)
        self.assertNotIn('NODE_AUTH_TOKEN', self.source)

    def test_no_expression_interpolation_in_shell(self):
        for script in re.findall(r'        run: (.*(?:\n          .*|\n(?=\n))*)', self.source):
            self.assertNotIn('${{', script)

    def test_publish_gate_and_literal_output(self):
        publish = self.release.split('      - name: Publish released packages\n', 1)[1]
        self.assertIn("needs.release-please.outputs.releases_created == 'true'", self.release)
        self.assertIn('RELEASE_OUTPUTS: ${{ needs.release-please.outputs.release_outputs }}', publish)
        script = publish.split('        run: |\n', 1)[1]
        script = '\n'.join(line[10:] for line in script.splitlines())
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            # Stub node: test the exact shell block without running the publisher.
            node = root / 'node'
            node.write_text('#!/bin/sh\nprintf "%s\\n" "$@" > node-args\n')
            node.chmod(0o755)
            payload = {
                'releases_created': 'true',
                'packages/one--release_created': 'true',
                'packages/two--release_created': 'true',
                'body': '$(touch injected-dollar) `touch injected-backtick`\nEND\n"quoted" $HOME \\ backslash',
            }
            serialized = json.dumps(payload)
            env = {**os.environ, 'PATH': directory + os.pathsep + os.environ['PATH'],
                   'RELEASE_OUTPUTS': serialized, 'NODE_AUTH_TOKEN': 'synthetic-not-a-credential'}
            subprocess.run(['bash', '-e', '-c', script], cwd=root, env=env, check=True)
            self.assertEqual((root / 'outputs.json').read_text(), serialized + '\n')
            self.assertEqual(json.loads((root / 'outputs.json').read_text()), payload)
            self.assertFalse((root / 'injected-dollar').exists())
            self.assertFalse((root / 'injected-backtick').exists())
            self.assertEqual((root / 'node-args').read_text(), './scripts/publish.mjs\noutputs.json\n')


if __name__ == '__main__':
    unittest.main()
