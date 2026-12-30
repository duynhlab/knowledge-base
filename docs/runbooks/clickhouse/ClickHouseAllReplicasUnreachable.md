---
type: runbook
severity: critical
category: observability
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/observability/clickhouse-alerts.yaml`"
metrics: "`chi_clickhouse_metric_fetch_errors` — the **Altinity metrics-exporter's** view, 3 hostnames × 7 `fetch_type` = 21 series"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "ClickHouse → Server engine · ClickHouse → Overview"
local_stack: "present under the same name — compose has one node, so `up{job=\"clickhouse\"} == 0` is both \"all replicas\" and \"the server\"; no operator, no exporter"
---

# ClickHouseAllReplicasUnreachable

## Meaning

Every replica is failing the exporter's fetch:

```promql
count(max by (hostname) (chi_clickhouse_metric_fetch_errors) > 0)
  / count(count by (hostname) (chi_clickhouse_metric_fetch_errors)) == 1
```

`max by (hostname)` collapses the 7 fetch types per host, so the ratio is
failing-hosts over total-hosts and `== 1` means all three. This alert exists
because at 1×1 a single unreachable host *was* the store being down; with three
replicas one host is a degraded member ([ClickHouseReplicaUnreachable](ClickHouseReplicaUnreachable.md))
and only all-three is an outage.

**Read "unreachable" precisely.** The metric is the exporter's failure to query
`system.*` on a host — `fetch_type` takes `system_replicas`, `table_sizes`, `system_parts`,
`system_disks`, `system_metrics`, `system_mutations`, `system_detached_parts`.
A replica can be accepting inserts while the exporter cannot query it, and the
reverse. Confirm against the pods before declaring an outage.

**Missing pods do fire this alert.** The exporter queries every host that the CHI
resource declares, so a deleted pod gives a fetch error. The alert is silent when
the exporter itself is down ([ClickHouseOperatorDown](ClickHouseOperatorDown.md))
or when the CHI resource is deleted. `ClickHouseServerNotScraped` watches the
servers' own scrape and covers their absence. To see the pods:

```bash
kubectl get pods -n monitoring -l clickhouse.altinity.com/chi=clickhouse
```

## Impact

The OLAP store is unavailable for both reads and writes:

- Grafana's ClickHouse datasource fails — the ClickHouse dashboards and any
  `trace_id` JOIN go blank.
- The OTel Collector's clickhouse exporter backpressures; its `sending_queue` and
  `retry_on_failure` absorb the outage for a while, then drop.
- **The edge access log is ClickHouse-only** (ADR-061). Unlike application logs
  and traces, it has no VictoriaLogs/VictoriaTraces copy — what is dropped here
  is gone.

Everything else keeps running. VictoriaMetrics, VictoriaLogs and VictoriaTraces
are independent sinks.

## Diagnosis

```bash
# Are the pods there at all
kubectl get pods -n monitoring -l clickhouse.altinity.com/chi=clickhouse -o wide

# The CHI's own view
kubectl get chi -n monitoring clickhouse

# Can the server answer directly, bypassing the exporter
CH_USER="$(kubectl -n monitoring get secret clickhouse-credentials \
  -o jsonpath='{.data.username}' | base64 -d)"
for i in 0 1 2; do
  kubectl exec -it -n monitoring chi-clickhouse-otel-0-$i-0 -c clickhouse -- \
    clickhouse-client --user="$CH_USER" --ask-password --query "SELECT 1" \
    && echo "  0-$i OK"
done
```

If `SELECT 1` succeeds on all three, the servers are fine and the **exporter** is
the problem — check the `metrics-exporter` container in the operator pod
(`kubectl logs -n monitoring deploy/clickhouse-operator-altinity-clickhouse-operator -c metrics-exporter --tail=100`), and treat this as a monitoring failure
rather than a store outage.

### PromQL

```promql
# Alert expr
count(max by (hostname) (chi_clickhouse_metric_fetch_errors) > 0) / count(count by (hostname) (chi_clickhouse_metric_fetch_errors)) == 1

# Which hosts and which fetch types
max by (hostname, fetch_type) (chi_clickhouse_metric_fetch_errors) > 0
```

## Mitigation

1. **Pods missing** → each StatefulSet recreates its own pod. Read the pod events
   with `kubectl describe` if one stays Pending. If a StatefulSet is missing, only
   the operator recreates it: check
   [ClickHouseOperatorDown](ClickHouseOperatorDown.md).
2. **Pods up, `SELECT 1` fails** → read the server logs. Keeper alone does not
   make `SELECT 1` fail, but it stops writes. See [ClickHouseKeeperNoLeader](ClickHouseKeeperNoLeader.md)
   — a replica that loses its Keeper session refuses writes.
3. **Pods up, `SELECT 1` works** → the exporter is the fault, not the store.
   A restart of the operator pod restarts the exporter. The operator then also
   reconciles the CHI, so do it when the servers are healthy.
4. Do **not** drop and recreate the `otel` database as a reflex. Schema is owned
   by the `clickhouse-schema` Job. A drop deletes the data, and the edge access log
   has no other copy.

## Escalation

Critical. Escalate on it, but check the three `SELECT 1` results first: an
exporter fault and a store outage look identical here and have completely
different urgency. Say which one you found.

## Related

- [ClickHouseReplicaUnreachable](ClickHouseReplicaUnreachable.md) — the
  warning-level one-of-three case this escalates from.
- [ClickHouseOperatorDown](ClickHouseOperatorDown.md) — the exporter lives with
  the operator; if it is down, this alert is silent.
- [ClickHouseKeeperNoLeader](ClickHouseKeeperNoLeader.md),
  [ClickHouseReadonlyReplica](ClickHouseReadonlyReplica.md) — the Keeper-side
  causes.
