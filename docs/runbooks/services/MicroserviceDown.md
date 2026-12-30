---
type: runbook
severity: critical
manifest: "[`alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/alerts.yaml)"
verified: "2026-12-30 homelab@d83c9651"
---

# MicroserviceDown

## Meaning
A previously seen `go_goroutine_count` heartbeat disappears while the pod
**still exists** (`kube_pod_info` join) and stays that way for 2 minutes. The
apps push OTLP (SDK -> otel-collector -> vmagent), so there is no scraped `up`
series. VictoriaMetrics staleness adds about 5 minutes before the 2-minute hold
begins, making effective detection roughly 5-7 minutes (accepted in RFC-0014
D-4).

A pod that vanished **because it was deleted** — rollout, scale-down, eviction
with replacement — does not fire this alert (the join filters it; that was pure
noise on every deploy). A pod that exists but stopped reporting is the
pathology: crash-looping, wedged, OOM-stuck, or its OTLP path broken. If
kube-state-metrics itself dies, this alert goes blind — that is what
`KubeStateMetricsAbsent` pages for.

## Impact
See alert summary in [alert catalog](../../observability/alerting/alert-catalog.md#microservices-red-metrics).

## Diagnosis
### Possible causes
- Pod crash-looping or wedged (OOM-stuck, deadlocked, panic loop) while the object still exists
- NetworkPolicy or collector outage breaking the OTLP push path for one pod (SDK -> otel-collector -> vmagent)
- (No longer a cause: deployment rollouts — replaced pods are filtered by the `kube_pod_info` join)

### Investigation
```bash
# Check pod status
kubectl get pods -n $NAMESPACE -l app.kubernetes.io/name=$APP

# Check events
kubectl describe pod -n $NAMESPACE $POD_NAME

# Check recent logs
kubectl logs -n $NAMESPACE -l app.kubernetes.io/name=$APP --tail=100

# Check if deployment rollout in progress
# (order-worker, checkout-worker: kubectl get wd -n $NAMESPACE)
kubectl rollout status deployment/$APP -n $NAMESPACE
```

```promql
# Verify: which pods stopped emitting metrics? (heartbeat absence, D-4)
count by (app, namespace, k8s_pod_name) (last_over_time(go_goroutine_count{app="$APP"}[15m]))
  unless count by (app, namespace, k8s_pod_name) (go_goroutine_count{app="$APP"})

# Check restart history
# (exported_*: the plain namespace and pod labels are kube-state-metrics' own)
increase(kube_pod_container_status_restarts_total{exported_namespace="$NAMESPACE", exported_pod="$POD_NAME"}[1h])
```

## Mitigation
1. If rollout in progress: wait for completion, monitor new pods
2. If OOMKilled: check Pyroscope heap profiles, then raise the memory limit in Git. Flux reverts a change made on the cluster
3. If CrashLoopBackOff: check application logs for startup errors
4. If the pod is healthy: check that it can reach the collector, `otel-collector-opentelemetry-collector.monitoring:4318`
