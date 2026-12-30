---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/vmsingle-alerts.yaml`"
metrics: "`vm_free_disk_space_bytes`, `vm_data_size_bytes`"
status: active
verified: "2026-12-30 homelab@d83c9651"
status_note: "fires at 80%, before read-only mode"
dashboard: "VictoriaMetrics → VictoriaMetrics - single-node"
local_stack: present
---

# VMSingleDiskRunsOutOfSpace

## Meaning

VictoriaMetrics data is more than 80% of its own size plus the free disk space, for
30 minutes. Below 100 MB free (`-storage.minFreeDiskSpaceBytes`) it **stops
accepting writes** and switches to read-only. It does not crash, which makes this
easy to miss: dashboards keep answering while nothing new arrives.

The rule compares VictoriaMetrics data with free space. If something else fills the
node, the disk can be almost full while this ratio stays low.

As everywhere on this platform, the disk is a **local-path PV**: a hostPath
directory on the Kind node, no quota, shared with every other pod on that worker.
Growing the PVC is not available (`allowVolumeExpansion` unset).

## Impact

**In read-only mode the monitoring system stops recording.** Every alert on this
platform reads from here, so no new samples means no alerts on anything. vmagent
queues up to 1 GiB and sends it when writes work again. After that limit it drops
the oldest data, and the gap is permanent.

VictoriaLogs, VictoriaTraces and ClickHouse are separate stores. They keep working
unless they share the full node disk.

## Diagnosis

```promql
vm_free_disk_space_bytes{job=~".*vmsingle.*"}
vm_storage_is_read_only                 # 1 = writes are refused now
vm_data_size_bytes
sum(vm_data_size_bytes{type=~"indexdb.*"})   # index, which grows with churn not volume
```

```bash
kubectl exec -n monitoring deploy/vmsingle-victoria-metrics -- df -h /victoria-metrics-data
kubectl get pods -n monitoring -o wide | grep vmsingle    # which node shares this disk
```

Decide which of three it is:

1. **Genuine growth** — series count rising steadily; retention is doing its job
   and the volume simply outgrew the disk.
2. **Churn, not volume** — indexdb growing faster than data. See
   [VMSingleTooHighChurnRate](VMSingleTooHighChurnRate.md).
3. **Not VictoriaMetrics** — the node's filesystem is shared. Something else on
   that worker may be the growth.

## Mitigation

1. Free space on the node. This is the only fast lever.
2. Drop series you do not query. A cardinality audit finds them. This slows the
   growth and does not free space at once.
3. Reduce retention (`retentionPeriod` in the `VMSingle` resource, now `7d`) in
   Git. This deletes history. It is slow: a data part is removed only when all of
   it is outside the retention, during a background merge.
4. Do **not** delete the storage directory or the `VMSingle` resource to reclaim
   space. That is the monitoring history, and `removePvcAfterDelete: true` deletes
   the volume with the resource.

## Escalation

Critical, and escalate on the node. After VictoriaMetrics goes read-only the
platform is flying blind, and every other alert's silence becomes meaningless.

## Related

- [VMSingleDiskRunsOutOfSpaceIn3Days](VMSingleDiskRunsOutOfSpaceIn3Days.md) — the
  forecast that should have fired first.
- [VMSingleTooHighChurnRate](VMSingleTooHighChurnRate.md) — the usual cause of
  index growth.
