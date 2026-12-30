---
type: runbook
severity: critical
category: gitops
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/gitops/flux-alerts.yaml`"
metrics: "`gotk_resource_info{customresource_group=~\"source.toolkit.fluxcd.io\", ready=\"False\"}` — via **kube-state-metrics**"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Flux web UI (`ui.duynh.me`) · GitOps / Flux → Flux Cluster Stats"
local_stack: "not present — no Flux in the compose stack"
---

# FluxSourceNotReady

## Meaning

A Flux **source** has been unable to fetch for 10 minutes. The rule matches the
whole `source.toolkit.fluxcd.io` group, which on this cluster means three kinds:

| Kind | What it fetches |
|---|---|
| `HelmChart` | A chart resolved from a repository, created by Flux itself |
| `HelmRepository` | Upstream chart indexes (jetstack, cnpg, altinity, grafana, …) |
| `OCIRepository` | This platform's own manifests, pushed by `make flux-push` (`flux-system`, `infrastructure-oci`, `apps-oci`), and charts from OCI registries (`envoy-gateway-oci`, `duynh-chart-oci`, …) |

There is no `GitRepository`: delivery here is OCI, not git-pull.

This is the **root of the delivery tree**. Consumers of a red source keep the last
artifact that source-controller stored. They get nothing new, and a source that
never fetched anything blocks them.

## Impact

Delivery stops for every consumer of that source. An `OCIRepository` failure is
the widest: `infrastructure-oci` and `apps-oci` feed the entire Kustomization
chain, so a stale or unfetchable artifact freezes the platform's whole desired
state. A single `HelmRepository` failure is narrower — only the charts drawn from
it.

Nothing running goes down. Flux still corrects drift from the stored artifact.
What is lost is the ability to change. If source-controller also loses its
storage, the consumers fail too.

## Diagnosis

### Identify kind and reason

```bash
flux get sources all -A --status-selector 'ready!=true'
kubectl get ocirepository,helmrepository,helmchart -A --no-headers | grep -v ' True '

kubectl get <kind> -n <ns> <name> \
  -o jsonpath='{range .status.conditions[*]}{.type}={.status} {.reason}{"\n"}  {.message}{"\n"}{end}'
```

### The three failures that actually happen here

**1. OCIRepository cannot pull from the local registry.** This platform pushes
manifests to `homelab-registry` (`localhost:5050` from the host,
`homelab-registry:5000` from inside the cluster). If the registry container was
lost — `make down` removes it — every artifact is gone even though the
Kustomizations still reference it.

```bash
docker ps --format '{{.Names}}' | grep homelab-registry   # must exist
make flux-push                                            # publishes all three artifacts from your checkout
```

**2. HelmRepository index fetch fails.** Upstream is unreachable or the index
moved. Check the URL in the object and try it from a pod, not from the laptop —
the cluster's egress is what matters. Do not use the `default` namespace for that
pod: Kyverno refuses it.

**3. HelmChart cannot resolve a version.** Usually a pinned version that no
longer exists in the index, or an index that has not refreshed. Flux creates
these objects itself; the fix is in the `HelmRelease` that asks for the version.

### PromQL

```promql
# Alert expr
gotk_resource_info{customresource_group=~"source.toolkit.fluxcd.io", ready="False"} == 1

# Which kind is failing
count by (customresource_kind, ready) (gotk_resource_info{customresource_group=~"source.toolkit.fluxcd.io"})
```

## Mitigation

1. **OCIRepository** of this platform → confirm the registry exists, then
   `make flux-push` followed by `make flux-sync`. This deploys the manifests of
   your checkout, so check out `main` first. For an upstream chart, run
   `flux reconcile source oci <name>`.
2. **HelmRepository** → `flux reconcile source helm <name> -n <ns>`; if the index
   is genuinely gone, the pin must move in git.
3. **HelmChart** → fix the version in the owning `HelmRelease`; do not edit the
   `HelmChart`, which Flux regenerates.

Verify recovery on the object, not on the alert:

```bash
flux get sources all -A --status-selector 'ready!=true'   # should list no source
```

## Escalation

Critical. A red source is upstream of everything. If
[FluxKustomizationNotReady](FluxKustomizationNotReady.md) or
[FluxHelmReleaseNotReady](FluxHelmReleaseNotReady.md) fires with a source or
artifact message, it is downstream noise, not a separate incident. Often neither
fires, because the last artifact still works.

One caveat before escalating: these alerts read `gotk_resource_info` from
**kube-state-metrics**. If KSM itself is down the whole Flux alert group goes
silent rather than red, so a suspiciously quiet GitOps surface during an incident
deserves a `kubectl get kustomization -A` before it is believed.

## Related

- [FluxKustomizationNotReady](FluxKustomizationNotReady.md) — the immediate
  downstream consumer.
- [FluxHelmReleaseNotReady](FluxHelmReleaseNotReady.md) — HelmReleases fail when
  their `HelmChart` or `HelmRepository` cannot resolve.
- [FluxReconciliationFailure](FluxReconciliationFailure.md) — warning-level rule
  covering every Flux kind, including sources.
