# R6 bounded engineering adversarial review

**Gate timing superseded by owner PR #7 amendment 2026-12-10:** R6-H01 five genuine operator evaluations are deferred to consolidated mandatory R8b, not passed. Historical review below records original checkpoint conditions; no claim of independent sign-off or stage approval. Exact final CI 48424251393 passed (132 executions); owner software acceptance still pending.

Review starting head: `0b0702f46e94e94b6d8a6cb4ba29aa62b9433c49` (PR #7); accepted R5 `17069b92a8f1fc497318736c15d04dfb5b178b22`, CI 48409644852 attempt 2. This is an author/source review and actual GitHub CI evidence, not external independent sign-off. Review scope is local-product behavior. R6 remains unaccepted until exact-head automation, five genuine operator evaluations, review closure and explicit owner approval. No deployment or R7.

## Change boundary and invariant crosswalk

Compared accepted R5 to the starting candidate: five commits ahead, zero behind; no changes to domain reference or domain tests, store/format/files/ZIP, source-plan/thermal-draft/barcode-evidence/render-check, scan reconcile, R2/R4/R5 browser suites, or pinned dependency lockfile. R0 browser assertions are unchanged except locating the worker in dist-legacy-test. R6 navigation and demo use the same domain/store functions; no second live controller. This is structural preservation evidence, not proof every integration passes.

| Invariant | Attack/failure case and required evidence |
|---|---|
| RF-I01 | Prefix and duplicate identity, unknown/ambiguous scans; exact search read-only, R3/R4 tests and no auto-approval. |
| RF-I02 | Grid temporary edits, multipage and partial regions; manual classification and complete partition; corpus tests explicitly abandon temporary grid without persisting components. |
| RF-I03 | Same PDF bytes twice, including drag/drop; no additional revision or document. |
| RF-I04 | Cross-batch/profile/tab stale state and training mode; existing CAS and isolated demo DB, compare work archive before/after. |
| RF-I05 | Corrupt/missing PDF or omitted component; existing source hash, actual geometry and ordered output checks. |
| RF-I06 | Download alone, partial print, or erroneous confirmation; explicit physical confirmation, append-only undo, complete recheck and R5 regression. |
| RF-I07 | Failed commit, stale revision, download offer; transaction receipts before status, scan benchmark waits for committed results. |
| RF-I08 | Invalid ZIP/PDF, restored imported history; validation and quarantine remain, legacy v1/v2 originals read-only; preserve byte equality. |
| RF-I09 | Unresolved source or dirty draft; domain prevents close/plan and R6 guard prevents switching/import, explicit discard required. |
| RF-I10 | Scan is presence only; no packing or dispatch inference; report separates found and printed. |
| RF-I11 | Barcode/content mismatch or wrong crop; R5 actual-library evidence and independent synthetic R3 corpus, not physical validation. |
| RF-I12 | Lost download, interruption, stale session, update failure and reload; journal/recheck and R5 tests, waiting service worker and rollback test required. |

## Boundary challenges

- Production entry point no longer loads legacy app or markup. Historical writer is test-only; CI builds dist-legacy-test separately and packages only production dist. Original v1/v2 IndexedDB is never upgraded or rewritten during copy; unsupported/malformed data fails rather than guessing. A restored legacy claim is informational and never current printed/found evidence. Test HTTP/HTTPS production exclusion and historical regression separately.
- Demo uses a different DB and disables external file imports and migration. Source labels are marked DEMO, candidate grouping and printing guards remain. A local user can intentionally export/reimport synthetic files or use developer tools; training DB separation is not an authentication/security boundary. No real shipping labels are supplied. Verify ordinary work archive unchanged.
- CSV contains fixed headings, safe nonnegative integers and enumerations only. No free text or identifiers. Imported histories are labeled inspection-only and eligible count is zero. Verify exact search does not modify state.
- Worker verifies an explicit build asset digest inventory and every cache hit; failed install deletes partial version, prior active worker remains, update waits for clients to close, no forced reload or workspace DB mutation. Corrupt/missing offline asset must fail closed and repair online only from matching bytes. This is corruption/version consistency defense, not protection against a compromised origin or arbitrary same-origin script. Rollback test is a loopback shell version change (not a DB schema downgrade or deployment). Browser storage can be evicted; file backups remain mandatory.
- Draft edits are not persisted until manual save. The guard blocks workspace/batch/import changes while dirty; explicit discard restores saved classification. A temporary evaluation grid must also obey the guard. Beforeunload is best effort, not a durable draft journal. Existing scan session lock, R5 atomic offer/undo and physical recheck remain. A closed/lost tab may lose uncommitted scan input; physical recheck remains required.
- Keyboard/reflow tests are bounded software evidence, not WCAG conformance or real assistive-technology/device validation. Benchmarks are pinned runner/browser and synthetic fixtures, not reference-device performance or full real-corpus classification. R3b and R8b remain mandatory. Five genuine consenting operators have not been evaluated.

## Observed automation at starting head

Run 48422638330 attempt 1: verify actual logs show 76 core + 1 dependency, build, 194 assets. HTTP production 2/2 and historical HTTP 1/1 passed. Corpus A 3/3; corpus B 3/4; two-region test created unsaved grid and could not import next PDF, as required by R6 draft guard. No evidence of wrong association in passing corpus cases. Repair preserves all candidate assertions and final document/unit accounting, adds explicit discard and guard assertions. Main HTTPS and dependent jobs must be inspected at terminal state; no claims based on inaccessible live logs. New exact-head CI required after repair. Operator kit remains unevaluated, no participant results fabricated.


## Terminal run and second demonstrated failure
48422638330 terminal failure: 116 successful test executions, two failures, one intentional skip; aggregate reported BUILD success, WORKFLOWS failure, CORPUS failure, HTTP success, CROSS skipped. Historical HTTPS harness and ZIP interop steps skipped by main failure. All eight R6 browser tests passed (worker lifecycle, drop/draft/report, offline, repeated benchmark, bad PDF, one controller/v1 recovery, demo/keyboard/reflow, scan benchmark). The other failure was R2 v2 migration setup referencing retired legacy controls. New test routes the actual separately built historical writer on the same test origin, writes authentic old IndexedDB state, removes the route, navigates to the checksummed production shell and exercises readonly migration; preserves all prior assertions and adds original binary byte equality and no leakage checks. Harness build moved earlier but historical regression assertions still run separately. Operator kit now has an installed-library fixture-generation/text/geometry/digest test in an isolated temp directory; not operator evidence. Benchmark evidence: 55-page import median 211ms, 500-page 265ms (three labeled synthetic trials each); 24-region review 42.982s/42.480s; 40-scan p95 41ms. These do not prove full classification, reference hardware or five human tasks. Final exact-head automation still pending.
