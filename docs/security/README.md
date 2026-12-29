---
type: hub
summary: "Distinguish user authentication, workload admission, network access and secret delivery."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Security & identity

A user can sign in, yet the service handling the request cannot open a database connection. Which identity is the database checking? Follow the user token and the workload credential along their separate paths.

## Chapters

1. [Authentication](keycloak.md) — Identify the issuer and the service that validates a user token.
2. [Policy enforcement](kyverno.md) — Find the admission rule that applies to a workload.
3. [Secret delivery](secrets.md) — Follow a credential from the secret store to its consumer.
4. [OpenBao architecture](openbao.md) — Identify how the secret store authenticates its clients.

## Which check failed?

A rejected manifest points to [admission policy](policy-catalog.md). For a running Pod that times out, check the [network path](../networking/network-policies.md). If the database receives the connection and rejects the login, compare the workload’s credential source with the [database role](../databases/postgresql/authorization.md).

## Reference

- [Policy map](policy-map.md#the-two-planes) and [policy exceptions](policy-exceptions.md) — compare admission rules and runtime controls.
- [Secret delivery diagrams](diagrams/README.md) and [OpenBao deployment settings](openbao-deployment.md) — trace the configuration behind the workload.
- [Service identity](../services/identity.md) and [open questions](open-questions.md) — verify the trust boundary and remaining assumptions.
