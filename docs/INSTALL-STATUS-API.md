# Installation status API (schema 2)

Introduced in Installer 0.1.22; requires router web UI 0.2.35-r3 or later.

GET http://192.168.1.1/cgi-bin/smartsafehub-install-status

```json
{"schema":2,"device_code":"iptime-ax3000sm","build_id":"20260913T070000Z-abcdef123456"}
```

The product release version is assigned when Hub publishes it. Compare the ROM `build_id` with the verified Factory manifest's `build_id`; display the product version from the manifest. Older schema 1 and unsupported APIs retain manual verification. A known mismatch cannot be bypassed as manual success even if the response disappears.

The router checks the default LAN IPv4 socket address, LAN state, directly connected reverse route, ROM and physical board name. Default fw4 WAN/guest input blocking is assumed. Actual ingress validation in special SNAT/bridge configurations needs separate hardware tests.

The installer preserves original network restoration, selected adapter/MAC revalidation, fixed HTTP address, consecutive public UI observations, no proxies or redirects, and a 2048-byte limit. The API is not authenticated device attestation. Never retransmit firmware because this check failed.
