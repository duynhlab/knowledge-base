---
type: hub
summary: "Distinguish user authentication, workload admission, network access and secret delivery."
verified: "2026-12-30 homelab@95b11f43"
---

# Security & identity

A user can sign in, yet the service handling the request cannot open a database connection. Which identity is the database checking? Follow the user token and the workload credential along their separate paths.

## Chapters

1. [OAuth 2.0 and OIDC](oauth-oidc.md) — Follow a sign-in and list the checks an API makes on a token.
2. [Keycloak](keycloak.md) — Identify the issuer and the service that validates a user token.
3. [TLS and certificates](tls.md) — Tell an encrypted connection from a verified one.
4. [Secrets management](secrets.md) — Follow a credential from the secret store to its consumer.
5. [OpenBao](openbao.md) — Identify how the secret store authenticates its clients.
6. [Kyverno policies](kyverno.md) — Find the admission rule that applies to a workload.

## Which check failed?

A rejected manifest points to [admission policy](policy-catalog.md). For a running Pod that times out, check the [network path](../networking/network-policies.md). If the database receives the connection and rejects the login, compare the workload’s credential source with the [database role](../databases/postgresql/authorization.md).

## Reference

- [Policy map](policy-map.md#the-two-planes) and [policy exceptions](policy-exceptions.md) — compare admission rules and runtime controls.
- [Secret delivery diagrams](diagrams/README.md) and [OpenBao deployment settings](openbao-deployment.md) — trace the configuration behind the workload.
- [Service identity](../services/identity.md) — verify where each token is checked.
