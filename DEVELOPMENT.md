# Development

## Toolchain and local checks

Use Node.js 24.x, npm and Rust stable. With nvm, run `nvm install` and `nvm use` to select `.nvmrc`, then check `node -v`. CI reads `.nvmrc`; `engine-strict=true` and `engines.node` reject other Node.js major versions. Node.js 24 supports the TypeScript type stripping used by `npm test` without experimental flags.

```sh
npm ci
npm test
npm run check
cargo test --locked -p installer-engine
python3 -B -m unittest discover -s tests -p license_audit_test.py
```

For native build prerequisites and platform-specific checks, see [Platforms](docs/PLATFORMS.md) and [README](README.md). Do not commit `dist`, `target` or `node_modules`.

The native picker uses the Rust-only `tauri-plugin-dialog` dependency. Keep the committed `Cargo.lock` synchronized with the workspace manifests. Run `cargo metadata --locked --format-version 1` to verify it; update the lockfile and repeat the license audit when dependencies change. Do not disable `--locked` in CI.

## CI policy

- Quick CI runs on pushes to `develop`, `main`, `production`, and all pull requests. Other branches are checked through a PR or manual run. PRs between integration branches may separately validate the merge result.
- Full CI runs on every tag push or when `full` is selected (default) in Actions → Installer CI → Run workflow. Clearing `full` explicitly runs Quick CI only. Run Full CI on the exact release commit before distribution.
- Quick CI runs Node tests, frontend type checking/build and shared Rust engine tests on Ubuntu. Windows PowerShell network mocks run on every invocation.
- Full CI runs Windows x64, macOS ARM64/Intel and Ubuntu x64 Release builds and native Rust tests after the common checks pass. Each native platform builds the frontend once through the Tauri build hook, then reuses `dist` for native tests. Windows Release UAC manifest validation remains required.
- Non-PR runs use npm download caching. Rust dependency caches may be restored in PRs but are saved only outside PRs. Use `npm ci` and `cargo test --locked`. Only obsolete runs for the same PR are canceled, because the PR check covers cumulative changes. Direct pushes compare each event's previous SHA and use independent concurrency groups to prevent skipped validation; manual and tag runs are not canceled. CI does not upload distribution artifacts.
- Automatic native selection: Windows PowerShell changes select Windows; Unix networking selects macOS ARM64/Linux; shared Rust/Tauri and dependency changes select Windows/macOS ARM64/Linux. Windows UAC or shared native build settings also trigger Windows Release/UAC validation. CI policy changes or unavailable change ranges trigger all four Release builds including Intel. Known frontend, documentation and Node test changes use Quick CI (except CI policy tests). Compare push-before or PR base against the checkout; inspect both paths for renames.
- Path selection is not a substitute for Full CI or physical hardware testing before official distribution.

### Test design

Avoid exact CSS values, class names and JSX ordering assertions in ordinary Node tests. Keep optional layout QA and meaningful installation consent, mode transition and firmware checks. The Rust engine tests exercise the actual Hub fixture and HTTP request contracts.

- CI tests run the actual planner CLI in temporary Git repositories and inspect `GITHUB_OUTPUT`, including cumulative PR changes, incremental pushes, invalid SHAs/events and manual/tag full validation.
- Installation safety tests execute the shared guards and automatic preparation functions used by UI buttons and handlers: duplicate preparation, simulation, LED and final consent, firmware validity, temporary IP changes and mode switching.
- Native tests exercise recovery MAC/session validation, failure notification and restoration order, preservation of the original error when restoration fails, install ID mismatch retention and diagnostic field limits. Keep source-level integration contracts for IPC wiring, operation locks, fixed URLs and safety warnings where behavioral coverage is not available.
- Standard Node and Rust tests require no additional runner, browser installation, external service or real NIC changes. The Python license audit is a separate local check.

## Public repository and CI security

- GPL-3.0-or-later source publication is independent of official binary distribution and `recovery_verified` status. Keep the Developer Preview warning until hardware/release validation is complete.
- Use `contents: read`, GitHub-hosted runners and ordinary `pull_request` events. Set checkout `persist-credentials: false` for every job. Pin external actions to verified full commit SHAs. Install Rust stable with runner `rustup`. Action pinning alone does not make the Rust/Node toolchain reproducible.
- Disable npm caching in PRs; restore Rust caches without saving in PRs. Never store credentials or signing keys in caches. Pass build script names through environment variables and validate an allowlist. Never execute untrusted PR code or pass secrets through `pull_request_target` or `workflow_run`.
- Review official action releases and commits before updating SHA pins and version comments together. Do not add periodic jobs or additional runners without need.
- Follow the [public repository checklist](docs/PUBLIC-REPOSITORY.md). Repository settings must be configured separately from source changes.

## Architecture

- `src/`: Preact UI, pure state transitions in `model.ts`, browser simulation.
- `engine/`: platform-neutral Rust crate, ipTIME catalog, TFTP WRQ, HTTPS downloads and SHA-256 verification.
- `src-tauri/`: local IPC and platform adapters. Windows uses fixed PowerShell/netsh commands for inspection and limited DHCP/static IPv4 transactions. macOS/Linux use `unix_network` for secondary addresses, system authorization and scoped ARP.
- `tests/`: Node tests and optional local QA; Rust unit tests are embedded in the engine and native modules.

## Current implementation and invariants

The following describes the current design. Public release notes are maintained in [CHANGELOG](CHANGELOG.md).

### Networking and firmware

The OEM restore path is a deliberate exception to Hub image verification: a local file selected by the operator after explicit risk consent, selected through the Rust Tauri Dialog plugin and read by a bounded native file reader (no renderer-supplied path, bytes or remote URL), cached as a separate `LocalStock` type and consumed only by `transfer_stock`. The Rust dialog derives its filters from the engine allowlist, validates the actual basename before opening a regular file and bounds the read to the TFTP maximum. The renderer receives metadata only; no dialog or filesystem plugin permissions are granted to it. Cancellation and failure clear both caches. Keep the UI and Rust allowlists synchronized. No MIME fallback or format claim. Transport limits, model binding to the selected recovery profile, expiry, network lock, MAC revalidation, LED consent and final consent remain mandatory. The digest is not an OEM authenticity or compatibility check. Do not infer OEM identity from a file name, ACK, or SmartSafeHub web response. Restore PC networking and require explicit manual OEM boot confirmation; do not invoke the Hub identity probe. OEM restoration now requires a native preparation receipt bound to the selected file and adapter and the read-only bootloader MAC. AX3000Q and AX3000SE share one inspection script and differ only by the fixed model name, bootloader product code and accepted ROM. See [OEM recovery pilot](docs/OEM-RESTORE.md).

Windows uses adapter GUID/MAC and the current index, journals original settings before changes, and restores on normal exit or next launch after interruption. Ordinary static IPv4 uses an ActiveStore alias with `SkipAsSource=true`; explicitly bind recovery traffic to that address. Keep legacy schema 1 DHCP journal compatibility. Windows Release embeds UAC for the entire GUI, so never expose arbitrary shell IPC or remote WebView content. macOS/Linux use secondary IPv4 and authorize only necessary system operations. Do not overwrite other adapters or accept arbitrary recovery profiles. See [Network](docs/NETWORK.md) and [Platforms](docs/PLATFORMS.md).

The separate [local Factory developer workflow](docs/LOCAL-FACTORY.md) accepts only AX3000SM Factory filenames and trusted operator-supplied metadata. It uses a distinct engine type and explicit native transfer source; it cannot substitute for Hub or OEM images.

Download Stable Factory firmware from Hub before disconnecting the internet. Validate the fixed HTTPS endpoint, image kind, model, hash, size and expiry; cache only in memory. Hub 1.4.213 introduced `purpose: install`. HTTPS and SHA-256 do not defend against simultaneous compromise of server and hash metadata; independent release signatures remain separate work. See [Hub API](docs/HUB-API.md).

Both AX3000SM and AX3000SE support real transfer in default builds; no lab-only feature remains. The SM uses the SE profile as an unverified candidate. Confirm OEM procedure, device identity, selected adapter, journal, MAC and firmware immediately before consuming the verified image. The TFTP implementation uses 512-byte blocks, up to eight sends per outstanding WRQ/DATA block (2-second attempt, 600-second overall deadline), ACK retry, server TID pinning, final empty block, error handling and a maximum size. OACK, RRQ server and vendor-specific handshakes are not implemented. Final ACK is not flash completion. After ACK, wait 120 seconds, restore networking, check the public web UI on the selected interface and original MAC, and confirm model and release. Schema 2 compares the ROM `build_id` to the verified Factory manifest; display the Hub product version separately. See [Recovery](docs/RECOVERY.md) and [Installation status API](docs/INSTALL-STATUS-API.md).

### Wizard and diagnostics

- Start detection automatically after temporary IP setup (or entering the simulation guide). Detect DOWN/UP using read-only adapter inspection, use a monotonic three-second safety buffer followed by a full 10-second countdown for automatic and manual start, play the completion sound, and provide manual timing and explicit LED acknowledgment. Automatically discover recovery only after LED confirmation; never automatically transfer.
- Automatically prepare firmware once per model-specific consent visit; retry explicitly after failure. Require validated firmware for progression and recheck before changing IP. Auto-select a wired adapter only if exactly one is connected. Preserve direct LAN confirmation and final transfer consent. Simulation uses virtual links and a separate timer, not real download, IP change or transfer.
- Show overall progress separately from transfer bytes; settle and restore after success or ambiguous transfer failure. Keep website-only rechecks read-only. A failed pre-transfer discovery keeps the active network journal for explicit retry or cancellation; do not automatically restore solely because discovery failed. On macOS, refresh resolved ARP once per discovery and poll without repeated privilege prompts; the final transfer still requires fresh peer revalidation. The final screen explains WAN reconnection.
- Default window: 1160×720; minimum: 650×600. Keep header, steps and footer visible; scroll long notices and step content in a shared region, reset scroll on step changes. At the default size prioritize visible safety actions. Wide layouts use two-column preparation/results and adapter grids. Keep safety controls accessible in smaller windows. Current mode and target mode-switch action are distinct; simulation is visually blue. The common mode notice is above the footer outside the scroll area. Header-to-steps and steps-to-content spacing is 16px (12px at heights up to 650px).
- Diagnostics are exported only on explicit request to the OS-configured Downloads folder (or via the browser’s download mechanism in the preview), with allowlisted events, relative times and an optional bounded TFTP summary (image and acknowledged bytes, last ACK and failed block, retry/timeout/ignored-packet counters, elapsed time and allowlisted error categories); never include raw errors, tokens, addresses, filenames or credentials. The final summary is emitted before the safety wait and included in the native transfer failure payload as a fallback. Return only the generated filename from the native command; do not fall back to app data or accept a destination from IPC.

Optional layout QA: install Playwright/Chromium in a separate Python environment and run `python tests/layout-qa.py` (or `CHROMIUM_PATH=/usr/bin/chromium` with system Chromium). This checks representative HTML against actual CSS, not full Preact/Tauri end-to-end behavior.

## Remaining validation and release work

A macOS AX3000SM installation and timer success were reported during pre-public development; do not treat this as completion of the full hardware matrix. Verify both recovery profiles, repeated installs, failure recovery, Windows/macOS/Linux and hardware revisions using [Hardware tests](docs/HARDWARE-TEST.md). A3004T and other models, independent firmware signatures, official code signing and website/distribution changes remain separate work. Complete the [release readiness checklist](docs/RELEASE-READINESS.md) before official binary distribution.

Windows x64 builds (including macOS cross-compilation) prepare the pinned OpenSSH payload in Cargo OUT_DIR using Node.js 24 and the host tar. See [embedded SSH build and validation](docs/WINDOWS-SSH.md). No generated payload is checked into source.

See [Windows acceptance](docs/WINDOWS-ACCEPTANCE.md) for temporary firewall checks and the physical release gate.
