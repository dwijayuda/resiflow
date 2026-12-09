# ResiFlow status — R3 only

R0 approved at 2c4f6ad4a4222d59667f9d4e3278ef23b2405419; R1 approved at 0c6d16ea5145a13360f5fc6af3ab79134a19ddd1; R2 approved at b19acf752bd86b63583014ad9e6ca01a54a40a48 ([PR #3](https://github.com/dwijayuda/resiflow/pull/3), [CI](https://github.com/dwijayuda/resiflow/actions/runs/48296903019)). R2 bounded review substitutes explicitly accepted; native desktop picker deferred to R8, not waived. All later corpus, hardware, security and release gates preserved. Historical R2 status at approved SHA and PR acceptance body.

Current stage R3, feature/r3-document-intelligence, stacked on exact approved unmerged R2. See [PDF-PROFILES.md](PDF-PROFILES.md). New typed document candidate/region classification and browser review UI, real PDF viewport/decoder, manual component/exclusion/group edits through R1 transition and R2 CAS. Automatic approval disabled pending corpus. No new dependencies, R4, cloud, deployment or merge.

| Gate | Status |
|---|---|
| Real PDF/decoder integration | implementation and actual browser tests submitted; CI pending |
| Exact candidate identity, rotation/crop, region previews, multipage and unknown | conservative manual-first candidate; no validated automatic profile |
| Multi-symbol extraction | bounded overlapping decoder attempts; completeness unknown |
| Complete region partition/reversible classification | typed reference checks and integration tests submitted |
| Synthetic diverse corpus | 60 generated docs test suite, execution pending |
| Real anonymized corpus/unseen evaluation | blocked: no accessible real source sample; synthetic not substitute |
| Coverage / wrong auto associations | not established; automatic approvals disabled, no coverage claim |
| Author review/independent review | initial author review; independent pending |
| Exact-head CI and owner acceptance | pending |

Recommend stay R3. Continue within scope; resolve CI and add real corpus evidence, broader linear barcode handling, resource and manual review tests. Do not merge, deploy or advance.
