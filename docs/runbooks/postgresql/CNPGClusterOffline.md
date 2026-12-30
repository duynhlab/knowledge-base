---
type: runbook
severity: critical
source: chart
clusters: "`platform-db`, `product-db`"
grafana: CloudNativePG
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterOffline

## Meaning

For **5 minutes**, monitoring has no `cnpg_collector_up` series from any instance
of the cluster. The rule counts series, not values. An instance whose exporter
answers while PostgreSQL is down or fenced keeps its series, so this alert does
**not** fire for it. A missing series means that the pods are gone or that every
scrape fails.

## Impact

Applications cannot reach the database. Total outage for dependent services.
Each acknowledged commit is on the primary and at least one standby, so do not
delete any PVC before you know which instance is the most advanced.

## Diagnosis

> **Start here:** [Emergency recovery](emergency-recovery.md)

### False positive branch

Exporter scrape can fail with HTTP 500 while Postgres is healthy — duplicate
metric labelsets from mis-scoped custom queries (see
[`cnpg/README.md`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/cnpg/README.md)).
Verify pods before declaring outage:

```bash
kubectl get pods -n "$NAMESPACE" -l "cnpg.io/cluster=$CLUSTER" -o wide
kubectl exec -n "$NAMESPACE" "${CLUSTER}-1" -c postgres -- psql -c "SELECT 1;"

# What the exporter answers; a 500 body names the error. Keep the first command
# running and start the second in another terminal.
kubectl port-forward -n "$NAMESPACE" "pod/${CLUSTER}-1" 9187:9187
curl -s -w '\n%{http_code}\n' http://localhost:9187/metrics | tail -n 5
```

### PromQL

```promql
cnpg_collector_up{cnpg_io_cluster="$CLUSTER"}
# 0 = the pod exists but its scrape fails; no series = there is no pod to scrape
up{namespace="$NAMESPACE", cnpg_io_cluster="$CLUSTER"}
```

### kubectl

```bash
kubectl get cluster -n "$NAMESPACE" "$CLUSTER"
kubectl logs -n "$NAMESPACE" "${CLUSTER}-1" -c postgres --tail=100
kubectl logs -n cloudnative-pg -l app.kubernetes.io/name=cloudnative-pg --tail=50
```

## Mitigation

1. Follow [Emergency recovery](emergency-recovery.md)
   decision tree (availability vs integrity).
2. CNPG auto-failover usually recovers single-node loss — watch `kubectl cnpg
   status` if plugin installed.
3. If exporter false positive — fix the query in the ConfigMap
   `<cluster>-monitoring-queries` in Git. The exporter reloads it without a
   restart (label `cnpg.io/reload`).

## Escalation

**P0 incident** — declare IC immediately per emergency recovery playbook.
