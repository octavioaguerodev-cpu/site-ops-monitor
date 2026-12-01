# ADR 0002 — Human approval with a passkey

- **Status:** accepted
- **Context:** the agent/panel can monitor and propose, but it must not be able to approve its own work. A shared HMAC key on the panel would make a panel compromise equivalent to approval.
- **Decision:** a batch is approved by a WebAuthn ES256 assertion from a passkey on the approver's device. The assertion signs `sha256(manifest)`, where the manifest is the SHA-256 of every signed payload. User verification (fingerprint/PIN) is required, and the same assertion is re-checked when the plugin executes the job.
- **Consequences:** the private key never reaches the panel or the sites. Approval is one touch per batch, not per step. Adding an approver is a manual config change on the panel and on each site, so a compromised panel cannot enroll itself.
- **Accepted risk:** a compromised panel could display a different batch than the one it asks the passkey to sign. The signature still binds the executed payloads; the human trust in the UI does not.
