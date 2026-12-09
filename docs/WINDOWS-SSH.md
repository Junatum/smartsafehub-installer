# Embedded Windows SSH client (developer preview)

The Windows x64 installer uses one EXE. It does not depend on the Windows optional OpenSSH Client or install SSH services. Unix uses the fixed system tools in `/usr/bin`. Both OEM recovery entry paths use the same native workspace; SSH command restrictions, host pinning, one-shot askpass, recovery receipts and transfer gates remain unchanged.

## Build

Use Node.js 24, Rust and the existing Windows MSVC native or macOS cargo-xwin setup. The Cargo build script prepares the payload only for Windows x64 targets, including debug tests. It downloads the fixed release archive over HTTPS on the build host, validates the published SHA-256 before extraction and checks x64 PE32+ headers. It requires Windows System32 tar.exe (Windows 10 version 1803 or later) or macOS /usr/bin/tar. The verified archive is cached within Cargo OUT_DIR; no target program is executed at build time. For an offline build, place the exact verified archive in the corresponding Cargo OUT_DIR as OpenSSH-Win64.zip before building. A missing or invalid payload fails the build; there is no fallback to an unpinned download or system SSH on Windows.

```sh
npm ci
npm run build:windows:cross
```

For native Windows use `npm run build:windows`. Output: `target/x86_64-pc-windows-msvc/release/smartsafehub-installer.exe`.

## Pinned upstream package

- Release: [10.4.0.0p1-Preview](https://github.com/PowerShell/Win32-OpenSSH/releases/tag/10.4.0.0p1-Preview).
- Asset: [OpenSSH-Win64.zip](https://github.com/PowerShell/Win32-OpenSSH/releases/download/10.4.0.0p1-Preview/OpenSSH-Win64.zip).
- SHA-256: `b67ff8becd203502190ec42ac7787c24c2cd3325ed7700485fe7a1c83d2a7957`.
- Source: [PowerShell openssh-portable](https://github.com/PowerShell/openssh-portable/releases/tag/v10.4.0.0).
- Payload: ssh.exe, ssh-keygen.exe, release DLLs, LICENSE.txt and NOTICE.txt; no sshd, ssh-agent, installer scripts or services. DLL selection is conservative until the actual package import closure has been reviewed.

The upstream release explicitly says non-production ready. This pin is for development tests only. Before official distribution, review the actual binaries and notices, all dynamic/static dependencies (including LibreSSL, libfido2, libcbor and zlib as applicable), vulnerability status, redistribution and corresponding source obligations, and choose an approved production-suitable client. Keep the original upstream license texts available to the user; the first page has a read-only notice viewer. Updating the pin requires a reviewed source change and full Windows regression tests.

## Runtime security

The elevated Windows process creates a randomly named directory below the native Program Files known folder with an explicit protected DACL for Administrators and SYSTEM. No user-supplied executable path, PATH lookup, runtime downloads, or reuse of extracted payloads. Each file is created exclusively, read back against embedded bytes, and held with read-only sharing for the operation. The child has an absolute executable path, a private working directory, and restricted PATH. The directory contains ephemeral recovery keys as well as the client. Cleanup runs on normal and error returns; forced termination may leave an administrator-only directory, never reused by later runs. Remove abandoned directories manually as administrator only after confirming the installer has exited; never remove a live workspace. No changes to Windows OpenSSH installation, registry services, firewall or network policy are introduced by the embedding layer.

## Validation before release

Run native Windows Rust tests on an elevated developer/CI account; they include an embedded client version and Ed25519 key-generation smoke test without contacting a router. Build the x64 EXE on macOS and verify it is PE32+. On an isolated Windows test PC with the optional OpenSSH Client absent, verify the notice viewer, adapter detection, factory installation, automatic password/askpass and key recovery, manual failsafe probe, OEM restore, post-reboot persistence, network restoration, and cleanup. Check paths containing spaces and non-ASCII user profiles. Do not disable the firewall or install an SSH server. Test failure before arming if the embedded workspace cannot be prepared. The existing system WebView2 and UAC requirements still apply.
