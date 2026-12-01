# ADR 0001 — Closed job list instead of a remote shell

- **Status:** accepted
- **Context:** the panel needs to patch sites, but a leaked panel key that can run shell or arbitrary WP-CLI becomes remote code execution on every client at once.
- **Decision:** the plugin compiles a fixed map of job types (`backup_db`, `block_upgrade`, `core_update_minor`, `plugin_update`, `verify`) and dispatches by type. The panel cannot add a job, send a command string, or evaluate text. Hosting changes (PHP, vhost) go through a hosting adapter, not the plugin.
- **Consequences:** every new maintenance operation requires a plugin release and a new approval path. This is intentional: the blast radius of a stolen panel credential is bounded by the allowlist.
