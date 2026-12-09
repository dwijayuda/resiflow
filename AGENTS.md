# AGENTS.md — ResiFlow regular-chat development protocol

Read README.md and docs/ROADMAP.md before making changes. The owner requested a comprehensive local-first browser product and a simple manual-payment membership system. Do not reintroduce the obsolete single-HTML requirement, automated payments, custom backend, device limits, signed licenses or DRM. All shipment information remains on the customer's device. Maintain portable customer-owned files and unrestricted access to existing data/export after membership expiration.

## Work protocol
- Recover actual repository HEAD, branches, pull requests, CI, prior decisions and source artifacts before coding. Never invent files, test results, deployment or approval.
- Only the explicitly authorized stage may be implemented. Use separate feature branch and draft PR. Do not merge, deploy to production or advance without explicit owner approval. If next stage requires previous approval, stop and request it. Planning baseline initialization is not stage approval.
- Work autonomously inside the authorized scope; use small coherent commits and reproducible commands. Verify actual installed dependencies and real browser builds, not mocks alone. Update docs and handoff at each checkpoint.
- Maintain docs/STATUS.md once implementation starts: candidate SHA, branch/PR, tests and exact counts, gates with evidence links, limitations, open blockers and next prompt. Check final exact-head CI; inherited and new failures distinguished, no cherry-picked rerun claims. Independent/adversarial review must be labeled honestly.
- Public repo: synthetic/anonymized fixtures only, no customer PDFs, real PII, credentials or private payment information. No runtime analytics or shipping-data upload. Use local emulators and separate staging credentials; never commit private keys. Cloud account/admin security remains mandatory even though client paywall tampering is not a concern.
- Preserve RF-I01–RF-I12. Conservative handling of uncertain evidence. Stop with partial evidence if real document/hardware/user/staging access is unavailable; never fake tests. No silent acceptance of missing gates.

## Copyable master goal prompt

Develop dwijayuda/resiflow into a complete, commercially useful local-first shipping label recovery, verification and thermal printing PWA for Indonesian sellers. Read AGENTS.md and docs/ROADMAP.md. All operational processing and shipping data must remain local to the browser and portable customer-owned workspace files. Abandon single HTML, automated payments, custom backend, device limits, signed licenses and DRM. Use modular TypeScript/Vite/React and the simplest suitable deployment: Firebase Hosting/Auth/Firestore with manual admin-approved prepaid memberships, subject to architecture review. Prioritize correctness, local file durability, actual PDF/scan/print integration, offline operation, simple Indonesian operator UX and comprehensive tested functionality. Build the local product before commercial features. Follow R0–R9 and RF-I01–RF-I12, with exact-head evidence, independently reviewable gates, separate scoped branches and draft PRs. Work autonomously within each explicitly authorized stage; never merge, deploy to production or advance without owner approval.

## Initial authorization prompt (R0 only)

Authorize ResiFlow R0 only — Recovery and Reproducible Baseline in dwijayuda/resiflow. Read README.md, AGENTS.md and docs/ROADMAP.md. Recover the original index.html, ResiFlow-2.0-fixed.zip, ResiFlow-2.0-single.html and ResiFlow-2.0.1-hotfix.html from the previous conversation or attached artifacts; if unavailable ask for them or mark recovery blocked, do not silently recreate them. Preserve provenance and audit the existing code. Reproduce and fix the documented PDF.js lifecycle incompatibility and any actual runtime integration errors. Retire single HTML. Establish modular pinned dependencies, reproducible npm build and CI, actual browser import/preview/reload/print/restore integration including a 55-page fixture and the anonymized real failing PDF if provided. Verify legacy recovery/export and static staging build. Create a scoped branch and draft PR and document exact-head evidence, test counts, limitations and remaining manual gates in docs/STATUS.md. No commercial implementation, later stages, merges or production deploy. Stop at R0 acceptance for explicit approval.

## Continue current stage prompt

Continue the currently authorized ResiFlow stage only in dwijayuda/resiflow. Recover actual branch, draft PR, exact HEAD, CI and docs/STATUS.md. Read AGENTS.md and docs/ROADMAP.md. Resolve all within-scope blockers and continue until mandatory gates have reproducible evidence or external evidence is genuinely unavailable. Preserve the local-only boundary, customer-owned files, simple manual membership model and prior guarantees. Update the PR and handoff. Do not merge, deploy production, self-approve or begin the next stage.

## Approve-and-advance template

Approve R[N] at commit [exact SHA] with the documented evidence and explicitly accepted limitations. Authorize R[N+1] only — [stage title from docs/ROADMAP.md]. Preserve previous guarantees. Create a scoped branch and draft PR from the approved baseline (confirm correct parent; do not merge the previous PR unless explicitly authorized). Complete every next-stage gate and stop for review. Do not merge, deploy production or start a later stage. If a mandatory gate remains unresolved, report it instead of treating this template as a waiver.

## Review prompt

Independently review the latest candidate for the current ResiFlow stage at its exact commit SHA. Inspect actual changes, CI, dependency integration, evidence and every gate in docs/ROADMAP.md. Look for false success, silent loss, incorrect matching, unsafe restore, privacy leaks, missing hardware/user tests and unauthorized scope expansion. Distinguish code-level tests, mock tests, real dependency/browser tests and manual evidence. Report blocking findings and clear remediation instructions. Do not approve or change code unless separately authorized.
