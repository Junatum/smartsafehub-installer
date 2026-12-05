# Installation status API (schema 5 for AX3000SM)

Installer 1.0.10 requires LuCI 0.2.37-r9 or later for automatic AX3000SM verification.

GET http://192.168.1.1/cgi-bin/smartsafehub-install-identity?schema=5

```json
{"schema":5,"device_code":"iptime-ax3000sm","build_id":"20260913T070000Z-abcdef123456","storage":"persistent","bootloader_mac":"b0:38:6c:02:35:48","lan_mac":"b0:38:6c:02:35:4b","overlay_metadata":"stale"}
```

The distinct path executes the read-only ROM CGI, avoiding an older install-status file in an existing overlay. The bootloader MAC is read from the validated U-Boot environment, not derived from a fixed offset. The installer compares it to the original TFTP peer, compares `lan_mac` to the direct neighbor and requires the same route and neighbor before/after each probe and two matching samples. It verifies the exact model and ROM build ID before accepting storage. A different MAC is not accepted by manual override or legacy fallback. The status is not authenticated attestation; test on an isolated wired LAN. No credentials or changes are sent to the router.

`factory_pending` offers the verified matching Sysupgrade for manual installation. `persistent` does not prove Sysupgrade was run or that settings were reset. `overlay_metadata` is a diagnostic comparison only (`matches`, `stale`, `unknown`); it does not prove a clean overlay. Back up settings before a separately chosen reset. The previous schema 2/3/4 endpoint remains available for AX3000SE and older installers; it cannot authorize the AX3000SM schema 5 workflow.

Never retransmit a Factory image solely because verification failed. Diagnose the direct LAN, exact image identity and endpoint first. The 120-second post-ACK flash safety hold remains unchanged. Explicit MAC mismatch or repeated unsupported endpoint responses stop the verification poll early; transient network failures may still be retried.

For AX3000SM macOS, 1.0.10 checks the same schema 5 contract before restoring the temporary network. No new ROM contract is required. If `factory_pending` is returned, the existing manual Sysupgrade workflow remains; after restoring the original host settings, the user may need to set a compatible LAN address to reach the web interface and recheck.
