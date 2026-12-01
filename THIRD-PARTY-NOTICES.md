# Third-party notices (preliminary)

The GPL-3.0-or-later declaration applies to first-party Installer source and documentation. External dependencies and assets retain their respective copyright and license terms. This file is a scope notice, **not a completed dependency or asset license audit**.

- JavaScript dependencies: see `package.json`, `package-lock.json`, and the license notices shipped with each package.
- Rust dependencies: see the workspace Cargo manifests and `Cargo.lock`; check the license and notices of each resolved crate, including transitive and platform-specific dependencies.
- Router illustrations: `src/assets/iptime-ax3000sm-illustration.png` and `src/assets/iptime-ax3000se-illustration.png` are local, unbranded, vector-style PNG artwork for model identification. See the provenance and review notes below.
- Project logos/icons and other artwork: verify ownership and any third-party notices before publication. Trademark use is separate from copyright; see [TRADEMARKS.md](TRADEMARKS.md).
- Hub API responses, downloaded firmware, and upstream firmware packages are not relicensed by this repository. Their own terms apply.

## Router illustrations and historical photographs

- The replacement illustrations were generated with OpenAI image generation on 2026-12-01 using the former product photographs as visual references. They preserve recognizable hardware characteristics, omit manufacturer branding and use a simplified illustration style. The files are transparent PNGs, not editable vector sources.
- Former photographs: `src/assets/iptime-ax3000sm.png` and `src/assets/iptime-ax3000se.png` have been removed from the current tree. Manufacturer attribution: ipTIME / EFM Networks Co., Ltd.; https://www.iptime.co.kr/.
- Reference policy: [ipTIME seller-material copyright and usage policy](https://www.iptime.co.kr/seller/16090) (2015-04-10, previously checked 2026-11-30). The former photographs' exact provenance and permission remain unverified.
- AI generation and restyling do not establish independent copyright clearance. Review whether the replacement artwork reproduces protected expression from the reference photographs and obtain any necessary permission or replace it with independently produced artwork before public redistribution. No third-party rights are granted or relicensed by this notice.
- Review all historical copies of the former photographs before changing visibility. If redistribution rights cannot be established, exclude them from the public history or publish a reviewed clean snapshot. Removing files from the current tree alone does not remove earlier copies.
- SmartSafeHub Installer is independent and is not presented as affiliated with or endorsed by EFM Networks.

Before public launch and binary distribution, complete the license compatibility audit, preserve required copyright/NOTICE files and provide the required corresponding source and other notices. Do not infer license compatibility merely from a dependency name or a lockfile.

See [the preliminary lockfile audit and local audit procedure](docs/LICENSE-AUDIT.md) for the 150 npm and 466 external Rust entries.
