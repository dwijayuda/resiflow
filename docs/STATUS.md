# ResiFlow development status — R1 candidate

## Approved baseline
Owner explicitly approved R0 at `2c4f6ad4a4222d59667f9d4e3278ef23b2405419`, [PR #1](https://github.com/dwijayuda/resiflow/pull/1), [CI 48288046267](https://github.com/dwijayuda/resiflow/actions/runs/48288046267). Owner accepted isolated HTTPS artifact verification and author adversarial review as bounded substitutes for R0, with limits acknowledged, deferred unavailable original failing PDF, and preserved subsequent real-document, hardware and public deployment gates. No merge or production deploy authorized. See [historical R0 status at approved SHA](https://github.com/dwijayuda/resiflow/blob/2c4f6ad4a4222d59667f9d4e3278ef23b2405419/docs/STATUS.md).

## Current stage
R1 only: [draft PR #2](https://github.com/dwijayuda/resiflow/pull/2), feature/r1-domain-architecture, stacked on feature/r0-recovery-baseline at approved SHA. No commercial code or R2 work. Current PR head is the candidate; exact-head CI and counts recorded in PR body after verification (avoid self-referential commit). No changes to running R0 application, no new dependencies.

- [Domain specification](DOMAIN-SPECIFICATION.md): support matrix, region partition, identity/evidence, physical observation, missing set, plan/artifact/confirmation transitions, uncertain output recheck, replay and RF-I01–RF-I12 traceability.
- [Threat model and review](SECURITY-THREAT-MODEL.md): local/cloud boundary, residual risks, staged mitigations, author adversarial findings. Independent reviewer sign-off not yet obtained.
- [Dependency inventory](DEPENDENCY-LICENSES.md): all locked dependency license metadata; release-level actual asset notices remain R8.
- src/domain/reference.ts: typed pure executable reference, not wired to existing R0 UI. src/domain/ports.ts: local and commercial contracts only.
- tests/r1-domain.test.mjs: adversarial and bounded exhaustive confirmation/selection properties (966 combinations for 1–6 units), replay, uncertain recheck and explicit reasoned duplicate exclusion.
- tests/r1-oracle.test.mjs: independent bitmap algorithm compared with rectangle area/overlap validator for 2048 bounded deterministic cases. Computational cross-check is not independent human/agent architecture sign-off.

## Gate evidence
| R1 gate | State |
|---|---|
| Support matrix and domain schemas | specified; supported marketplace claims remain provisional pending R3 |
| State machine, region/component identity, reconciliation/printing | specified and executable reference candidate |
| Invariant mapping I01–I12 | complete traceability; actual I/O proof obligations assigned to R2/R3/R4/R5/R8 |
| Invalid transitions and property tests | reference adversarial, exhaustive and independent bitmap-oracle tests; final exact-head CI in PR body |
| Local and commercial adapter contracts | typed interfaces, no implementations |
| Threat model and dependency license inventory | documented, commercial redistribution clearance deferred to R8 |
| Architecture review | author adversarial review documented; separate independent reviewer sign-off pending |
| Exact-head CI | see final PR checks and body |
| Explicit owner acceptance | pending |

Real document validation, printer/scanner/camera and actual seller evaluations remain future gates; no invented evidence. No production deployment. Continue R1 only to resolve CI/review blockers; do not begin R2 without explicit owner approval. Local workspace files/IndexedDB integration, commercial services, PWA and marketplace profiles are deliberately not implemented in R1.
