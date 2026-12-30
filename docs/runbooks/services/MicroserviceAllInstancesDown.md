---
type: runbook
severity: critical
severity_note: "(page)"
manifest: "[`alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/alerts.yaml)"
verified: "2026-12-30 homelab@d83c9651"
---

# MicroserviceAllInstancesDown

## Meaning
Every instance of a service stopped sending its `go_goroutine_count` heartbeat for 2 minutes.
This is a complete outage, or a broken OTLP path. If several services fire together, check
[OtelMetricsPipelineExportFailures](OtelMetricsPipelineExportFailures.md) and the collector pods first.

## Impact
See alert summary in [alert catalog](../../observability/alerting/alert-catalog.md#microservices-red-metrics).

## Diagnosis
### Possible causes
- Failed deployment (bad image, broken config)
- Shared dependency failure (database down, secret missing)
- Namespace-wide issue (ResourceQuota exhausted, namespace deleted)
- Node failure (all pods scheduled on same node)
- OTLP path broken (collector down, NetworkPolicy), with the service itself healthy

### Investigation
```bash
# APP and NAMESPACE are the alert's app and namespace labels.
# order-worker and checkout-worker run as versioned Deployments under a WorkerDeployment,
# with no HelmRelease: use `kubectl get wd,deploy -n $NAMESPACE` for them.

# Check all pods in namespace
kubectl get pods -n $NAMESPACE

# Check deployment spec
kubectl describe deployment/$APP -n $NAMESPACE

# Check events in namespace
kubectl get events -n $NAMESPACE --sort-by=.metadata.creationTimestamp | tail -20

# Check HelmRelease status
kubectl get helmrelease -n $NAMESPACE
flux get helmrelease -n $NAMESPACE
```

## Mitigation
1. If bad deployment: revert the image pin in Git (`kubernetes/apps/services/$APP.yaml`; workers:
   `kubernetes/apps/order-worker.yaml` or `checkout-worker.yaml`) and let Flux reconcile. Do not use
   `kubectl rollout undo`: Flux applies the pinned version again.
2. If dependency failure: check database alerts (`CNPGClusterOffline`, `CnpgClusterFenced`)
3. If resource issue: check `kubectl describe namespace $NAMESPACE` for quotas

## Escalation
This is a full outage. If not resolved in 15 minutes, escalate to team lead.
