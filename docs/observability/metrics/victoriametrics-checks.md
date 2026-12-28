---
type: how-to
summary: "Check the operator, the CRDs, the scrape targets and the alerting rules, query a metric, and fix the known errors of the VictoriaMetrics stack."
verified: "2026-12-28 homelab@958176b6"
---

# Check the VictoriaMetrics operator stack

Check that the operator, its custom resources, the scrape targets and the alerting rules are in place, then query a metric. This page is for someone who operates the stack. How the stack works and what is deployed is in [VictoriaMetrics operator stack](victoriametrics.md).

## Steps

### Check operator status

```bash
# VM Operator pod
kubectl get pods -n monitoring -l app.kubernetes.io/name=victoria-metrics-operator

# All VM custom resources
kubectl get vmsingles,vmagents,vmalerts,vmalertmanagers,vlsingles,vtsingles -n monitoring

# Auto-converted resources (created by VM Operator from Prometheus CRDs)
kubectl get vmservicescrapes -A
kubectl get vmpodscrapes -A
kubectl get vmrules -A
```

### Check Prometheus CRDs

```bash
# Verify Prometheus CRDs are registered
kubectl api-resources --api-group=monitoring.coreos.com

# List all Prometheus resources
kubectl get servicemonitors -A
kubectl get podmonitors -A
kubectl get prometheusrules -A
```

### Check scrape targets

```bash
# Port-forward to VMAgent and open targets UI
kubectl port-forward -n monitoring svc/vmagent-victoria-metrics 8429:8429
# Open http://localhost:8429/targets
```

### Check alerting rules

```bash
# Port-forward to VMAlert and open rules UI
kubectl port-forward -n monitoring svc/vmalert-victoria-metrics 8080:8080
# Open http://localhost:8080/vmalert/groups
```

## Quick access

Every UI is an HTTPRoute on the edge; `make hosts` maps the names (fallback
port-forwards: [setup.md § Prerequisites](../../platform/setup.md#before-you-start)).

| Component | URL |
|-----------|-----|
| Grafana | https://grafana.duynh.me |
| VictoriaMetrics VMUI | https://vmui.duynh.me |
| VictoriaLogs | https://logs.duynh.me (query/ops: [VictoriaLogs](../logging/victorialogs.md)) |
| VictoriaTraces | https://victoriatraces.duynh.me (Jaeger query API under `/select/jaeger`) |

## Verify

### Query metrics

```bash
# Port-forward to VMSingle
kubectl port-forward -n monitoring svc/vmsingle-victoria-metrics 8428:8428

# Open VMUI (built-in query UI)
# http://localhost:8428/vmui

# Query via curl
curl -s 'http://localhost:8428/api/v1/query' \
  --data-urlencode 'query=go_goroutine_count{app!=""}' | jq .   # app liveness: OTLP push has no up{}
```

The query reads the heartbeat that replaces `up` for the services
([Availability: the heartbeat, not `up`](metrics-apps.md#availability-the-heartbeat-not-up)).

Log queries and VLSingle verification: [VictoriaLogs § Verification](../logging/victorialogs.md#verification).

## Troubleshooting

### "no matches for kind ServiceMonitor"

**Symptom**: A HelmRelease (e.g., Valkey) fails with:

```text
no matches for kind "ServiceMonitor" in version "monitoring.coreos.com/v1"
ensure CRDs are installed first
```

**Cause**: The `prometheus-operator-crds` chart is not installed or not yet ready.

**Fix**: Verify the CRDs HelmRelease:

```bash
kubectl get helmrelease -n monitoring prometheus-operator-crds
kubectl api-resources --api-group=monitoring.coreos.com
```

### "dependency victoria-metrics-operator is not ready"

**Symptom**: HelmReleases (Sloth, OTel Collector, Vector) are stuck waiting.

**Cause**: The VM Operator HelmRelease is still installing or failed.

**Fix**: Check the operator status:

```bash
kubectl get helmrelease -n monitoring victoria-metrics-operator
kubectl get pods -n monitoring -l app.kubernetes.io/name=victoria-metrics-operator
kubectl logs -n monitoring -l app.kubernetes.io/name=victoria-metrics-operator
```

### Auto-converted resources not appearing

**Symptom**: You created a `ServiceMonitor` but no `VMServiceScrape` was auto-created.

**Cause**: The VM Operator converter might be disabled or the operator hasn't reconciled yet.

**Fix**:

```bash
# Check operator logs for conversion activity
kubectl logs -n monitoring -l app.kubernetes.io/name=victoria-metrics-operator | grep -i convert

# Verify converter is enabled (when it is off, VM_ENABLEDPROMETHEUSCONVERTER_* are "false")
kubectl get deployment -n monitoring -l app.kubernetes.io/name=victoria-metrics-operator \
  -o jsonpath='{.items[0].spec.template.spec.containers[0].env}' | jq .
```

### VMAgent not scraping targets

**Symptom**: Metrics are missing in Grafana.

**Fix**: Check VMAgent targets UI:

```bash
kubectl port-forward -n monitoring svc/vmagent-victoria-metrics 8429:8429
# Open http://localhost:8429/targets to see discovered targets and errors
```

### controllers-local stuck in "Reconciliation in progress"

**Symptom**: The Flux `controllers-local` Kustomization never becomes Ready.

**Cause**: The Kustomization waits for every object that it applies, and one of them is not ready. It is usually a HelmRelease:

```bash
flux get helmreleases -A
kubectl get helmreleases -A -o wide
```

## Related

- [VictoriaMetrics operator stack](victoriametrics.md): the architecture, the two CRD sets and the deployed components.
- [VictoriaLogs (logging)](../logging/victorialogs.md): log queries and VLSingle.
- [Platform setup](../../platform/setup.md): the port-forwards to use without the edge.
