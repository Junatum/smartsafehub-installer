# Windows acceptance before stable release

Use an isolated spare AX3000SM, a trusted Contract 8 Beta Factory image and a known-good OEM image. The 1.0.19 physical installation succeeded with a manually scoped firewall rule; the automated 1.0.20 rule has not yet been physically verified. Do not promote the recovery profile or the embedded OpenSSH Preview based on compilation or mocks alone.

## Build and CI

Run `npm ci`, `npm test`, `npm run check`, `npm run build:windows:cross` on the Mac with Node 24. Run the existing native Windows CI, including `tests/network-windows.ps1`, `tests/firewall-windows.ps1`, and the embedded SSH Rust smoke test (version, Ed25519 key generation and key read, locking and cleanup). No optional Windows OpenSSH Client is required for the hardware test. Test on a Windows PC where the optional client is absent; do not uninstall a working client solely for the test.

## Temporary firewall rules

After explicit transfer confirmation, the native process binds its UDP socket, validates the selected NIC, and starts a fixed PowerShell worker. It grants only inbound UDP from 192.168.0.1 to 192.168.0.100 on the exact ephemeral local port, selected interface and current executable. It does not limit the remote port to 69 because TFTP may reply from a different transfer ID. The native peer/route is revalidated after rule creation, before WRQ. The rule is in the local PersistentStore; the worker checks it appears enabled in ActiveStore, not that a managed policy or explicit block rule will necessarily permit packets. Existing rules and profiles are not modified. On exit or failure, the worker removes only rules with the reserved name, group and description. A machine-wide mutex serializes workers; closing the parent's pipe normally triggers cleanup even after abrupt GUI exit. A simultaneous worker/OS crash may leave a narrowly scoped rule until next startup or explicit Restore. If cleanup cannot be confirmed, the installer blocks further changes and exposes restoration as pending. Do not change company firewall policy to bypass a block.

Read-only check before transfer, during transfer from a second elevated PowerShell, after transfer and after application restart:

```powershell
Get-NetFirewallRule -PolicyStore PersistentStore | Where-Object { $_.Name -match '^SmartSafeHub-TFTP-v1-[0-9a-f]{32}$' } | Format-Table Name, Enabled, Direction, Action, Group
```

Expect one installer rule only during TFTP and none after. Inspect its associated port, application, address and interface filters if needed. No external manual test rule should remain. Do not interrupt actual firmware writing to test cleanup: use a mock or a lab transfer with no firmware writes for forced-exit testing. Verify failure before the first datagram when rule creation is denied; verify cleanup after a simulated ACK timeout. If firewall cleanup is pending, use the installer Restore button and verify the absence of the rule.

## Physical sequence

1. DHCP: install from OEM with no manual firewall exception; export diagnostic JSON after completion. Expect `win_firewall_ready`, `win_firewall_clean`, `transfer_acked`, `restored`, and `finish`. Verify Wi-Fi name and administrator settings survive normal reboot. Confirm `/overlay` capacity and schema 6.
2. Measure link re-detection using relative `reset_wait_on`, `reset_buffer`, and `reset_countdown` timestamps and an independent physical power-on timestamp. These events alone do not measure driver notification lag. Keep the 1-second buffer, 10-second RESET hold and LED confirmation unchanged.
3. Restore OEM with the embedded SSH client. Confirm host key, password authentication, RAM recovery, 265 LEB OEM preparation, TFTP and rule cleanup. Save Wi-Fi settings and reboot normally without a post-restore factory reset. Confirm persistence, network restoration and `finish`. Export JSON and UART logs. If SSH fails, retain the stage-specific error; never retry destructive preparation automatically.
4. Repeat on a plain static IPv4 Ethernet configuration with matching active and persistent settings. Record IP/prefix, gateway, DNS order, interface metric and routes before and after. Only the temporary alias may change. Test no-default-route configuration and a second non-overlapping Wi-Fi subnet. Verify manually changed settings are not overwritten and that overlapping subnets are refused. Test adapter removal or cancellation only before firmware transmission; verify restoration or preserved journal.
5. Compare the byte count and retries with the 1.0.19 successful transfer. `elapsedMs` includes socket preparation; `transfer_socket_ready` separates setup time from the subsequent transfer (and `win_firewall_clean` identifies cleanup completion). TFTP remains RFC 1350 octet with 512-byte blocks; the buffer is reused without changes to wire protocol, ACK matching, retries or overall deadline. Do not introduce larger blocks or windows without documented and captured bootloader support.

Only after all physical checks and CI pass, review the upstream OpenSSH release and redistribution notices and prepare Stable approval separately. Never treat TFTP completion as proof of successful boot.
