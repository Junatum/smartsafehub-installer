# Security policy

## Supported versions

SmartSafeHub Installer is a Developer Preview. Only the current development version receives security fixes on a best-effort basis; older versions and unofficial builds are not maintained by this project. No production support or response-time guarantee is implied.

## Reporting a vulnerability

Use **Security → Report a vulnerability** in this repository (GitHub private vulnerability reporting). Maintainers must enable this feature before the public launch. If it is not available, request a private contact method from a maintainer without disclosing vulnerability details publicly.

Please include the Installer version/commit, OS, affected model, impact, minimal reproduction steps, and sanitized diagnostic information. Do not include credentials, signed download URLs, access tokens, device identifiers, private addresses, or unredacted logs. Do not test against other users' routers or the production service without authorization.

Please avoid public disclosure while a fix is being coordinated. Maintainers will assess the report, coordinate a fix and disclosure, and acknowledge contributions when requested. There is no guaranteed response deadline or bounty.

Network changes, firmware integrity/model checks, privilege escalation, IPC, unsafe recovery or restoration, and misleading installation success reports are security-sensitive. Test using spare isolated hardware. Ordinary bugs can be reported through Issues after removing private information.
