# Development ownership

Integration branch: `dev/national-recovery-2026-12-07`. No release or external deployment is authorized by this work. Check process state on resumption; the table records assignments, not a promise that workers survive a session.

| Track | Work at the recovery checkpoint | Ownership boundary |
| --- | --- | --- |
| National streaming | Demand snapshots, collision installation, lifecycle and rollback in the recovered coordinator | `src/world/national-streaming.ts`, focused lifecycle tests |
| Coordinates | Reject invalid numerical transforms; retain ordinary metre-scale accuracy | `src/world/geodesy.ts`, national geodesy tests |
| Geography | Validate height columns, source-section coverage and package identity before collision preparation | `src/world/national-data.ts`, separate decoder contract tests |
| Production bootstrap | Bind route, terrain and save identity to one manifest snapshot | world route/terrain/bootstrap loaders and the initialization call |
| Vehicle presentation | Connect actual wet paint and windshield wiper geometry to live and recorded weather | renderer submission and its regression tests; mirrors remain separate |
| QA and integration | Independent review, test results, actual browser and resource inspection; checkpoint accepted changes | lead owns integration checkout, evidence, registers, main and remote writes |

Workers use the free SWE-2.1 model and disjoint sparse worktrees or read-only review contexts. Do not run nested workers. Do not copy `node_modules`, browser caches, `dist`, or source geography into specialist trees. Run verification from the integration checkout after reviewing the changes. Keep old failures and tests; record new findings against the exact code tested.
