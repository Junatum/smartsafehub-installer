import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('license_audit', Path(__file__).resolve().parents[1] / 'scripts/license-audit.py')
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class LicenseAuditTest(unittest.TestCase):
    def test_conservative_classification(self):
        for expression in ('MIT', 'Apache-2.0 OR MIT', 'GPL-2.0-only OR MIT'):
            self.assertEqual(audit.classify(expression), 'common-license-candidate')
        for expression in ('MIT AND GPL-2.0-only', 'MIT WITH custom-exception', 'CC-BY-4.0', 'LicenseRef-custom', 'GPL-2.0-only'):
            self.assertEqual(audit.classify(expression), 'review')
        self.assertEqual(audit.classify(None), 'missing')

    def test_lock_inventory_requires_exact_source_version_and_all_entries(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'package-lock.json').write_text(json.dumps({'packages': {'': {}, 'node_modules/a': {'version': '1', 'license': 'MIT', 'resolved': 'https://registry.npmjs.org/a/-/a-1.tgz', 'integrity': 'sha512-test'}, 'node_modules/b': {'version': '1', 'license': 'MIT'}}}))
            source = 'registry+https://github.com/rust-lang/crates.io-index'
            (root / 'Cargo.lock').write_text(f'[[package]]\nname="a"\nversion="1"\nsource="{source}"\nchecksum="test"\n[[package]]\nname="a"\nversion="2"\nsource="{source}"\nchecksum="test"\n')
            metadata = {'packages': [{'name': 'a', 'version': '1', 'source': source, 'license': 'MIT'}, {'name': 'a', 'version': '2', 'source': 'git+other', 'license': 'MIT'}]}
            self.assertEqual(audit.inventory(root, metadata)['summary'], {'common-license-candidate': 2, 'missing-metadata': 1, 'review-source': 1})
            self.assertEqual(audit.inventory(root)['summary']['missing-metadata'], 2)


if __name__ == '__main__':
    unittest.main()
