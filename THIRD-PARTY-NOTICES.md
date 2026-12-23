# Third-party notices (preliminary)

The GPL-3.0-or-later declaration applies to first-party Installer source and documentation. External dependencies and assets retain their respective copyright and license terms. This file is a scope notice, **not a completed dependency or asset license audit**.

- JavaScript dependencies: see `package.json`, `package-lock.json`, and the license notices shipped with each package.
- Rust dependencies: see the workspace Cargo manifests and `Cargo.lock`; check the license and notices of each resolved crate, including transitive and platform-specific dependencies.
- The AX3000Q photo in `src/assets/iptime-ax3000q.webp` was supplied for this project on 2026-12-22. Confirm redistribution terms before publication.
- Router illustrations: `src/assets/iptime-ax3000sm.webp`, `src/assets/iptime-ax3000se.webp`, `src/assets/iptime-a3004t.webp`, `src/assets/xiaomi-ax3000t.webp` and `src/assets/gl-mt300n-v2.webp` are local, unbranded, photo-based WebP illustrations for model identification. See the provenance and review notes below.
- Project logos/icons and other artwork: verify ownership and any third-party notices before publication. Trademark use is separate from copyright; see [TRADEMARKS.md](TRADEMARKS.md).
- Hub API responses, downloaded firmware, and upstream firmware packages are not relicensed by this repository. Their own terms apply.

## Router illustrations

- The current illustrations were supplied by the maintainer on 2026-12-12 and confirmed by the maintainer to be illustrations based on self-taken photographs of the actual hardware. On 2026-12-14 the maintainer supplied all five model illustrations and confirmed that they were created from personally taken photographs. All five files are transparent WebP images (1254 x 1254 pixels). The previous PNG illustrations are no longer used or included in the current source tree.
- The maintainer confirmed on 2026-12-12 that they personally photographed the hardware and used those photographs to create the illustrations, rather than using manufacturer-supplied photographs. Retain the original photographs and creation records outside the distributable tree. Record the applicable artwork redistribution terms and any later transfer of rights before public distribution. This provenance is based on the maintainer’s statement; it is not an independent legal clearance.
- Manufacturer attribution: ipTIME / EFM Networks Co., Ltd.; https://www.iptime.co.kr/. The [ipTIME seller-material copyright and usage policy](https://www.iptime.co.kr/seller/16090) is not assumed to cover these assets.
- AI generation and restyling do not establish independent copyright clearance. No third-party rights are granted or relicensed by this notice.
- SmartSafeHub Installer is independent and is not presented as affiliated with or endorsed by any router manufacturer, including EFM Networks, Xiaomi and GL.iNet.

Before public launch and binary distribution, complete the license compatibility audit, preserve required copyright/NOTICE files and provide the required corresponding source and other notices. Do not infer license compatibility merely from a dependency name or a lockfile.

See [the preliminary lockfile audit and local audit procedure](docs/LICENSE-AUDIT.md) for the 150 npm and 470 external Rust entries.

## Windows embedded OpenSSH

The Windows x64 developer binary includes the client executables and release DLLs from [Win32-OpenSSH 10.4.0.0p1-Preview](https://github.com/PowerShell/Win32-OpenSSH/releases/tag/10.4.0.0p1-Preview). The original LICENSE.txt and NOTICE.txt are embedded unchanged and available through the legal information dialog on the first installer page. OpenSSH uses multiple permissive licenses, and the package also includes upstream third-party components. This is not a completed binary license audit. Review the actual package, all DLLs, static dependencies, notices, corresponding source obligations and the upstream non-production designation before official distribution. See [embedded SSH build and validation](docs/WINDOWS-SSH.md).
