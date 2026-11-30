#!/usr/bin/env python3
"""Local, read-only metadata inventory; never grants redistribution approval."""
import argparse
import collections
import json
from pathlib import Path
import re
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]
# Conservative shortlist; everything else requires human review (not rejection).
COMMON = {'MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC',
          'Zlib', 'CC0-1.0', '0BSD', 'Unicode-3.0', 'Unicode-DFS-2016',
          'GPL-3.0-only', 'GPL-3.0-or-later'}


def classify(license_expression):
    if not isinstance(license_expression, str) or not license_expression.strip():
        return 'missing'
    # Only simple OR choices are automated. AND, WITH, custom expressions and
    # CC-BY/data licenses need a component-specific review.
    options = re.split(r'\s+OR\s+', license_expression.strip())
    if all(re.fullmatch(r'[A-Za-z0-9.+-]+', item) for item in options):
        if any(item in COMMON for item in options):
            return 'common-license-candidate'
    return 'review'


def inventory(root, metadata=None):
    npm = json.loads((root / 'package-lock.json').read_text())['packages']
    lock = tomllib.loads((root / 'Cargo.lock').read_text())['package']
    rows = []
    for path, item in sorted(npm.items()):
        if not path:
            continue
        license_expression = item.get('license')
        registry_ok = (str(item.get('resolved', '')).startswith('https://registry.npmjs.org/')
                       and bool(item.get('integrity')) and bool(item.get('version')))
        rows.append({'ecosystem': 'npm', 'name': path, 'version': item.get('version'),
                     'license': license_expression, 'dev': bool(item.get('dev')),
                     'status': classify(license_expression) if registry_ok else 'review-source'})
    lookup = {}
    if metadata is not None:
        for item in metadata['packages']:
            key = (item['name'], item['version'], item.get('source'))
            if key in lookup:
                raise ValueError(f'duplicate cargo metadata: {key[:2]}')
            lookup[key] = item
    for item in sorted(lock, key=lambda p: (p['name'], p['version'], p.get('source', ''))):
        source = item.get('source')
        if not source and item['name'] in {'installer-engine', 'smartsafehub-installer'}:
            continue
        key = (item['name'], item['version'], source)
        match = lookup.get(key, {})
        license_expression = match.get('license')
        status = classify(license_expression)
        if source != 'registry+https://github.com/rust-lang/crates.io-index' or not item.get('checksum'):
            status = 'review-source'
        elif not match:
            status = 'missing-metadata'
        rows.append({'ecosystem': 'cargo', 'name': item['name'], 'version': item['version'],
                     'license': license_expression, 'license_file': match.get('license_file'),
                     'status': status})
    counts = collections.Counter(row['status'] for row in rows)
    return {'scope': 'metadata only; license texts, assets and distribution obligations require manual review',
            'summary': dict(sorted(counts.items())), 'packages': rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cargo-metadata', type=Path, help='cargo metadata --locked --all-features --format-version 1 JSON')
    args = parser.parse_args()
    metadata = json.loads(args.cargo_metadata.read_text()) if args.cargo_metadata else None
    report = inventory(ROOT, metadata)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    # Zero only means no metadata review flags; never a release approval.
    return 2 if any(row['status'] != 'common-license-candidate' for row in report['packages']) else 0


if __name__ == '__main__':
    sys.exit(main())
