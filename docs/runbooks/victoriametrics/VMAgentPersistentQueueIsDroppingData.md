---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/vmagent-alerts.yaml`"
metrics: "`vm_persistentqueue_bytes_dropped_total`"
status: active
verified: "2026-12-30 homelab@d83c9651"
status_note: query queue depth during the incident
dashboard: "VictoriaMetrics → VictoriaMetrics - vmagent"
local_stack: present
---

# VMAgentPersistentQueueIsDroppingData

## Meaning

vmagent's persistent queue is **discarding samples**. The queue exists so that a
VictoriaMetrics outage costs latency rather than data; dropping means that buffer
has been exhausted. vmagent then discards the oldest blocks first. The limit is
1 GiB for each remote-write URL, the default that the VictoriaMetrics operator sets.

This is the end of a chain, never the start. Something downstream has been
refusing writes long enough to fill the buffer.

## Impact

**Permanent gaps in the metric store.** Dropped samples are not retried and
cannot be backfilled. Every dashboard, SLO and alert covering that window is
missing data, and an SLO computed over a gap is quietly wrong rather than
obviously broken.

## Diagnosis

Find the downstream cause first — the queue is reporting, not causing:

```promql
sum(increase(vm_persistentqueue_bytes_dropped_total[5m])) without (path)
vm_persistentqueue_bytes_pending

# Room left: the smaller of (1 GiB - pending) and the free disk space
vm_persistentqueue_free_disk_space_bytes

# Is the destination healthy
up{job=~".*vmsingle.*"}
sum(rate(vmagent_remotewrite_errors_total[5m]))
sum by (status_code) (rate(vmagent_remotewrite_requests_total[5m]))
```

`vmagent_remotewrite_packets_dropped_total` is a different loss. It counts blocks
that the destination rejected with status 400, 409 or 415. It does not count queue drops.

```bash
kubectl logs -n monitoring deploy/vmagent-victoria-metrics --tail=100 | grep -iE 'drop|queue|remote'
```

Three shapes:

1. **Destination down** → [VMServiceDown](VMServiceDown.md).
2. **Destination up but rejecting** → disk full, or ingestion saturated. See
   [VMSingleDiskRunsOutOfSpace](VMSingleDiskRunsOutOfSpace.md),
   [VMConcurrentInsertsHitTheLimit](VMConcurrentInsertsHitTheLimit.md).
3. **Queue disk full** → the queue is an `emptyDir` at
   `/tmp/vmagent-remotewrite-data`, so it uses the disk of the node that runs
   vmagent. Check that node for disk pressure.

## Mitigation

1. Restore the destination. The queue drains on its own once writes succeed.
2. Do not delete the vmagent pod and do not run `rollout restart`. The queue is an
   `emptyDir`: it survives a container restart, but it is lost with the pod.
3. Do not change the `VMAgent` resource before the queue is empty. A changed
   argument or limit replaces the pod and loses the queue. A larger limit
   (`remoteWriteSettings.maxDiskUsagePerURL`) is a change for after the incident.

## Recovery validation

Confirm the drop counter stops increasing, successful writes resume and pending
bytes drain. Verify new samples in the destination and record permanent gaps;
empty queues alone do not prove all samples arrived.

## Escalation

Critical, and the only alert in this group where **the damage is already done**
rather than pending. Record the window that was lost; someone will ask later why
a chart has a hole.

## Related

- [VMAgentPersistentQueueRunsOutOfSpaceIn4Hours](VMAgentPersistentQueueRunsOutOfSpaceIn4Hours.md)
  — the forecast that precedes this.
- [VMServiceDown](VMServiceDown.md)
- [VMSingleDiskRunsOutOfSpace](VMSingleDiskRunsOutOfSpace.md)
