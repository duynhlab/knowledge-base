---
type: reference
summary: "Find reconciliation targets, image pins, source paths and integrations for the example platform."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Delivery reference

Use this map to trace a deployment issue back to the definition that controls it. Check the revision of the manifests before applying the examples.

## Troubleshooting

| What you see | Where to start |
|---|---|
| Flux cannot apply a dependency | [Kustomization not ready](../runbooks/gitops/FluxKustomizationNotReady.md) |
| A service fails to render | [Inspect the ResourceSet](application-delivery.md#debug-a-failed-delivery) |
| A new build exists but the old image still runs | [Check the image pin](application-delivery.md#image-tags) |
| A release needs to be reversed | [Roll back the order worker](roll-out-a-service-image.md#roll-back) |

## Related guides

Browse the [architecture atlas](architecture/README.md), [CI/CD guide](../ci-cd/README.md) or [release decision](../decisions/adr/ADR-092-promote-the-tested-image-on-release/README.md). The [Kind release audit](../reliability/kind-e2e-audit.md) records the checks for a release.

## Delivery facts

The example uses Kind, Flux Operator, OCI artifacts, Kustomize and Helm. Infrastructure manifests and image pins live in the platform repository. Application teams own the service code. The [networking](../networking/README.md), [identity](../security/README.md) and [worker scaling](../workflows/worker-autoscaling.md) guides cover the other parts of the request path.

## Flux dependency summary

| Guide | What to check |
|---|---|
| [Flux waves](flux-waves.md) | Wave order, dependencies and the resources each wave applies |
| [Reconciliation targets](flux-waves.md#reconcile-the-waves) | Which changes a sync will pick up |

## Maintainer notes

The cluster [MCP design](mcp-servers.md) and [client setup](mcp-servers-connect.md) describe integrations marked **not deployed**. These are separate from the knowledge base’s local documentation server.

Review [open questions](open-questions.md) before updating a claim. Use [work tracking](work-tracking.md) for the change and [workflow templates](../ci-cd/templates/check.yml) for CI.

## Source files

- [`kubernetes/clusters/local/`](repo:homelab/kubernetes/clusters/local/) — Flux Kustomization CRs
- [`kubernetes/infra/`](repo:homelab/kubernetes/infra/) — controllers + configs
- [`kubernetes/apps/`](repo:homelab/kubernetes/apps/) — ResourceSets and InputProviders
- [`terraform/README.md`](repo:homelab/terraform/README.md) — Flux Operator bootstrap

## Related

Return to the [Platform & GitOps overview](README.md).
