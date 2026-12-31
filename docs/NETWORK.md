# Windows network testing and recovery

macOS/Linux use a separate secondary IPv4 mechanism; see [Platforms](PLATFORMS.md).

Development validation on Windows 10/11 x64, not an official end-user release. Default builds support real transfer, but do not confirm transfer or reset the router during network-only tests. Ordinary DHCP and static IPv4 physical Ethernet adapters with consistent address/route settings are supported. DHCP mode is read from ActiveStore; a blank Dhcp property on a valid PersistentStore interface row is normal. Mixed DHCP/manual addresses and special routes are rejected. A single NetMgmt default route is accepted in DHCP mode only when NetTCPIP reports a computed, non-advertised finite-lifetime route with an on-subnet DHCP gateway and no saved routes. Other NetMgmt routes remain rejected. Wi-Fi, VPN, virtual adapters, DNS and IPv6 are not directly modified. A confirmed Windows TFTP transfer uses a short-lived, socket-specific inbound firewall rule; existing rules and firewall profiles are not changed. See [Windows acceptance](WINDOWS-ACCEPTANCE.md).

## Usage and elevation

1. Use a spare PC/USB Ethernet and test router. Disconnect WAN and connect LAN directly. Record existing network settings separately. Do not run over a remote connection.
2. The Release EXE requests administrator privileges at startup. Cancellation or insufficient privileges prevents launch. An already elevated process may not prompt; standard accounts may require administrator credentials. Do not bypass UAC.
3. Select model, confirm connection, consent to testing and apply the temporary IP in recovery mode. `192.168.0.100/24` comes from AX3000SE documentation and is only a candidate for AX3000SM. Legacy `192.168.1.2/24` journals are allowed only for restoration. Arbitrary IP entry is unsupported. Reject another connection on the same subnet or an existing identical address.
4. Restore with the restore button or normal window close. Internet connectivity is not guaranteed.

`build.rs` embeds `requireAdministrator` only for Windows Release builds. Debug/Tauri dev uses the default manifest; start manually elevated for network-change tests. Do not use `tauri dev --release` against a development server. The standalone EXE currently elevates the entire GUI. No remote WebView content or arbitrary command IPC; use only system PowerShell module paths. Privilege separation and code signing are separate future work.

## Wired adapter discovery (1.0.18)

Discovery and transaction revalidation use the same read-only inventory. Ethernet interface type and physical medium are checked independently of the Windows network name, DNS, internet connectivity and IPv4 lease. An explicitly non-virtual USB PnP Ethernet device with a physical connector may be accepted even if the driver omits the hardware flag. Wireless, virtual, hidden and explicitly non-Ethernet media remain excluded. Numeric operational/admin/media state takes precedence over localized status; unknown or disconnected links cannot be selected as connected. GUID, MAC and interface index checks remain mandatory.

If discovery still fails, run the following read-only command in Windows PowerShell and inspect the connected USB adapter (redact addresses/identifiers before sharing):

```powershell
Get-NetAdapter | Format-List Name,InterfaceDescription,InterfaceIndex,InterfaceType,ifType,HardwareInterface,Virtual,Hidden,ConnectorPresent,NdisPhysicalMedium,InterfaceOperationalStatus,InterfaceAdminStatus,MediaConnectState,Status,PnPDeviceID
```

## DHCP and static IPv4

| Item | DHCP | Static IPv4 |
| --- | --- | --- |
| Apply | Temporary netsh `store=active` change | Add ActiveStore alias via `New-NetIPAddress` |
| Original address | DHCP lease may be interrupted | Preserved |
| Default gateway | No temporary gateway | Preserved |
| DNS | Not directly changed; lease renewal may change it | Not directly changed; compare original order |
| Restore | Re-enable original DHCP | Remove only the exact alias |
| Journal | Schema 1 (legacy compatible) | Schema 2, static-alias |

Static IPv4 compares original active/persistent manual addresses, prefix/SkipAsSource, default routes/metrics and DNS order. Multiple manual IPs are allowed when active/persistent values match. OS-generated Local routes may change with address addition/removal and are excluded from comparison. Other manual routes and mixed configurations are rejected. The temporary alias uses `SkipAsSource=true`; explicitly bind recovery traffic to this IP, as the default AX3000SM/SE path does. Connected subnet routes can temporarily interrupt existing communications or internet access.

## Permanent change to DHCP

When the wired setting itself stops the router preparation, the Installer offers a button that changes the selected adapter to DHCP. This covers the baseline errors on Windows, and on macOS a service that is not ordinary DHCP or has a DHCP Client ID. A native dialog is the only consent, and the command is rejected while a recovery journal is pending.

- The result is the PC's own setting: there is no journal and the Installer does not restore the earlier address. Manual DNS servers, Wi-Fi and other adapters are not changed.
- Windows runs `netsh interface ipv4 set address source=dhcp store=persistent`, then removes manual addresses and the manual default gateway left on that adapter. Custom host or network routes are kept; the final check then fails and the user is told to change the setting.
- macOS runs the existing fixed helper command `networksetup -setdhcp <service> Empty` with the normal administrator approval. Aliases added outside the network service are kept.
- The new mode is verified before continuing. A missing lease is not an error, because the router may not serve DHCP at that moment.
- A static IPv4 address that the Installer can preserve does not trigger the button.

## Recovery design

- UI supplies index/GUID/MAC. The backend re-enumerates physical Ethernet and verifies current index and Up state before changes. Restoration resolves the current index by GUID/MAC.
- Journal selected adapter DHCP, active/persistent addresses, routes and DNS locally; flush and rename before modifying anything.
- DHCP uses netsh `store=active` after validating original DHCP configuration. DHCP mode is an ActiveStore-only property (Microsoft NetTCPIP documentation); a blank saved mode does not imply a change. Verify saved addresses/routes independently, DAD Preferred and removal of default routes. Only attempt persistent repair if the exact temporary manual address and prefix are present in the saved store. Restore the original DHCP mode and verify no unexpected manual addresses/routes remain before clearing the journal. The journal is still required: DHCP mode may persist across reboots.
- Static IPv4 adds only the install alias, leaving DHCP/persistent settings untouched. Verify DAD Preferred and preserved settings. If original addresses/gateway/DNS/persistent settings or alias prefix/origin/SkipAsSource change, do not remove automatically; keep the journal. Verify again after restoration. If alias already absent and original settings are intact, clean up journal. Never automatically overwrite unexpected persistent changes.
- Attempt immediate restoration on failure. Retain journal on failure/disconnection; never overwrite unrelated manual changes. Block normal close during operations and allow retry after completion. Block close if restoration fails, except non-elevated development mode may close to restart with privilege.
- Forced termination, power loss or OS shutdown cannot guarantee immediate restoration. ActiveStore changes may disappear on reboot; verify on next launch. No background service/scheduler.
- Journal: `%LOCALAPPDATA%\SmartSafeHub\Installer\network-recovery.json`. Contains local IP, MAC and DNS information; never uploaded. Do not edit/delete it. File locking prevents concurrent execution under the same administrator account. Elevation with another administrator's credentials uses that account's profile; restore under the same account. Cross-account concurrency/journal sharing is unsupported.
- If system PowerShell cmdlets hang, UI may wait indefinitely for close restoration. After forced termination, restart under the same administrator account to recover.

## Manual recovery after automatic failure

Reconnect the same adapter and retry restoration. Only for an originally DHCP network, set the corresponding Ethernet IPv4 assignment to automatic (DHCP). For original static IP, do not switch to DHCP or reset all addresses. Compare the backup with `Get-NetIPAddress`, `Get-NetRoute` and `Get-DnsClientServerAddress`; ask an administrator to confirm that only the temporary alias can be removed. Conflicts with user configuration or damaged journals require manual review. Reopen the app to verify restoration.

## Automated tests

`npm test` covers UI state and network/manifest contracts. Windows CI runs `tests/network-windows.ps1` for Windows PowerShell 5.1 parsing and mock adapter changes/recovery, without real NIC modifications. `tests/uac-manifest.ps1` extracts the PE manifest using the Windows SDK and checks `requireAdministrator` and `uiAccess=false` without launching the EXE or approving UAC. Rust unit tests cover IPC requests and result parsing.

## Physical Windows checklist (pending)

- [ ] Windows 10/11, built-in/USB Ethernet, UAC approval/cancellation, standard account administrator credentials and already elevated launch.
- [ ] Compare `Get-NetIPInterface`, `Get-NetIPAddress`, `Get-NetRoute` and `Get-DnsClientServerAddress` before/apply/restore for DHCP/static Ethernet, both ActiveStore and PersistentStore.
- [ ] Verify preservation or rejection for one/multiple static IPs, with/without default route, multiple DNS servers, same/different subnet, identical alias, mixed DHCP/manual addresses, persistent routes and Wi-Fi on the same subnet.
- [ ] Success, DAD failure, journal write failure, apply failure, restore failure, USB disconnection, index change and manual configuration change.
- [ ] Window close, Task Manager termination, reboot, relaunch under same administrator account and concurrent execution.
- [ ] Restore a legacy schema 1 DHCP journal; verify that default builds reject transfers without valid UI consent and backend prerequisites.

References:
- https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/netsh-interface
- https://learn.microsoft.com/en-us/powershell/module/nettcpip/new-netipaddress
- https://learn.microsoft.com/en-us/powershell/module/nettcpip/remove-netipaddress
- https://learn.microsoft.com/en-us/windows/win32/secbp/running-with-administrator-privileges
- https://docs.rs/tauri-build/latest/tauri_build/struct.WindowsAttributes.html

## Automatic restoration after installation or failure

Failed recovery discovery attempts PC network restoration. Errors after TFTP starts are ambiguous; wait 120 seconds under the same network operation lock before restoring. Successful ACK is followed by settling and guarded web verification; AX3000SM may retain or establish a temporary connection until verification, as described below. Preserve the journal on restoration failure or authorization cancellation and offer manual retry. Forced termination does not guarantee immediate restoration; recover the journal on relaunch.


## AX3000SM Windows post-transfer verification (1.0.17)

- After the unchanged 120-second settling interval, SmartSafeHub installation restores the original recovery subnet transaction. If the selected adapter has a verified direct route to the new boot subnet, use it. Otherwise create a separate journaled `192.168.1.100/24` temporary connection, verify ROM identity and persistent storage, then restore the original settings. Do not retransmit the image on a missing web response. Only one journal may exist at any time.
- For OEM restoration, keep the existing `192.168.0.100/24` transaction active through the manual check of the manufacturer's UI. The native transfer session is revoked at handoff. Opening the OEM page requires the same journal, adapter, direct route and responding peer; this remains manual identity confirmation. Restore the PC network after the check or when aborting. A pending journal blocks completion and a new transfer.
- Start physical testing with an ordinary DHCP Ethernet adapter. A static alias uses `SkipAsSource=true`; if the normal browser selects a different source, manual access may still require a compatible original static address. Never change the PC's addresses behind the installer's pending journal. Disconnect other LAN, Wi-Fi and VPN routes; do not disable the firewall globally.
- Windows x64 builds embed a pinned OpenSSH client. No optional Windows OpenSSH feature is required. Confirm embedded OpenSSH askpass works with the installer on the isolated test PC; see [embedded SSH](WINDOWS-SSH.md).
- Test DHCP and static restoration, a stale or missing lease after Factory boot, OEM page access before and after the normal reboot, failure to resolve the peer, and journal recovery on exit. Use the same elevated account throughout. Physical Windows validation is still required.
