---
type: audit
summary: "The open questions about the security guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the security guides

These are doubts raised while the pages were restructured. Nobody has checked them against the platform yet. No page was changed on their account.

## Security

Page: [security/policy-map.md](policy-map.md).

| Statement on the page | Doubt |
|---|---|
| Policies: 7 deployed. | The Kyverno page counts 16 deployed policies. Which inventory should the policy map describe? |
| 15 committed NetworkPolicies (12 namespaces). | The count was not checked against the manifests. |

## Keycloak

Page: [keycloak.md](keycloak.md).

| Statement on the page | Doubt |
|---|---|
| The architecture diagram labels "10 service namespaces". | Network reachability lists eleven in-service verifiers. Which count belongs in the diagram? |
| Network reachability: the policy was written for seven namespaces "when ten services needed it". | The rule now lists eleven namespaces, and "Why it exists" says eleven services fetch the JWKS. Is ten the count at the time of the outage? |
| Reset and reseed: the cluster run is pending the Kind gate (RFC-0024 P3). | The secrets page says the RFC-0024 bring-up "has since passed the Kind gate". Is the cluster reset still pending? |

## Kyverno

Page: [kyverno.md](kyverno.md).

| Statement on the page | Doubt |
|---|---|
| The deployment summary lists five CLI fixture suites. | The verification section expects four. Which suites should it cover? |
| The design record and the related pages name the Kyverno section of `AGENTS.md` as a contract. | The page elsewhere says the policy catalog holds the manifest acceptance criteria. Which one is the operative contract today? |
| Two troubleshooting entries: "A policy reports `error` instead of pass or fail" and "One policy reports nothing while the others do". | They describe JMESPath preconditions and a pattern anchor on `require-probes`, while the inventory says every policy is CEL since ADR-078. Are they still reachable, or history? |
| Observability: `GET /v1/policies` returns each `ClusterPolicy`. | No `ClusterPolicy` is rendered since ADR-078. Does the plugin list the CEL policies? |
| Rollout strategy: phase 3 flips Tier 1 policies to Enforce, and `failurePolicy` is `Fail` only for the PSS baseline and the image registry allowlist. | The policy catalog owns the tiers and the prod targets. Is this table still the plan, or should it defer to the catalog? |

## OpenBAO architecture

Page: [openbao.md](openbao.md).

| Statement on the page | Doubt |
|---|---|
| OpenBAO is a CNCF Sandbox project under the OpenSSF. | The sentence names two foundations and does not explain the affiliation. Which project designation is meant? |
| Migration from Vault dev mode: the "OpenBAO Production" column says "TLS everywhere" and dynamic credentials for each service. | The deployment reference lists both as planned. The column is the target, not the deployed state. Should its heading say so? |
| Why it exists: OpenBAO HA is the migration target that replaces HashiCorp Vault in dev mode. | OpenBAO is deployed and the Vault page is retired. Is the migration finished, and should "Migration plan" be marked historical? |

## OpenBAO deployment reference

Page: [openbao-deployment.md](openbao-deployment.md).

| Statement on the page | Doubt |
|---|---|
| Losing `floci-data` or creating the key again makes the cluster unrecoverable without the recovery key. | The root key is unwrapped by KMS, and recovery keys generate a root token. Can a recovery key restore access after the KMS key is lost? |

## Secrets, TLS and trust

Page: [secrets.md](secrets.md).

| Statement on the page | Doubt |
|---|---|
| The local configuration lists "root token persistence". | The deployed flow says the bootstrap revokes the root token. Does persistence describe historical behaviour? |
| The page is a reference with three architecture diagrams and a walk through the deployed flow. | Should the architecture part be an explanation page of its own? |
