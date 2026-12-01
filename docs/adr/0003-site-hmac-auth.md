# ADR 0003 — Site-to-panel HMAC, outbound only

- **Status:** accepted
- **Context:** shared hosting usually has no inbound port, no public TLS for the panel, and no reliable clock guarantees. The panel must not need SSH or an open port on the client host.
- **Decision:** each site gets its own secret in `wp-config.php`. Every site request is a POST signed with HMAC-SHA256 over `<timestamp>.<body>` and rejected outside a ±5 minute window. The site pulls jobs on its heartbeat; the panel can only send a data-less "kick" to ask for a heartbeat sooner.
- **Consequences:** no inbound firewall rule, no SSH key on the panel. Clock skew is tolerated up to five minutes; site secrets are per-site, so one leaked secret does not authenticate another site. Replay inside the window is possible in principle, but job results are bound to a running step and job ids execute once.
