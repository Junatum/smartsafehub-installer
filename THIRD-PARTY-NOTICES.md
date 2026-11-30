# Third-party notices (preliminary)

The GPL-3.0-or-later declaration applies to first-party Installer source and documentation. External dependencies and assets retain their respective copyright and license terms. This file is a scope notice, **not a completed dependency or asset license audit**.

- JavaScript dependencies: see `package.json`, `package-lock.json`, and the license notices shipped with each package.
- Rust dependencies: see the workspace Cargo manifests and `Cargo.lock`; check the license and notices of each resolved crate, including transitive and platform-specific dependencies.
- Product images: `src/assets/iptime-ax3000sm.png` and `src/assets/iptime-ax3000se.png` are retained unchanged for router model identification. They are excluded from the project’s GPL-3.0-or-later license grant; any rights remain with their respective copyright holders.
- Project logos/icons and other artwork: verify ownership and any third-party notices before publication. Trademark use is separate from copyright; see [TRADEMARKS.md](TRADEMARKS.md).
- Hub API responses, downloaded firmware, and upstream firmware packages are not relicensed by this repository. Their own terms apply.

## ipTIME product photographs

- Manufacturer attribution: ipTIME / EFM Networks Co., Ltd. (주)이에프엠네트웍스).
- Manufacturer website: https://www.iptime.co.kr/
- Reference policy: [ipTIME seller-material copyright and usage policy](https://www.iptime.co.kr/seller/16090) (2015-04-10, checked 2026-11-30). It permits use of the seller materials subject to restrictions, including unauthorized modifications and use that harms the product or company image.
- Exact original image URLs, whether these local PNG files came from those seller materials, and any prior modifications are not established by the source archive. Manufacturer attribution and the policy link are not evidence of individual permission.
- Status: **redistribution permission pending**. Before making source/history public or distributing binaries, verify each image’s provenance and obtain or document permission covering repository copies, binary bundling and downstream redistribution. If permission cannot be established, replace the images with appropriately licensed assets or original photographs and address historical copies. Do not claim that the images are GPL-licensed.
- SmartSafeHub Installer is independent and is not presented as affiliated with or endorsed by EFM Networks.

Before public launch and binary distribution, complete the license compatibility audit, preserve required copyright/NOTICE files and provide the required corresponding source and other notices. Do not infer license compatibility merely from a dependency name or a lockfile.

See [the preliminary lockfile audit and local audit procedure](docs/LICENSE-AUDIT.md) for the 150 npm and 466 external Rust entries.
