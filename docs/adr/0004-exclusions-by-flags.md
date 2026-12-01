# ADR 0004 — Exclude by rule, not by agent opinion

- **Status:** accepted
- **Context:** several sites intentionally disable updates (`DISALLOW_FILE_MODS`, `AUTOMATIC_UPDATER_DISABLED`) or run a filesystem method that would ask for FTP credentials. An agent deciding case by case is unpredictable and can be talked into the wrong call.
- **Decision:** `planSite()` in `panel/jobs.mjs` returns either the steps or a string reason. Flags, missing channels, stale heartbeats and cross-branch core updates exclude the site before the batch exists. Exclusions are stored with the batch and shown in the UI and the ClickUp comment.
- **Consequences:** the batch is smaller than "all sites", but every omission has a deterministic reason. A site that is excluded is visible, not silently skipped.
