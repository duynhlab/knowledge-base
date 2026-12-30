---
type: runbook
severity: critical
category: gitops
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/gitops/flux-alerts.yaml`"
metrics: "`gotk_resource_info{customresource_kind=\"HelmRelease\", ready=\"False\"}` — via **kube-state-metrics**"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Flux web UI (`ui.duynh.me`) · GitOps / Flux → Flux Cluster Stats"
local_stack: "not present — the compose stack runs images directly, no Helm"
---

# FluxHelmReleaseNotReady

## Meaning

A `HelmRelease` has reported `Ready=False` for 5 minutes. Helm releases run
the controllers and most platform components (cert-manager,
CNPG, Envoy Gateway, Temporal, the ClickHouse operator, the VictoriaMetrics
operator, and the `duynh` + `slo` charts per service). Keycloak is a plain
Deployment and not a HelmRelease.

The alert carries `chart_name` and `revision` (the chart version) from the release
history. Both are missing when no install was ever recorded, which
tells an upgrade failure from a first-install failure at a glance. The object's
namespace is in `exported_namespace`; `namespace` is that of kube-state-metrics.

## Impact

Scoped to that release, but the blast radius depends entirely on *which* one. A
failing `duynh` release costs one service; a failing `cert-manager` or `cloudnative-pg`
release costs everything that depends on certificates or databases, and those
failures surface as unrelated-looking alerts elsewhere.

A release that fails **on upgrade** usually leaves the previous revision running,
so the symptom is "changes are not landing". A release that fails **on install**
leaves nothing running at all.

## Diagnosis

### Read the release, then its history

```bash
# Failed and still progressing
flux get helmreleases -A --status-selector 'ready!=true'

kubectl get helmrelease -n <ns> <name> \
  -o jsonpath='{range .status.conditions[*]}{.type}={.status} {.reason}{"\n"}  {.message}{"\n"}{end}'

# Which revisions have been attempted, and which one is live
helm history <release> -n <ns>
flux events -n <ns> --for HelmRelease/<name>
```

### What the reasons mean here

| Reason / message | Cause | Action |
|---|---|---|
| `InstallFailed`, `UpgradeFailed` with a Kubernetes API error | The rendered manifests were rejected | Read the error — a schema mismatch or an admission webhook |
| `timeout` or `context deadline exceeded` | Chart applied; a workload never became ready | Go to the pods, not the chart |
| `SourceNotReady` | Source problem, not release problem | [FluxSourceNotReady](FluxSourceNotReady.md) |
| `DependencyNotReady` | A release in `dependsOn` is not ready | Go to that release |
| `Stalled` with `RetriesExceeded` | Flux gave up after `remediation.retries` | Fix the cause in git, or use `--reset` — retries do not resume on their own |
| `ValuesError` | A `valuesFrom` source is missing or cannot be merged | The Secret or ConfigMap that the release names |

**Kyverno refuses only one thing**: a Pod in the `default` namespace
(`disallow-default-namespace`). The image, resources, probes and pod-security
policies run in `Audit`, so they report and do not block. When Kyverno itself is
down, Pod creation can be refused in most namespaces
([KyvernoControllerDown](../kyverno/KyvernoControllerDown.md)). Check:

```bash
kubectl get events -n <ns> --sort-by=.lastTimestamp | tail -20
```

### PromQL

```promql
# Alert expr
gotk_resource_info{customresource_kind="HelmRelease", ready="False"} == 1

# Group failures by chart, which usually points at one upstream
count by (chart_name, revision, ready) (gotk_resource_info{customresource_kind="HelmRelease"})
```

## Mitigation

1. Fix the cause in git — values, image pin, resources, probes — then
   `make flux-push && make flux-sync`. A new chart version or new values reset the
   retry count.
2. A `Stalled` release will not retry by itself. When the cause was outside the
   release, reset the count. This starts a new install or upgrade:
   ```bash
   flux reconcile helmrelease <name> -n <ns> --with-source --reset
   ```
   Without `--reset`, a release with no retries left stays stalled.
3. Do not `helm upgrade` by hand. Flux owns the release; a manual revision is
   overwritten on the next reconcile and leaves history that disagrees with the
   repository.
4. If a bad upgrade is actively breaking things and the fix is not immediate,
   pinning the previous chart version **in git** is the correct rollback — not
   `helm rollback`.

## Escalation

Critical, but weight it by release. Judge the blast radius before paging:
a controller release (cert-manager, CNPG, Envoy Gateway, Kyverno) is
platform-wide; a single `duynh` release is one service and its own RED alerts will
say so more precisely.

If several releases fail at once, look upstream rather than at each release —
a red `HelmRepository` or `HelmChart` produces exactly that pattern.

## Related

- [FluxSourceNotReady](FluxSourceNotReady.md) — chart or repository failures
  surface here as release failures.
- [FluxKustomizationNotReady](FluxKustomizationNotReady.md) — the Kustomization
  that applies this release can be Ready while the release is not.
- [FluxReconciliationFailure](FluxReconciliationFailure.md) — the warning-level
  rule across every kind.
- [FluxSuspendedResource](FluxSuspendedResource.md) — a suspended release is not
  failing, and does not fire this alert.
