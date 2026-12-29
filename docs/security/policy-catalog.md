---
type: reference
summary: "Look up each Kyverno policy on the platform, its tier, mode and scope, and what a manifest must satisfy to pass them."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Policy catalog

This page is the authoritative list of the Kyverno policies the platform enforces or audits, with the tier, mode and scope of each, and the criteria a manifest must satisfy to pass them. It is for anyone who writes or reviews a manifest. It leaves out the PolicyExceptions, which are registered in [policy exceptions](policy-exceptions.md), and the per-service NetworkPolicy rules, which are in [network policies](../networking/network-policies.md).

## Conventions

A **tier** ranks a policy by how mandatory it is. Each row is one tier.

| Tier | Meaning |
|------|---------|
| 1 | Mandatory baseline. Enforced on all environments after the audit window. |
| 2 | High-value security: image verification and NetworkPolicy validation. Enforced after Tier 1 is stable. |
| 3 | Mutate and Generate convenience policies. Optional but recommended. |
| 4 | Cleanup and housekeeping. Always Enforce. |

A **mode** is what a policy does when it matches. Each row is one value the mode columns use.

| Mode | Meaning |
|------|---------|
| Audit | The policy reports a violation and blocks nothing. |
| Enforce | The policy acts: a validating policy denies the request, a cleanup policy deletes the object. |
| Generate | The policy creates an object. |
| Disabled | The policy manifest exists but is commented out. |
| planned | The policy is not deployed. |

Other terms the tables use:

- **Local** is the local Kind cluster. **Production** is the production cluster, which does not run these policies yet (see [Limits](#limits)).
- **App namespaces** are the 11 namespaces the app policies select: `analytics`, `cart`, `checkout`, `inventory`, `notification`, `order`, `payment`, `product`, `review`, `shipping` and `user`.
- An **app-tier namespace** is a namespace labelled `platform.duynhlab.dev/tier: app`: the app namespaces and `platform`.
- **n/a** means the column does not apply to that row.

## Policies

Each row is one policy, or one folder of policies, with its tier, its mode on each cluster, its `failurePolicy` and the namespaces or objects it selects.

| Policy | Tier | Mode (local) | Mode (production, planned) | failurePolicy | Scope |
|--------|------|--------------|----------------------------|---------------|-------|
| `pss-baseline/` | 1 | Audit | Enforce | Ignore | All namespaces except 7 infra namespaces: kube-system, kube-public, kube-node-lease, flux-system, kyverno, cert-manager, external-secrets-system |
| `pss-restricted-apps` | 1 | Disabled | Disabled | n/a | App namespaces, without `analytics`. See [Limits](#limits) |
| `disallow-latest-tag` | 1 | Audit | Enforce | Ignore | All namespaces except kube-system, flux-system, kyverno |
| `require-resources` | 1 | Audit | Enforce | Ignore | App namespaces |
| `require-probes` | 1 | Audit | Enforce | Ignore | App namespaces, except Pods that a Job owns |
| `disallow-default-namespace` | 1 | Enforce | Enforce | Fail | All Pods |
| `verify-images-cosign` | 2 | planned | planned | Ignore | `ghcr.io/duynhlab/*` |
| `require-network-policy` | 2 | planned | planned | Ignore | App namespaces |
| `default-deny-networkpolicy` | 3 | Generate | Generate | n/a | App-tier namespaces (`platform.duynhlab.dev/tier: app`) |
| `add-default-labels` | 3 | planned | planned | Ignore | All Pods |
| `cleanup-completed-pods` | 4 | Enforce | Enforce | n/a | Succeeded and Failed Pods, except in kube-system, flux-system, kyverno |

## Policy kinds and rules

Each row is one deployed policy, with the Kyverno kind it is written as and what it does.

| Policy | Kind | What it does |
|--------|------|--------------|
| `pss-baseline/` | 10 `ValidatingPolicy` (CEL) | The Pod Security Standards (PSS) baseline, vendored from `kyverno/policies` pod-security-vpol/baseline. |
| `disallow-latest-tag` | `ValidatingPolicy` (CEL) | Three rules: a container tag is required, `:latest` is forbidden, and an image volume (`volumes[].image.reference`) must carry `@sha256:`. |
| `require-resources` | `ValidatingPolicy` (CEL) | Checks the resource requests and limits listed in [What a manifest must satisfy](#what-a-manifest-must-satisfy). |
| `require-probes` | `ValidatingPolicy` (CEL) | Checks the probes listed in [What a manifest must satisfy](#what-a-manifest-must-satisfy). |
| `disallow-default-namespace` | `ValidatingPolicy` with `validationActions: [Deny]` | Denies a Pod in the `default` namespace. |
| `default-deny-networkpolicy` | `GeneratingPolicy` | Generates a `deny-all-ingress` NetworkPolicy. See [Generated NetworkPolicy](#generated-networkpolicy). |
| `cleanup-completed-pods` | `DeletingPolicy` | Deletes Succeeded and Failed Pods older than 24h. The sweep runs every 30m. It needs a ClusterRole aggregated to Kyverno's cleanup controller. That ClusterRole is deployed alongside the policy and is not a policy itself. |

## What a manifest must satisfy

Each row is one criterion. A manifest that an AI agent produces for the platform must satisfy every row marked Required.

| Field | Criterion | Status |
|-------|-----------|--------|
| Namespace | Explicit, and not `default`. | Required |
| Image | The multi-level form `ghcr.io/duynhlab/<repo>/<image>:sha-<commit>` or `:X.Y.Z` (no `v`), e.g. `ghcr.io/duynhlab/product-service/product-service:sha-526f368`. Never `:latest`. | Required |
| `resources.requests` | `cpu` and `memory` declared on every container. | Required |
| `resources.limits.memory` | Declared. A cpu limit is optional but recommended. | Required |
| `livenessProbe` and `readinessProbe` | Present on the main container. | Required |
| `securityContext`, PSS baseline | No `privileged: true`. No `hostNetwork`, `hostPID` or `hostIPC`. No `hostPath` volumes, unless a PolicyException covers them. | Required |
| `securityContext`, PSS restricted, app namespaces only | `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]`, `seccompProfile.type: RuntimeDefault`, and `readOnlyRootFilesystem: true` (write to mounted volumes only). | Aspirational while `pss-restricted-apps` is disabled. See [Limits](#limits) |

## Generated NetworkPolicy

Each row is one property of the object that `default-deny-networkpolicy` generates.

| Property | Value |
|----------|-------|
| Generated object | A `deny-all-ingress` NetworkPolicy |
| Target | Every namespace labelled `platform.duynhlab.dev/tier: app` |
| Trigger | CREATE or UPDATE |
| Options | `generateExisting`, `synchronize`, `orphanDownstreamOnPolicyDelete` |
| Ownership | The policy is the sole owner of that object in those namespaces. No static copy exists there, and `make validate` refuses one. |
| Matching allow policies | Explicit allow NetworkPolicies, reconciled by the `network-policies-local` Flux Kustomization |
| Namespace outside the target | `identity` is not app-tier. It keeps a static `deny-all-ingress`, reconciled with the allow policies. |

The per-service caller matrix, the allowed-ingress topology, the kindnet enforcement status and the GitOps wiring are in [network policies](../networking/network-policies.md).

## Where it lives

Each row is one object this page names and the file or folder that holds it.

| Object | File |
|--------|------|
| Kyverno policy manifests | [`kubernetes/infra/configs/kyverno/cluster-policies/`](repo:homelab/kubernetes/infra/configs/kyverno/cluster-policies/) |
| The ten PSS baseline policies | [`kubernetes/infra/configs/kyverno/cluster-policies/pss-baseline/`](repo:homelab/kubernetes/infra/configs/kyverno/cluster-policies/pss-baseline/) |
| `pss-restricted-apps`, commented out verbatim, with its re-enable conditions in the header | [`kubernetes/infra/configs/kyverno/cluster-policies/pss-restricted-apps.yaml`](repo:homelab/kubernetes/infra/configs/kyverno/cluster-policies/pss-restricted-apps.yaml) |
| ClusterRole for the cleanup controller | [`kubernetes/infra/configs/kyverno/cluster-policies/cleanup-controller-rbac.yaml`](repo:homelab/kubernetes/infra/configs/kyverno/cluster-policies/cleanup-controller-rbac.yaml) |
| Explicit allow NetworkPolicies and the static `deny-all-ingress` of `identity` | [`kubernetes/infra/configs/network-policies/`](repo:homelab/kubernetes/infra/configs/network-policies/) |
| Production overlay | [`kubernetes/clusters/production/`](repo:homelab/kubernetes/clusters/production/) |

## Limits

| Item | Limit |
|------|-------|
| Production | The production modes are planned. The production overlay is still a stub, so only the local Kind cluster runs these policies today. |
| Planned policies | `verify-images-cosign`, `require-network-policy` and `add-default-labels` are planned on both clusters. |
| `pss-restricted-apps` | Disabled since 2026-08-17. The platform cannot satisfy it: three of the four restricted requirements are manifest changes, but `runAsNonRoot` fails structurally. In Audit mode the policy blocked nothing and produced 63 standing findings that no manifest change could clear, which trains readers to ignore the policy report. The PSS baseline is unaffected and still runs. |
| `runAsNonRoot` | Only the `analytics`, `inventory` and `payment` images declare a non-root `USER`. The other eight run as root from `/root/`, which another uid cannot enter, so a pod pinned to a non-root uid dies at exec. |
| `migrate` initContainer | It has no `securityContext`. The domain ResourceSets declare it, so adding one is a manifest change. |
| `pgdog` release | It sets no `securityContext`. The chart accepts `podSecurityContext` and `securityContext` values. |
| Re-enabling `pss-restricted-apps` | The header of the policy file records the conditions. The first is a non-root `USER` in the service images. The commented-out manifest is a legacy `ClusterPolicy`, which Kyverno 1.20 does not run: vendor the CEL `restricted` set instead. |

## Related

- [Security](README.md): the folder hub.
- [Policy exceptions](policy-exceptions.md): the register of every PolicyException.
- [Network policies](../networking/network-policies.md): the full NetworkPolicy reference.
- [ADR-077](../decisions/adr/ADR-077-image-volume-schema-delivery/README.md): the source of the image volume rule in `disallow-latest-tag`.
- [ADR-078](../decisions/adr/ADR-078-migrate-kyverno-policies-to-cel-types/README.md): the source of the CEL policy kinds (`ValidatingPolicy`, `GeneratingPolicy`, `DeletingPolicy`) and of the vendored PSS baseline.
