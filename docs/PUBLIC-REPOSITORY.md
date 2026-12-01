# Public repository checklist

Source publication and official binary release are separate decisions. Complete the following before changing visibility; repository settings must be configured separately.

## Before public visibility

- [ ] Verify rights to all code, images/icons and other assets (including the reference-based replacement illustrations and historical copies of the former ipTIME photos); replace or remove any material without redistribution rights. Complete the dependency/license audit and notices. Check historical versions as well. The original photographs have been removed from the current tree, but AI restyling and attribution do not establish permission; review the replacement artwork and confirm exact provenance and redistribution rights before public visibility (see [third-party notices](../THIRD-PARTY-NOTICES.md)).
- [ ] Review all Git branches, tags and reachable history, CI logs, existing releases/assets, issues and pull requests for secrets and confidential information. Revoke/rotate exposed credentials and sanitize history/logs as needed. A ZIP cannot verify these items.
- [ ] Confirm that the initial-install Hub API limits abuse, enforces stable/factory policy and download-token expiry. The client is not an access-control boundary.
- [ ] Enable GitHub private vulnerability reporting (Security), secret scanning/push protection where available, and configure a monitored private contact path.
- [ ] In Settings → Actions → General, set workflow permissions to read-only, disallow Actions creating/approving pull requests, and require approval for workflows from outside collaborators (prefer all outside collaborators). Use GitHub-hosted runners only for untrusted PRs. Never allow fork PR write tokens or secrets.
- [ ] Restrict allowed actions to the approved set and enforce full-length commit SHA pinning if available. The CI uses actions/checkout, actions/setup-node and Swatinem/rust-cache; approve them explicitly as needed. Review updates before changing their SHA pins.
- [ ] Protect integration branches/tags with review and required checks. Require Quick CI and Windows network safety; dynamically skipped native jobs must not become permanently required checks. Review changes to workflows and the CI planner. Restrict tag creation for official releases.
- [ ] Review GitHub's visibility-change warnings, then explicitly change repository visibility to Public. Verify the public view, license detection and Security reporting after the change.

## Before official binary release

- [ ] Full CI on the exact release commit, physical validation of recovery profiles, network restoration and install status, including all supported OS/models.
- [ ] Complete binary distribution/license obligations and official signing/release policy. Keep signing credentials in a separate trusted release environment; do not add them to PR CI. CI continues not to upload binaries.

References: [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use), [repository visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility).

Audit procedures: [dependency and asset audit](LICENSE-AUDIT.md), [history and logs](HISTORY-AUDIT.md), [official binary release readiness](RELEASE-READINESS.md).
