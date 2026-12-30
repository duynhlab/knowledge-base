---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/vmsingle-alerts.yaml`"
metrics: "`vm_free_disk_space_bytes` / (ingestion rate × bytes per row), 1-day rates"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "VictoriaMetrics → VictoriaMetrics - single-node"
local_stack: present
---

# VMSingleDiskRunsOutOfSpaceIn3Days

## Meaning

At the ingestion rate of the last day, VictoriaMetrics fills the free disk space
within **3 days**. The rule multiplies the rate of new rows and new series by their
average size on disk. Predictive, not reactive — the point is to give you three days of daylight rather than a
midnight page.

Being a prediction, it is only as good as the window. A one-off ingest spike
(a load test, a cardinality experiment) skews the 1-day rate and produces a
forecast that never arrives. The rule does not see growth from other pods on the
node, and it does not subtract the data that retention deletes. Look at the trend
before acting on the number.

## Impact

None yet. This is the warning that
[VMSingleDiskRunsOutOfSpace](VMSingleDiskRunsOutOfSpace.md) is coming.

## Diagnosis

```promql
# The raw trend of free space, from any cause on the node
predict_linear(vm_free_disk_space_bytes[6h], 3*24*3600) < 0
deriv(vm_free_disk_space_bytes[6h])
vm_free_disk_space_bytes

# Is it data or index -- they have different fixes
vm_data_size_bytes
sum(vm_data_size_bytes{type=~"indexdb.*"})
sum(rate(vm_rows_added_to_storage_total[1d]))
sum(increase(vm_new_timeseries_created_total[24h]))
```

**Caveat on this cluster:** churn readings are inflated for the first day after a
rebuild, because every series is new. A `make down`/`make up` yesterday makes a
24-hour churn number meaningless today.

## Mitigation

Same levers as the critical, with time to choose properly: retention, cardinality
reduction, or node disk. A shorter retention deletes history and frees space slowly. Prefer the cardinality audit — it is the only one that
makes the problem smaller rather than deferring it.

## Escalation

Critical by label, but it is a three-day warning. Treat it as scheduled work
unless `deriv()` says the slope is steepening.

## Related

- [VMSingleDiskRunsOutOfSpace](VMSingleDiskRunsOutOfSpace.md)
- [VMSingleTooHighChurnRate](VMSingleTooHighChurnRate.md)
