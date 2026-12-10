# ResiFlow

Local-first shipping label recovery, verification and thermal printing for Indonesian marketplace sellers.

## Product direction

A complete browser/PWA shipping workspace with customer-owned local files. Cloud services exist only to serve the application, authenticate accounts and maintain manually approved subscriptions. No shipping PDFs, recipient data, order records, tracking numbers, scan/print history or reports may leave the user's device.

Initial scope: Shopee PDF recovery, exact barcode matching, duplicate detection, selective thermal printing, batch/history management, local save/open/export/recovery. Additional document profiles and packing/dispatch workflows require evidence-based staged approval.

## Development

- [Simplified product architecture, roadmap and acceptance gates](docs/ROADMAP.md)
- [Agent instructions and regular-chat prompts](AGENTS.md)

R0 approved at `2c4f6ad4a4222d59667f9d4e3278ef23b2405419` with documented bounded substitutes. R1 approved at `0c6d16ea5145a13360f5fc6af3ab79134a19ddd1` with bounded review substitutes. R2 approved at `b19acf752bd86b63583014ad9e6ca01a54a40a48` with bounded review substitutes; external picker deferred to R8. R3a approved at `2a8eb6c7f532cea7c33752ea0a583522f6e5981d` with bounded review substitute; R4 approved at `95c5ecf69915c777c4ff7804acc89621e1de5ab6` with bounded adversarial review substitute; R5 accepted on `feature/r5-thermal-output`; all actual physical-device validation deferred to mandatory R8b after separately authorized R8a controlled test publication (not passed); [document profile research and evaluation protocol](docs/PDF-PROFILES.md). Lean CI: ordinary commits fast; [integration] / [integration-pdf] browser checkpoints; [acceptance] full exact-head verification. R3b empirical validation mandatory before automatic activation or commercial release; automatic approval disabled. See [portable workspace specification and recovery guide](docs/WORKSPACE-FORMAT.md). See [status](docs/STATUS.md), [domain specification](docs/DOMAIN-SPECIFICATION.md), [threat model](docs/SECURITY-THREAT-MODEL.md), [license inventory](docs/DEPENDENCY-LICENSES.md), [recovery audit](docs/R0-RECOVERY.md) and [runbook](docs/R0-RUNBOOK.md). R6 production mounts only the authoritative local workspace; legacy controller remains in a non-shipped regression harness and read-only recovery paths. No app has been deployed. The archived HTML in `legacy/` is for provenance, not deployment.

Revised proposed stack: Vite + TypeScript + React, IndexedDB and portable .resiflow archives, bundled PDF.js/pdf-lib/ZXing, PWA, Cloudflare Workers Static Assets + one minimal Worker (Google OIDC/session and manual membership API) + D1 (commercial data only). [Cloudflare architecture, pricing, security and R7–R9 gates](docs/CLOUDFLARE-ARCHITECTURE.md). No single-HTML restriction, always-on server, cloud shipment storage, payment gateway or DRM.

R5 owner-accepted exact `17069b92a8f1fc497318736c15d04dfb5b178b22` (CI 48409644852 attempt 2). R6 exact candidate `7f1558424ebf1b9c194fb3ef784487ec2079f16d` passed CI 48424251393 (132 successful executions, eight jobs); explicit owner software acceptance pending. R6-H01 deferred to mandatory consolidated R8b by owner amendment in PR #7 (0/5); see [R6 evaluation](docs/R6-PRODUCT-EVALUATION.md). R0–R5 frozen. This Cloudflare documentation revision is not R7 implementation, provider provisioning or release authorization.
