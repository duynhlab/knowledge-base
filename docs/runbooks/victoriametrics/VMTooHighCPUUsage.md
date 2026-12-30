---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/health-alerts.yaml`"
metrics: "`rate(process_cpu_seconds_total[5m]) / process_cpu_cores_available > 0.9`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "VictoriaMetrics → VictoriaMetrics - single-node · VictoriaMetrics - vmagent · VictoriaMetrics - vmalert"
local_stack: present
---

# VMTooHighCPUUsage

## Meaning

A VictoriaMetrics component uses more than 90% of its CPU for 5 minutes. Its CPU is
the container limit, or all node cores when there is no limit (vmagent). The
VictoriaLogs and VictoriaTraces stores export the same metrics, so read the `job`
label. Unlike memory, this
rarely kills the process — it makes it slow, which is harder to notice and
degrades everything reading from it.

## Impact

Queries slow down, which means **dashboards and `vmalert` rule evaluation** slow
down together. A `vmalert` that cannot finish its iteration inside the interval
starts missing them
([VMAlertTooManyMissedIterations](VMAlertTooManyMissedIterations.md)) — alerts
evaluated late, or not at all.

## Diagnosis

Separate ingestion cost from query cost — they have different fixes:

```promql
rate(process_cpu_seconds_total[5m]) / process_cpu_cores_available

# Query side
sum(rate(vm_http_requests_total{path=~"/api/v1/query.*"}[5m]))
vm_request_duration_seconds{quantile="0.99", path=~"/api/v1/query.*"}   # a summary, not a histogram

# Ingest side
sum(rate(vm_rows_inserted_total[5m]))
sum(rate(vm_slow_row_inserts_total[5m])) / sum(rate(vm_rows_inserted_total[5m]))
```

A heavy dashboard is a common cause and an easy one to confirm: check whether the
spike aligns with someone opening a board with a wide time range.

## Mitigation

1. **Query-driven** → the expensive query is the fix, not more CPU. Look for
   unbounded time ranges and high-cardinality `sum by`.
2. **Ingest-driven with high slow-insert ratio** → this is really a churn or
   memory problem; see [VMTooHighMemoryUsage](VMTooHighMemoryUsage.md).
3. **Genuinely undersized** → raise the CPU limit in the resource in Git. The
   operator replaces the pod. For vmagent that loses the queued samples, so wait
   for an empty queue. The Kind node's cores are shared.

## Escalation

Critical. Escalate if `vmalert` is missing iterations — that is alert coverage
quietly degrading.

## Related

- [VMTooHighQueryLoad](VMTooHighQueryLoad.md)
- [VMAlertTooManyMissedIterations](VMAlertTooManyMissedIterations.md)
- [VMTooHighMemoryUsage](VMTooHighMemoryUsage.md)
