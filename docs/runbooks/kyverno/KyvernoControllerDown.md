---
type: runbook
severity: critical
category: availability
source: "[`kyverno/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/kyverno/alerts.yaml)"
metrics: "`up{job=~\"kyverno-.*-metrics|kyverno-svc-metrics\"}`, `kyverno_info` — from the chart's per-controller ServiceMonitors ([`kyverno/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/kyverno/helmrelease.yaml))"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "GitOps → Kyverno Metrics"
local_stack: "not present — no Kubernetes admission layer in the compose stack"
---

# KyvernoControllerDown

## Meaning

One of Kyverno's four controllers has been unreachable for 5 minutes, or the
whole `kyverno_*` scrape is absent. The `absent(kyverno_info)` half is not
redundant: it is the only thing that catches the scrape **disappearing**, which
is a real regression mode here. Until 2026-08-21 this repo set
`metricsService` / `serviceMonitor` at the **top level** of the Kyverno values,
where the chart has no such keys — Helm accepted them, ignored them, and the
cluster ran with zero ServiceMonitors while the manifest read as if metrics were
solved. `up == 0` cannot see a target that was never created.

Four jobs exist, one per controller: `kyverno-svc-metrics` (admission),
`kyverno-background-controller-metrics`, `kyverno-cleanup-controller-metrics`,
`kyverno-reports-controller-metrics`. Which one is down changes the impact
completely — read `{{ $labels.job }}` first.

## Impact

Depends on the controller:

- **Admission** (`kyverno-svc-metrics`) is the serious one.
  `disallow-default-namespace` runs `validationActions: [Deny]` with
  `failurePolicy: Fail`, so a dead admission webhook does not merely stop
  policing — the API server **refuses** to create Pods.
  Only `kube-system` and `kyverno` are outside the webhook, so Kyverno and the
  control plane can restart. Every other namespace is affected, and that includes
  `flux-system`, `cert-manager` and `external-secrets-system`. The
  `config.resourceFilters` list does not help here: Kyverno applies it itself after
  it receives the request, so it does nothing when Kyverno is dead. Running Pods
  are not touched, but a Pod that is evicted or restarted by a rollout does not
  come back.
- **Background** — generating policies stop reconciling, so
  `default-deny-networkpolicy` will not seed NetworkPolicies into new
  namespaces. Silent until someone creates a namespace.
- **Reports** — the background scan runs here, so PolicyReports go stale. Audit findings simply stop updating,
  which looks exactly like compliance.
- **Cleanup** — `cleanup-completed-pods` stops, so finished Pods accumulate.

## Diagnosis

### PromQL

```promql
up{job=~"kyverno-.*-metrics|kyverno-svc-metrics"} == 0 or absent(kyverno_info)

# Which controllers are scraped at all — should be 4
count(up{job=~"kyverno-.*-metrics|kyverno-svc-metrics"})

# Is it the pod or the scrape? kyverno_info carries the version per job
count by (job) (kyverno_info)
```

If `count(up{...})` is **less than 4**, suspect the scrape objects before the
pods.

### Grafana

- **GitOps → Kyverno Metrics** — the chart-provisioned board; the admission panels go
  flat rather than red when the controller is gone.

### kubectl / logs

```bash
kubectl -n kyverno get pods
kubectl -n kyverno get svc | grep metrics          # four -metrics Services, :8000
kubectl -n kyverno get servicemonitor              # four, one per controller
kubectl get vmservicescrape -n kyverno             # the converted form VMAgent reads

# If the Services and ServiceMonitors exist but no series arrive, the scrape is
# failing rather than missing:
kubectl -n monitoring port-forward svc/vmagent-victoria-metrics 18429:8429 &
sleep 2
curl -s localhost:18429/api/v1/targets | jq '.data.activeTargets[]
  | select(.labels.job | test("kyverno")) | {job: .labels.job, health, lastError}'
kill %1

# Which webhooks refuse requests, and for which namespaces
kubectl get validatingwebhookconfiguration -o json | jq '.items[]
  | select(.metadata.name | test("kyverno")) | .webhooks[]
  | {name, failurePolicy, namespaceSelector}'

# For another controller use background-controller, cleanup-controller or reports-controller
kubectl -n kyverno logs -l app.kubernetes.io/component=admission-controller --tail=100
kubectl -n kyverno describe pod -l app.kubernetes.io/component=admission-controller | tail -30
```

### VictoriaLogs / traces

```logsql
_time:30m {namespace="kyverno"} _msg:~"ERR|error" | limit 50
```

## Mitigation

1. **Confirm whether admission is actually being refused** before touching
   anything — a background/reports/cleanup outage needs no urgency:
   ```bash
   kubectl -n kyverno get pods
   # Passes through the webhook, creates nothing
   kubectl run kyverno-probe --image=nginx:1.29-alpine -n product --dry-run=server
   ```
   An error with `failed calling webhook` means that admission is refused.
2. If a controller is `CrashLoopBackOff`, read why. During the 2026-08-21 disk
   incident the webhook was **healthy** and merely slow — the symptom was
   `context deadline exceeded` on the API server side, not a dead pod. Check
   node disk and `DiskPressure` before blaming Kyverno.
3. If a Deployment or Service of the chart was deleted, let
   Flux install the release again:
   `flux reconcile helmrelease kyverno -n kyverno --force`. This runs a Helm
   upgrade. Reconciling only the Kustomization `controllers-local` does not do it,
   because the HelmRelease object itself did not change.
4. If the scrape is missing rather than the pod, check the values nesting —
   `serviceMonitor` belongs under each of the four controllers, never at the top
   level. This must not print `null`:
   ```bash
   yq '.spec.values.admissionController.serviceMonitor' \
     kubernetes/infra/controllers/kyverno/helmrelease.yaml
   ```

**Do not** delete the `MutatingWebhookConfiguration` or
`ValidatingWebhookConfiguration` to "unblock" an apply. The other runbooks say
the same thing ([`KubeAPIServerHighLatency`](../kubernetes/KubeAPIServerHighLatency.md)):
it removes the guardrail cluster-wide, Kyverno (not Flux) creates it again when it
is back, and whatever landed in the gap is unpoliced.

## Escalation

**Page** when the job is `kyverno-svc-metrics` and applies are being refused —
that is an admission outage on the write path. **Ticket** for background,
reports or cleanup, and for a missing scrape with healthy pods (no signal is
not an outage, but it is how outages get missed).

If `KubeAPIServerHighLatency` or a disk alert co-fires, Kyverno is the
**symptom**: fix the platform first. That ordering is not theoretical — it is
exactly what happened on 2026-08-21.

## Related

```bash
git log --oneline -5 -- kubernetes/infra/controllers/kyverno/helmrelease.yaml
```

- [KyvernoAdmissionLatencyHigh](./KyvernoAdmissionLatencyHigh.md) — the slow
  form of this failure, and the one that actually happened.
- [KyvernoAdmissionDenying](./KyvernoAdmissionDenying.md) — the webhook is up
  and refusing on purpose.
