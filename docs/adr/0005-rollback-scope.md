# ADR 0005 — Rollback scope: PHP yes, core/plugin no

- **Status:** accepted
- **Context:** a comfortable "rollback everything" claim is easy to write and hard to implement. Core and plugin updates replace files; restoring them needs a known-good archive and a maintenance window, which the MVP does not have.
- **Decision:** `set_php` changes the vhost version, probes the site, and rolls back to the previous version if the site does not answer `200`. Core and plugin updates only verify the resulting version and stop the batch on failure; the database backup stays available and restoring it is manual.
- **Consequences:** the UI and README must not promise universal rollback. A failed core update is a stop-and-page event, not an automatic revert.
