---
type: hub
summary: "Investigate KEDA not scaling a worker, a growing backlog or a failing trigger."
---

# KEDA alert runbooks

Runbooks for KEDA's own health. KEDA sizes both Temporal workers from
task-queue backlog ([ADR-055](../../decisions/adr/ADR-055-keda-worker-autoscaling/)).
What the scaler does to the workers is alerted on the Temporal side
(`TemporalTaskQueueBacklogGrowing`, `TemporalScheduleToStartLatencyHigh`,
[runbooks/temporal/](../temporal/README.md)).

## KEDA not scaling

Check whether the failure affects one trigger or every worker before changing a scaling policy.

| Symptom | Check first | Runbook |
|---|---|---|
| No `ScaledObject` is evaluated; no `keda_*` series arrive | `up` for the operator job, `absent(keda_build_info)` | [KedaOperatorDown](KedaOperatorDown.md) |
| HPAs report `ScalingActive=False` while the operator is healthy | `up` for the metrics-apiserver job: it serves `external.metrics.k8s.io` | [KedaMetricsApiServerDown](KedaMetricsApiServerDown.md) |
| One worker version stops following its backlog; the trigger's fetch fails | `Ready` condition on the `ScaledObject`: it carries the trigger's error text | [KedaScalerErrors](KedaScalerErrors.md) |
| A `ScaledObject` does not reconcile: target gone, HPA rejected or object paused | `scaleTargetRef` against the Deployments that exist | [KedaScaledObjectErrors](KedaScaledObjectErrors.md) |

The operator and the adapter are separate on purpose: the operator publishes
every `keda_*` series while the adapter serves the external metrics API, so the
adapter can die with the operator healthy and scaling still stops. Severity
and status of each alert are in its runbook's frontmatter.

| Quick facts | |
|---|---|
| Alert rules | [`prometheusrules/keda/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/keda/alerts.yaml) |
| Alert catalog | [KEDA autoscaling](../../observability/alerting/alert-catalog.md#keda-autoscaling) |
| Dashboard | Kubernetes → **KEDA — Worker Autoscaling** (as-code, [`duynhlab/grafana-dashboards`](https://github.com/duynhlab/grafana-dashboards) `deploy/dashboards/grafanamanifest-keda.yaml`) |
| Install | [`controllers/keda/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/keda/helmrelease.yaml), wave `keda-local` |
| Scaler templates | [`apps/order-fulfillment-scaler.yaml`](repo:homelab/kubernetes/apps/order-fulfillment-scaler.yaml), [`apps/checkout-abandon-scaler.yaml`](repo:homelab/kubernetes/apps/checkout-abandon-scaler.yaml) |
| Template | [`_TEMPLATE.md`](../../_templates/runbook.md) |

## Domain specifics

- **Metric names** are the ones KEDA 2.21.2 exports. `keda_scaler_detail_errors_total` is the
  per-scaler error counter; `keda_scaler_errors_total` does not exist, and the
  chart's own values example still cites a pre-2.x name. Check
  `label_values(up, job)` before trusting a job regex.
- **The namespace label.** KEDA stamps its own `namespace` (the
  `ScaledObject`'s), so under the operator scrape the target namespace wins and
  KEDA's becomes `exported_namespace` — the label the official KEDA board and
  these rules use. Confirming it on Kind is an ADR-055 audit row; if the live
  series carry `namespace`, change the rules and the board variable together.
- **Nothing here is yours to scale by hand.** The Worker Controller owns each
  version's Deployment, KEDA owns the HPA, and `WorkerResourceTemplate` owns the
  `ScaledObject`. `kubectl scale`, `kubectl delete scaledobject` and editing the
  rendered trigger metadata are all reverted within a reconcile; changes go
  through the template by PR.
- **Diagnosis dialect:** `kubectl describe scaledobject` conditions first (they
  carry the trigger's error text), then the operator log, then PromQL for how
  long and how wide.
- **Local-stack:** none of these alerts exist on the compose stack — it runs no
  KEDA — so every runbook carries the same "not present" row.
