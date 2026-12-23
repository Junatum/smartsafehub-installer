# Public Installer release — 1.0.36

This procedure packages the existing installation and restoration implementation. The maintainer reports that AX3000SM and AX3000Q installation and OEM restoration have been tested. Publish only the OS/architecture and hardware revisions actually approved for this release. The Hub manifest advertises **ipTIME AX3000SM** on every approved platform and **AX3000Q** on the platforms passed with `--approve-q`, including OEM restoration. The public UI catalog permits AX3000SM and, on Windows and macOS, AX3000Q; AX3000SE is shown as preparation in progress and cannot be selected. The native catalog, transfer logic, developer paths, embedded Windows OpenSSH, network cleanup, safety gates and recovery verification flags remain unchanged. After AX3000SE hardware validation, review and update the public allowlist in `src/model.ts` and the Hub manifest generator (per approved platform) before publishing a new release.

## 1. Exact source and approval

- Complete the existing [legal release checklist](LEGAL-RELEASE.md), [dependency and asset audit](LICENSE-AUDIT.md) and [Windows SSH review](WINDOWS-SSH.md). In particular, the embedded upstream Preview OpenSSH package is unchanged; review the actual shipped binaries, security and distribution obligations before releasing Windows. Do not assume the preliminary notices are a finished audit.
- Publish the reviewed corresponding source (including locked dependencies, required notices, build scripts and required third-party corresponding source/access instructions) and retain it for each distributed version. Follow [public repository checklist](PUBLIC-REPOSITORY.md) if using a clean public repository. Check that the exact source commit and version tag are accessible without authentication, including after subsequent releases.
- Use the same exact source tree for every artifact. Record the source commit, OS/architecture, exact AX3000SM and AX3000Q hardware revision, firmware build, installation and OEM restoration results, network restoration and sign/notarization verification. Recheck the final packaged artifact on each intended platform. Do not interrupt a real flash to test error handling.
- Run Full CI for the exact release commit. Existing CI validates only and does not publish binaries. Do not introduce signing secrets or publishing permissions into PR CI.

```sh
node -v # 24.x
npm ci
npm test
npm run check
cargo test --locked -p installer-engine
```

## 2. Build and sign on trusted native machines

Windows x64 (PowerShell, native Windows recommended):

```powershell
npm ci
npm run build:windows
.\tests\uac-manifest.ps1 -Executable target/x86_64-pc-windows-msvc/release/smartsafehub-installer.exe
```

The existing EXE still embeds the pinned client-only OpenSSH and requests UAC at startup. Sign the final EXE with your organization's approved Authenticode certificate/provider, SHA-256 and trusted timestamp. Verify the final binary with `signtool verify /pa /v <exe>` and test on a clean Windows PC with WebView2. Use the existing cross-build command only for development unless the exact output passes the same Windows checks.

macOS (native Mac with Xcode and Developer ID Application identity; configure notarization credentials securely outside the repository):

```sh
npm ci
rustup target add aarch64-apple-darwin x86_64-apple-darwin
# Set APPLE_SIGNING_IDENTITY and the Tauri-supported notarization credentials
# in the trusted release environment before building.
npm run release:macos:arm64
# Only if Intel distribution is approved:
npm run release:macos:x64
```

The explicit DMG overlay enables packaging without changing the default no-bundle commands. Find the DMG under `target/<target-triple>/release/bundle/dmg/`. Verify the enclosed app's Developer ID signature with `codesign --verify --deep --strict --verbose=2 <app>` and `spctl --assess --type execute -vv <app>`. Verify notarization and stapling for the actual distribution artifact (`xcrun stapler validate <app-or-dmg>` as applicable); if the DMG itself is not notarized/stapled, submit it using `xcrun notarytool submit <dmg> --keychain-profile <profile> --wait` and staple using `xcrun stapler staple <dmg>`. Test Gatekeeper launch, installation and OEM restoration from the final package. See the [Tauri macOS signing guide](https://v2.tauri.app/distribute/sign/macos/). Never distribute ad-hoc signatures as Developer ID releases. The existing Linux build is unchanged; Linux publication is outside this initial manifest command.

## 3. Create the candidate manifest

Stage final signed/notarized files outside the checkout in a real directory named `1.0.36`. Use only approved platforms and these exact filenames:

| Platform | `--approve` | File |
| --- | --- | --- |
| Windows x64 | `windows-x64` | `smartsafehub-installer-windows-x64.exe` |
| macOS Apple Silicon | `macos-arm64` | `smartsafehub-installer-macos-arm64.dmg` |
| macOS Intel | `macos-x64` | `smartsafehub-installer-macos-x64.dmg` |

After all checks, run from the exact source checkout (example for Windows x64 and Apple Silicon; remove any unapproved platform):

```sh
npm run release:manifest -- \
  --release-dir /path/to/releases/1.0.36 \
  --source-commit <40-character-public-source-commit> \
  --approve windows-x64 --approve macos-arm64 \
  --approve-q windows-x64 --approve-q macos-arm64 \
  --confirm-release-gates \
  --release-notes 'ipTIME AX3000SM and AX3000Q installation and manufacturer firmware restoration'
```

Pass `--approve-q` only for platforms where AX3000Q installation and restoration were tested with the final binary. Publish a Stable AX3000Q firmware release on the Hub before publishing this manifest; without it, AX3000Q firmware preparation stops with a server error.

`--source-commit` must identify the corresponding source in the public GitHub repository, not a private commit if the public snapshot differs. The default public repository is `Junatum/smartsafehub-installer`; use `--source-repository OWNER/REPO` if the corresponding source is elsewhere. The confirmation is a human approval, not automated certificate or hardware verification. The command hashes final files and exclusively creates `manifest.json`, never `latest.json`. Do not overwrite files after manifest generation. If a candidate needs correction before publication, use a fresh staging directory. For a released binary change, bump the version and build again.

## 4. Storage / Hub publication

With the existing manifest-based Hub patches deployed, copy the approved files and `manifest.json` into a new directory on Storage VM at `/srv/smartsafehub/installer/releases/1.0.36/` (or the configured root). Do not overwrite an existing version. Ensure web and gateway readers have read-only access. Follow Hub `docs/installer-release.md` for NFS mounts, container mapping and Nginx internal alias if using `X-Accel-Redirect`.

Run on a trusted writable storage/pipeline environment with the deployed Hub source (from its root):

```sh
python3 scripts/publish_installer.py \
  --root /srv/smartsafehub/installer \
  --manifest /srv/smartsafehub/installer/releases/1.0.36/manifest.json
```

Hub verifies path, size and SHA-256 and atomically replaces `latest.json`. No database or migration is required. If this is the first publication, leave the public switch off until the storage mount and download route are ready, then set the Web VM environment and recreate/restart its web service using the existing deployment procedure:

```dotenv
INSTALLER_PUBLIC_ENABLED=True
INSTALLER_STORAGE_ROOT=/srv/smartsafehub/installer
# True only after configuring and validating the gateway internal alias/mount.
INSTALLER_USE_X_ACCEL_REDIRECT=False
```

Verify `/installer/`, `?device=iptime-ax3000sm`, `?device=iptime-ax3000q`, the advertised platform cards, version, source link and SHA-256 of a downloaded file. Confirm unsupported device queries do not offer an approved-model download, and old version URLs return 404 after a subsequent release. Verify existing manual firmware downloads are unaffected. Keep unadvertised models out of the first manifest. If publication must be withdrawn, publish a candidate containing `{"schema":1,"enabled":false}` through the same Hub publisher (or set `INSTALLER_PUBLIC_ENABLED=False` and restart). This does not recall already downloaded executables or interrupt existing installations. Retain corresponding source for earlier releases even if their binaries are no longer publicly offered.
