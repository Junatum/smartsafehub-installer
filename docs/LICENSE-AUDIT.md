# Dependency and asset audit

This is a preliminary, reproducible metadata audit, not a legal clearance or a binary distribution notice. The inventory was originally compiled from the 0.1.27 lockfiles; no registry packages were downloaded for that preliminary audit. Version 1.0.0 changes only first-party version metadata in those lockfiles. The 1.1.4 native picker adds a Rust dependency; the historical inventory below does not cover the new dependency graph. Re-run the audit after resolving the lockfile and before publication.

| Scope | Result |
| --- | --- |
| npm lock entries (including dev/optional) | 150: MIT 119, Apache-2.0 OR MIT 13, BSD-2-Clause 7, ISC 6, Apache-2.0 2, BSD-3-Clause 2, CC-BY-4.0 1 |
| npm registry URL and integrity fields | Present on all 150 entries; actual archive integrity not revalidated |
| npm runtime dependencies | `@tauri-apps/api` (Apache-2.0 OR MIT), `preact` (MIT) |
| `caniuse-lite` 1.0.30001828 | CC-BY-4.0, development dependency; check attribution and whether its data is redistributed |
| Cargo lock | 468 entries: 2 workspace packages and 466 registry entries; no external Git/path entries |
| Cargo license metadata | Missing from lockfile; all 466 external entries remain unverified |
| Router illustrations | Reference-based AI-generated PNG replacements; former photographs removed from the current tree. Artwork rights review and historical photograph clearance remain pending. |
| Application icons | `src-tauri/icons/icon.png`, `src-tauri/icons/icon.ico`: verify author/redistribution rights; no new GPL grant inferred |

## Repeat locally (Python 3.11+)

Use a trusted checkout and a private audit directory outside the repository. This is an occasional release/publication check, not another CI job. Python's standard library reads the lockfiles; no pip dependencies are required.

```sh
umask 077
AUDIT_DIR=$(mktemp -d)
# Inventory from lockfiles alone; exit 2 means unresolved metadata/review flags.
python3 scripts/license-audit.py > "$AUDIT_DIR/lock-licenses.json"
# Fetch exact locked crates and get the workspace's resolved metadata, without building.
cargo fetch --locked
cargo metadata --locked --all-features --format-version 1 > "$AUDIT_DIR/cargo-metadata.json"
python3 scripts/license-audit.py --cargo-metadata "$AUDIT_DIR/cargo-metadata.json" > "$AUDIT_DIR/licenses.json"
# Run the local tool's regression tests.
python3 -B -m unittest discover -s tests -p license_audit_test.py
```

Do not treat exit 0 as approval: the script only recognizes a conservative shortlist of common license expressions. `review`, `missing`, `missing-metadata` and `review-source` must be investigated. If Cargo metadata does not cover every lock entry, inspect the exact downloaded crate's manifest and license files (including platform-specific dependencies); do not silently drop it. Check both the package's declared expression and actual source/license/NOTICE files; review any native bundled libraries, copyright, patent conditions, data licenses, exceptions and selected dual-license options. For npm, verify the exact locked packages (including optional packages not installed on the current OS); `npm ci --ignore-scripts` can prepare a trusted host's dependency tree without executing lifecycle scripts, but will not install every target-specific optional package.

The [ipTIME seller-material policy](https://www.iptime.co.kr/seller/16090) is conditional, not a blanket license for all images on the manufacturer website. Record exact original URLs, whether the assets were modified, the applicable terms and written permission if needed. See [third-party notices](../THIRD-PARTY-NOTICES.md). Do not publish historical photographs without confirmed rights for source, binary and downstream redistribution. Review the reference-based replacement illustrations for protected expression before publication.

Before binary distribution, collect the actual notices and required corresponding source for what ships on each platform, including native components. Record package/version, selected license, notice path, reviewer and review date. Do not ship the preliminary JSON report as a substitute for the actual license notices.

References: [Cargo metadata](https://doc.rust-lang.org/cargo/commands/cargo-metadata.html), [GNU license list](https://www.gnu.org/licenses/license-list.html), [GPL FAQ](https://www.gnu.org/licenses/gpl-faq.html).
