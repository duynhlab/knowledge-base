---
type: audit
summary: "The open questions about the networking guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the networking guides

These are doubts raised while the pages were restructured. Nobody has checked them against the platform yet. No page was changed on their account.

## cert-manager with Let's Encrypt and Flux

Page: [cert-manager.md](cert-manager.md).

| Statement on the page | Doubt |
|---|---|
| Adding a browser-facing host means adding a SAN. | The wildcard instructions say a covered subdomain needs no Certificate change, and that ACME rejects a redundant SAN. |
| The local and prod paragraph in "How it works" names `kubernetes/clusters/production/` and `clusters/local/envoy-gateway-config.yaml`. | A mechanism section should name objects, not repository paths. Which object names replace them? |

## Configure platform certificates

Page: [cert-manager-setup.md](cert-manager-setup.md).

| Statement on the page | Doubt |
|---|---|
| Mozilla roots cover `gateway.duynh.me`. | The issuance explanation says Kind signs the edge certificate with `homelab-ca`, and only the planned production issuance uses Let's Encrypt. |
| Verify: three `kubectl get` commands without an expected output. | What does a healthy cluster print for the issuers and the Certificate? |

## Envoy Gateway

Page: [envoy-gateway.md](envoy-gateway.md).

| Statement on the page | Doubt |
|---|---|
| The full end-to-end Kind gate pass (K-rows) is still pending. | The cert-manager page says the same Kustomization "has since passed the end-to-end Kind gate". Which revision should the gateway status describe? |
| The resource model diagram labels the proxy object `EnvoyProxy: platform-edge`. | The "Core resources" table names it `EnvoyProxy platform`. Which name is deployed? |
