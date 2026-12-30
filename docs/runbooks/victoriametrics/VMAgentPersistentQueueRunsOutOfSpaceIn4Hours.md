---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/vmagent-alerts.yaml`"
metrics: "`vm_persistentqueue_free_disk_space_bytes` / `deriv(vm_persistentqueue_bytes_pending[1m])`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "VictoriaMetrics → VictoriaMetrics - vmagent"
local_stack: present
---

# VMAgentPersistentQueueRunsOutOfSpaceIn4Hours

## Meaning

At the current fill rate the persistent queue is full within **4 hours** — after
which vmagent starts dropping
([VMAgentPersistentQueueIsDroppingData](VMAgentPersistentQueueIsDroppingData.md)).

A filling queue means remote write is failing or too slow. The queue is doing its
job; the clock is the alert. The queue limit is 1 GiB for each remote-write URL.
The rule divides the room left by the current fill rate.

## Impact

No samples are lost yet. The queued samples are not in the store, so dashboards and
alert rules read old or missing data until the queue drains.

The queue metrics go through the same queue. If `vmsingle` is down, this alert
cannot be evaluated. Do not read its silence as a healthy queue.

## Diagnosis

```promql
vm_persistentqueue_bytes_pending
vm_persistentqueue_free_disk_space_bytes          # room left: 1 GiB limit or free disk
deriv(vm_persistentqueue_bytes_pending[1m])       # fill rate in bytes per second
sum(rate(vmagent_remotewrite_errors_total[5m]))
sum(rate(vmagent_remotewrite_duration_seconds_count[5m]))
```

Why is remote write not keeping up? Usually one of:

- the destination is erroring →
  [VMAgentTooManyRemoteWriteErrors](VMAgentTooManyRemoteWriteErrors.md)
- the destination is slow → [VMConcurrentInsertsHitTheLimit](VMConcurrentInsertsHitTheLimit.md)
- the connection is saturated →
  [VMAgentRemoteWriteConnectionIsSaturated](VMAgentRemoteWriteConnectionIsSaturated.md)

## Mitigation

Fix the write path. Nothing about vmagent itself needs changing — it is buffering
correctly.

If the destination cannot be restored inside the window, reducing what is scraped
buys time by lowering the fill rate. That is a deliberate trade, and it is better
than an uncontrolled drop. Do it with a change to a scrape object (a ServiceMonitor
or PodMonitor) in Git, because vmagent reloads those without a restart. Do not
delete the vmagent pod or change the `VMAgent` resource: the queue is an
`emptyDir` and is lost with the pod.

## Escalation

Critical, with a 4-hour fuse. Escalate on the destination.

## Related

- [VMAgentPersistentQueueIsDroppingData](VMAgentPersistentQueueIsDroppingData.md)
- [VMAgentPersistentQueueRunsOutOfSpaceIn12Hours](VMAgentPersistentQueueRunsOutOfSpaceIn12Hours.md)
- [VMAgentTooManyRemoteWriteErrors](VMAgentTooManyRemoteWriteErrors.md)
