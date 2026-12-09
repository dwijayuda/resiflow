# ResiFlow status — R3 only

R0 approved at 2c4f6ad4a4222d59667f9d4e3278ef23b2405419; R1 approved at 0c6d16ea5145a13360f5fc6af3ab79134a19ddd1; R2 approved at b19acf752bd86b63583014ad9e6ca01a54a40a48 ([PR #3](https://github.com/dwijayuda/resiflow/pull/3), [CI](https://github.com/dwijayuda/resiflow/actions/runs/48296903019)). R2 bounded review substitutes explicitly accepted; native desktop picker deferred to R8, not waived. All later corpus, hardware, security and release gates preserved. Historical R2 status at approved SHA and PR acceptance body.

Current stage R3, feature/r3-document-intelligence, stacked on exact approved unmerged R2. See [PDF-PROFILES.md](PDF-PROFILES.md). New typed document candidate/region classification and browser review UI, real PDF viewport/decoder, manual component/exclusion/group edits through R1 transition and R2 CAS. Automatic approval disabled pending corpus. No new dependencies, R4, cloud, deployment or merge.

| Gate | Status |
|---|---|
| Real PDF/decoder integration | implementation and actual browser tests submitted; CI pending |
| Exact candidate identity, rotation/crop, region previews, multipage and unknown | conservative manual-first candidate; no validated automatic profile |
| Multi-symbol extraction | bounded overlapping decoder attempts; completeness unknown |
| Complete region partition/reversible classification | typed reference checks and integration tests submitted |
| Synthetic diverse corpus | 70 generated docs (60 QR + 10 Code128); first run partial, corrected final CI pending |
| Real anonymized corpus/unseen evaluation | blocked: no accessible real source sample; synthetic not substitute |
| Coverage / wrong auto associations | not established; automatic approvals disabled, no coverage claim |
| Author review/independent review | initial author review; independent pending |
| Exact-head CI and owner acceptance | pending |

Recommend stay R3. Continue within scope; resolve exact-head CI, inspect actual metrics, add real anonymized corpus and validated profile evidence, resource and broader manual review tests. Do not merge, deploy or advance.

## Current R3 verification history
First CI 48301399357: 52 core/reference tests + 1 actual PDF.js dependency test and production build passed; Chromium 18 passed, 5 failed, 2 skipped. Four class failures were QR fixture checksum self-test errors; grouping selector matched display label rather than value (trace verified). Independent QR generator matrices verified 80/80 with OpenCV locally, Code128 run widths independently encoded. Added explicit page value selectors, Unicode alias rejection, multi-symbol bands and quarantined source-only re-review copy. New candidate tests include real browser re-review copy, Code128, and multiple observed symbols in one region. Final exact-head CI and full synthetic metrics pending. Real anonymized corpus remains unavailable; no automatic approvals or coverage claim. See PR body for authoritative candidate SHA and CI.
