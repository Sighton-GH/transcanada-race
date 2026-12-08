# Development checkpoints

## 2026-12-07: national source recovered without replacing main

Cloned the canonical public repository into an empty workspace, fetched both branches, inspected their ancestry and checked GitHub issues and the latest main CI result. No prior local edits were present. Pushed `52b9049` to `dev/national-recovery-2026-12-07`. Main and the original recovery ref were not modified.

The recovered adversarial-before report records two earlier failures (coalescing identical requests; retaining a poisoned rollback across clear). Main's status also reports a later **13 failures**, but the reachable recovery report is not that test suite. Do not declare the 13 closed by counting new tests. Reproduce concrete failures, preserve before/after runs and distinguish new cases from the historical report.

No source assets were newly acquired or promoted at this checkpoint. The 234 Ottawa-v2 packages' ordered provenance intervals were inspected from the original gzip payloads: maximum gap/overlap between successive declared section endpoints, including tile endpoints, was 0 m. This checks interval accounting only, not access, height accuracy, topology or playability.
