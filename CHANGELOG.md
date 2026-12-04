# Changelog

## 1.0.6

### Improved
- Start the full ten-second RESET countdown after a one-second safety buffer, for automatic and manual timing.
- Allow a bounded 30-second read-only recovery inspection and distinguish SSH connection, authentication and command failures without exporting raw SSH logs.

### Tests
- Cover countdown boundaries, delayed timers and safe inspection diagnostic categories.

## 1.0.5

### Fixed
- Use explicit query parameters for installation status and SSH public-key discovery on stock OpenWrt uhttpd.
- Keep bounded legacy identity fallback on HTTP 400 without treating identity-only responses as persistent storage.

### Tests
- Exercise real HTTP request targets, legacy fallback and recovery-key requests.

## 1.0.4

### Added
- Prepare matched Factory and Sysupgrade images before AX3000SM installation; guide the authenticated second stage only for a verified missing data volume.
- Keep the Factory TFTP engine and OEM restoration unchanged; require persistent storage before completion.

## 1.0.3

### Fixed
- Require native observation of persistent storage and exact firmware identity before completing AX3000SM installation, including local Factory images.
- Keep read-only rechecks available without retrying firmware transfer.

## 1.0.2

### Fixed
- Explain automatic recovery public-key API failures separately and include bounded diagnostic categories.
- Clear stale bootloader discovery state before a new restore and offer explicit manual WPS guidance after pre-authentication failures.

## 1.0.1

### Fixed
- Recheck and restore missing temporary IPv4 aliases during macOS bootloader discovery after a router power cycle.
- Validate the selected Ethernet interface-scoped route and bind TFTP to that interface before sending.
- Clarify temporary network status and DHCP address display.

## 1.0.0

### Added
- Initial public source release of SmartSafeHub Installer under GPL-3.0-or-later.

This release is a Developer Preview, not an official end-user binary release. See [README](README.md) for the supported scope and safety requirements.
