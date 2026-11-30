# Third-party notices (preliminary)

The GPL-3.0-or-later declaration applies to first-party Installer source and documentation. External dependencies and assets retain their respective copyright and license terms. This file is a scope notice, **not a completed dependency or asset license audit**.

- JavaScript dependencies: see `package.json`, `package-lock.json`, and the license notices shipped with each package.
- Rust dependencies: see the workspace Cargo manifests and `Cargo.lock`; check the license and notices of each resolved crate, including transitive and platform-specific dependencies.
- Product images: `src/assets/iptime-ax3000sm.png` and `src/assets/iptime-ax3000se.png`. Their origin and redistribution rights have not been established by this change. No GPL grant is made for these assets. **Before public visibility, verify and document permission or replace/remove these images**, including reviewing copies in reachable Git history.
- Project logos/icons and other artwork: verify ownership and any third-party notices before publication. Trademark use is separate from copyright; see [TRADEMARKS.md](TRADEMARKS.md).
- Hub API responses, downloaded firmware, and upstream firmware packages are not relicensed by this repository. Their own terms apply.

Before public launch and binary distribution, complete the license compatibility audit, preserve required copyright/NOTICE files and provide the required corresponding source and other notices. Do not infer license compatibility merely from a dependency name or a lockfile.
