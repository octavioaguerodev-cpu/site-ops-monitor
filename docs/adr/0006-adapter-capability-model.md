# ADR 0006 — Adapter and capability model across heterogeneous infrastructure

- **Status:** accepted
- **Context:** the control plane (inventory, rule exclusions, WebAuthn batch approval, signed job envelopes, canary gates, audit log) is not specific to WordPress, but hardcoding WordPress flags in the batch engine prevents managing other runtimes such as Linux hosts or containers.
- **Decision:** isolate adapter semantics in `panel/adapters.mjs`. Each asset declares its channels (`wp`, `cpanel`, `linux`) and reports its internal state; the adapter maps plans into a closed allowlist of signed jobs or returns a deterministic exclusion reason. Agents in different runtimes (`plugin/site-ops-monitor` in PHP and `agent/linux-agent.mjs` in Node) verify the exact same HMAC heartbeat and WebAuthn ES256 manifest signature before running allowlisted jobs.
- **Consequences:** adding a new infrastructure target (e.g. Kubernetes or a cloud API) requires an adapter entry and an allowlisted agent, never a change to the approval, canary or audit engine. Cross-adapter plans (`health-audit`) can run across WordPress and Linux assets in a single passkey-approved batch.
