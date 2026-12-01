# Public repository checklist

Source publication and official binary release are separate decisions. Publish a reviewed clean source snapshot to a new public repository; repository settings must be configured separately.

## Before the first public push

- [ ] Verify rights to all code, images/icons and other assets included in the clean snapshot; replace or remove any material without redistribution rights. Complete the dependency/license audit and notices. AI restyling and attribution do not establish permission; review the artwork and confirm exact provenance and redistribution rights before publication (see [third-party notices](../THIRD-PARTY-NOTICES.md)).
- [ ] Scan the exact clean source snapshot for credentials and confidential information (for example, `gitleaks dir --redact=100 .` in a trusted local checkout). Review binary assets and configuration manually. Preserve required copyright and attribution notices; revoke/rotate any exposed credentials. Do not copy the private repository’s `.git` directory, branches, tags, Actions logs, releases or issues into the new repository.
- [ ] Confirm that the initial-install Hub API limits abuse, enforces stable/factory policy and download-token expiry. The client is not an access-control boundary.
- [ ] Enable GitHub private vulnerability reporting (Security), secret scanning/push protection where available, and configure a monitored private contact path.
- [ ] In Settings → Actions → General, set workflow permissions to read-only, disallow Actions creating/approving pull requests, and require approval for workflows from outside collaborators (prefer all outside collaborators). Use GitHub-hosted runners only for untrusted PRs. Never allow fork PR write tokens or secrets.
- [ ] Restrict allowed actions to the approved set and enforce full-length commit SHA pinning if available. The CI uses actions/checkout, actions/setup-node and Swatinem/rust-cache; approve them explicitly as needed. Review updates before changing their SHA pins.
- [ ] Protect integration branches/tags with review and required checks. Require Quick CI and Windows network safety; dynamically skipped native jobs must not become permanently required checks. Review changes to workflows and the CI planner. Restrict tag creation for official releases.
- [ ] Create a new empty repository with Public visibility. Configure its settings, then push a fresh initial commit from the reviewed snapshot. Verify the public tree, license detection and Security reporting after publication. Keep the original repository private.

## Before official binary release

- [ ] Full CI on the exact release commit, physical validation of recovery profiles, network restoration and install status, including all supported OS/models.
- [ ] Complete binary distribution/license obligations and official signing/release policy. Keep signing credentials in a separate trusted release environment; do not add them to PR CI. CI continues not to upload binaries.

References: [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use), [repository visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility).

Audit procedures: [dependency and asset audit](LICENSE-AUDIT.md), [official binary release readiness](RELEASE-READINESS.md).
