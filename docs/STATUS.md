# ResiFlow status — R3 only

R0 approved at 2c4f6ad4a4222d59667f9d4e3278ef23b2405419; R1 approved at 0c6d16ea5145a13360f5fc6af3ab79134a19ddd1; R2 approved at b19acf752bd86b63583014ad9e6ca01a54a40a48 ([PR #3](https://github.com/dwijayuda/resiflow/pull/3), [CI](https://github.com/dwijayuda/resiflow/actions/runs/48296903019)). R2 bounded review substitutes explicitly accepted; native desktop picker deferred to R8, not waived. All later corpus, hardware, security and release gates preserved. Historical R2 status at approved SHA and PR acceptance body.

Current stage R3, feature/r3-document-intelligence, stacked on exact approved unmerged R2. See [PDF-PROFILES.md](PDF-PROFILES.md). New typed document candidate/region classification and browser review UI, real PDF viewport/decoder, manual component/exclusion/group edits through R1 transition and R2 CAS. Automatic approval disabled pending corpus. No new dependencies, R4, cloud, deployment or merge.

| Gate | Status |
|---|---|
| Real PDF/decoder integration | prior exact-head Chromium and HTTPS 70-document suite passed; new batch engine CI pending |
| Exact candidate identity, rotation/crop, region previews, multipage and unknown | conservative manual-first candidate; no validated automatic profile |
| Multi-symbol extraction | bounded overlapping decoder attempts; completeness unknown |
| Complete region partition/reversible classification | typed reference checks and integration tests submitted |
| Synthetic diverse corpus | 70 generated PDFs; prior corrected run all four jobs passed, 70/70 expected suggestions, zero wrong suggestions; new engine exact-head pending |
| Real anonymized corpus/unseen evaluation | blocked: no accessible real source sample; synthetic not substitute |
| Coverage / wrong auto associations | not established; automatic approvals disabled, no coverage claim |
| Author review/independent review | initial author review; independent pending |
| Exact-head CI and owner acceptance | latest candidate CI pending; owner acceptance blocked on real corpus and automatic coverage |

Recommend stay R3. Continue within scope; resolve exact-head CI, inspect actual metrics, add real anonymized corpus and validated profile evidence, resource and broader manual review tests. Do not merge, deploy or advance.

## Current R3 verification history
First CI 48301399357: 52 core/reference tests + 1 actual PDF.js dependency test and production build passed; Chromium 18 passed, 5 failed, 2 skipped. Four class failures were QR fixture checksum self-test errors; grouping selector matched display label rather than value (trace verified). Independent QR generator matrices verified 80/80 with OpenCV locally, Code128 run widths independently encoded. Added explicit page value selectors, Unicode alias rejection, multi-symbol bands and quarantined source-only re-review copy. New candidate tests include real browser re-review copy, Code128, and multiple observed symbols in one region. Final exact-head CI and full synthetic metrics pending. Real anonymized corpus remains unavailable; no automatic approvals or coverage claim. See PR body for authoritative candidate SHA and CI.

## R3 continuation and forward version policy
- [CI 48302841564](https://github.com/dwijayuda/resiflow/actions/runs/48302841564) at def6f6203e9bbdd96a021651367dc1bbdd4b5216: all four jobs completed successfully. 53/53 core/reference, 1/1 installed PDF.js dependency, 26/26 applicable preview browser tests (2 intentional skips), 27/27 HTTPS browser tests (1 intentional skip), 2/2 each Firefox and WebKit portable fallback. 111 successful executions, zero failures. In each Chromium environment 70/70 expected matching suggestions, zero wrong suggestions, zero automatic approvals; image-only and disagreement classes abstained. Synthetic evidence only; no automatic coverage established.
- Added bounded multi-region review with streamed text, one render per page/chunk, 24-region cap, 90-second cooperative deadline and cancellation, unsaved draft indication, failed-CAS receipt propagation, single inspection lock, progress/next unresolved navigation. Added local truth manifest validator and aggregate-only suggestion evaluator; requires declared consent/anonymization and disjoint development/holdout sets, does not independently establish provenance or automatic coverage. See [PDF-PROFILES.md](PDF-PROFILES.md) for protocol and limitations. New tests submitted; do not claim passed until exact-head CI is terminal.
- Owner explicitly removed ongoing backward-compatibility requirement for previous development versions. AGENTS.md, ROADMAP.md and WORKSPACE-FORMAT.md updated. Approved R2 v1/recovery baseline retained during R3; future authorized stages may retire legacy code/schema, explicitly reject unsupported versions, preserve files and export rights, and avoid destructive updates. No gate waived.
- [Implementation CI 48305155331](https://github.com/dwijayuda/resiflow/actions/runs/48305155331) at ec78572a78b4431e0b3de7433785c7699dacd71e: core tests, dependency test, production build and package steps passed at last inspection; browser and downstream jobs not terminal. Final documentation head may differ; PR body/checks authoritative.
- Real marketplace-document corpus still unavailable. No validated real automatic profile, no independently verified unseen evaluation, no coverage pass. Stay R3, no R4, merge or deploy.


## R3 continuation — irregular regions and complete shipment hypotheses
- [CI 48313118892](https://github.com/dwijayuda/resiflow/actions/runs/48313118892), exact head c0aed211310c16a2ee42285be540a5073335520f: all four jobs terminal success. 55 core, 1 installed PDF dependency, 28 preview, 29 HTTPS, 2 Firefox, 2 WebKit = 117 successful executions; 3 intentional skips. Both Chromium runs 70/70 expected matching synthetic suggestions, zero wrong suggestions, zero automatic approvals. Batch cap/cancel/progress and local aggregate evaluator passed in both environments. No real-marketplace inference.
- New R3 candidate adds irregular axis-aligned region splitting with exact partition check and group invalidation; versioned disabled SPX hypothesis; shipment-level truth v2, cohort separation, distinct region roles, exact component-set metrics and aggregate-only local export. New adversarial and browser tests committed, final exact-head CI must pass before claiming verification. See PDF-PROFILES.md.
- Real anonymized corpus, real independently validated carrier profile, unseen automatic shipment-level coverage and separate reviewer remain outstanding. Stay R3; no merge/deploy/R4. Backward compatibility policy unchanged.


## R3 checkpoint — evaluation leakage and geometry cross-check
- [CI 48317036351](https://github.com/dwijayuda/resiflow/actions/runs/48317036351), exact head fdc59decb0cfc4725ed74c356ea74081e19a6281: primary 60/60 core, 1/1 installed dependency, 30/30 applicable Chromium cases (2 intentional skips), build passed; Firefox and WebKit 2/2 each. 95 successful executions before HTTPS. Both new browser cases passed (irregular split 1.0s, shipment evaluation 8.9s); synthetic 70/70 expected suggestions, zero wrong suggestions and zero automatic approvals. HTTPS job nonterminal at first check; PR body records latest actual outcome.
- Follow-up commits add exact identity disjointness across evaluation splits, explicit eligible-required-region false identity vs abstention counts, invalid role and leakage regressions, and deterministic independent bitmap geometry oracle. Latest candidate CI pending; do not count unexecuted tests.
- Official Shopee/SPX sources confirm distinct workflows and personal data handling context, not an empirically supported carrier grammar or PDF template. See PDF-PROFILES.md. Real anonymized production corpus unavailable; automatic coverage null; independent review outstanding. Stay R3. No gate changes, merge, deploy or R4.
