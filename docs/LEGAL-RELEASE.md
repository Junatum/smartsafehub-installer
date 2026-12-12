# Installer legal disclosure and release prerequisites

The 1.0.22 Developer Preview adds local disclosures for the installation and manufacturer-firmware restoration paths. These are product notices, not a complete service privacy policy, a legal waiver, or a declaration of regulatory compliance.

## Implemented in the Installer

- Show manufacturer independence and compatibility-only model names on selection and preparation screens. The local WebP illustrations are based on maintainer-taken photographs; see [third-party notices](../THIRD-PARTY-NOTICES.md).
- Disclose model and hardware-revision checks, backup and data loss, inability to boot, warranty and support limitations, loss of OEM functions, recovery limitations, and Korean radio-rule compliance before the user acknowledges preparation. Restore preparation also identifies the OEM file provenance and compatibility as the operator's responsibility. The acknowledgement is not a waiver of legal rights or responsibility.
- Gate the Stable download and local image preparation on explicit acknowledgement. The native download command also rejects a false acknowledgement before starting any firmware preparation. This is a workflow check, not proof of informed consent from a compromised renderer. Acknowledgement is session-local, not uploaded or persisted. Changing model/task/mode or returning to preparation from a later step requires acknowledgement again. It is not consent to statistics collection on the router.
- Display local data handling and safe removal instructions, including exceptional cleanup after interruption. The diagnostic export remains local and voluntary; no new telemetry or server request is introduced. The Hub may separately process request metadata and access logs; its policy is outside this repository.
- Make the GPL v3 text, preliminary third-party notices, Windows embedded SSH notices, and corresponding-source guidance available in a local information dialog. No remote content, extra capability, external opener, or shell permission is introduced. The information control is disabled during active operations to keep recovery guidance unobstructed.

## Release blockers (not satisfied by this change)

- [ ] Confirm and publish the exact hardware revisions supported by each installation and recovery profile. Do not infer revision compatibility from model names or illustrations. Keep Developer Preview and existing hardware/transfer gates until independently approved.
- [ ] Publish complete corresponding source and build/install scripts for each exact distributed Installer version/platform at the binary distribution location. Supply actual source access details in the UI before distribution; the private development repository is not a public source location.
- [ ] Complete the audit of shipped JavaScript, Rust, embedded OpenSSH and native dependencies/assets. Supply all required actual license texts, copyright and NOTICE files, and corresponding source where required. The preliminary notices are not a substitute. Review Preview OpenSSH security and distribution suitability; see [license audit](LICENSE-AUDIT.md).
- [ ] Provide the exact released firmware's corresponding source and notices at its distribution location, including earlier distributed builds. Confirm the Hub download page displays installation risk and obtains acknowledgement before downloads outside the Installer.
- [ ] Publish the actual service privacy policy and verify controller/contact details, processing grounds, server access logs, retention/deletion, processors and international transfers, as applicable. Confirm the user-facing notices with counsel. The Installer cannot establish these server-side facts.
- [ ] Implement separate router statistics collection/installation disclosure and consent, withdrawal, data minimization and pseudonymization, including existing installations and changed collection scope. Enforce Korean wireless channel/power/country restrictions in the router firmware, not merely in this desktop notice.
- [ ] Confirm the service terms, subscription obligations and business disclosures on the Hub. Keep any restrictions on independently licensed data separate from GPL rights.
- [ ] Re-run the full build, CI and physical acceptance tests on Windows and macOS, including risk acknowledgement before download, local image selection, completion, and the information dialog at normal and minimum window sizes in both themes. Do not interrupt real flash writes for testing.

See [release readiness](RELEASE-READINESS.md), [hardware verification](HARDWARE.md), and [public repository checklist](PUBLIC-REPOSITORY.md). This document records implementation scope and pending release work, not a new legal opinion.
