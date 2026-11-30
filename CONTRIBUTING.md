# Contributing

Contributions are welcome. SmartSafeHub Installer is a Developer Preview; official consumer binaries are not released until physical validation is complete.

## Development

- Use Node.js 24.x (`.nvmrc`) and Rust stable. See [DEVELOPMENT.md](DEVELOPMENT.md) and [platform prerequisites](docs/PLATFORMS.md).
- Fork the repository, create a branch, and submit a focused pull request against the development branch. Describe the change, affected operating systems/models, and verification results.
- Run `npm ci`, `npm test`, `npm run check`, and `cargo test --locked -p installer-engine`. For native changes, build the frontend and run `cargo test --locked -p smartsafehub-installer` on the affected platforms. Windows network changes also require `tests/network-windows.ps1` in Windows PowerShell.
- Add regression tests for behavior changes. Do not commit `dist`, `target`, `node_modules`, secrets, or generated binaries. Update lockfiles when dependencies change.
- Keep explicit user consent, firmware integrity checks, model restrictions, operation locking and network restoration intact. Do not mark a recovery profile verified without actual hardware evidence. Never test on a production router or remotely managed PC.
- Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License of contributions

By intentionally submitting a contribution for inclusion, you offer it under GPL-3.0-or-later unless a different compatible license is explicitly agreed before inclusion. You must have the right to submit the work under those terms. Preserve third-party copyright and license notices; disclose the source and terms of imported code or assets. Do not submit proprietary or confidential material. Contributors retain copyright in their own contributions; no copyright assignment is required.

Use respectful, constructive communication. Maintainers review changes for security, safety, maintainability and license compliance.
