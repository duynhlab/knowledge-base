---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/health-alerts.yaml`"
metrics: "`increase(vm_missing_tsids_for_metric_id_total[5m]) > 0`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "VictoriaMetrics → VictoriaMetrics - single-node · VictoriaMetrics - vmagent · VictoriaMetrics - vmalert"
local_stack: present
---

# VMTooManyTSIDMisses

## Meaning

VictoriaMetrics cannot resolve a metric ID to its series identifier. This is **not**
a cache miss — that is
[VMSingleTooHighSlowInsertsRate](VMSingleTooHighSlowInsertsRate.md). A TSID miss
means the index and the data disagree: the data references a series the index
cannot describe.

After an unclean shutdown (a crash, an OOM kill, a power loss) this is expected and
stops without action. VictoriaMetrics deletes the broken metric ID and registers
the series again at its next sample. Misses that continue without such an event
point to a damaged index.

## Impact

Queries can silently return **incomplete results** — samples exist on disk but
cannot be found through the index. That is worse than an error, because nothing
looks wrong: a dashboard renders a line with a gap and no one is told.

## Diagnosis

```promql
sum(rate(vm_missing_tsids_for_metric_id_total[5m]))
sum(vm_rows{type=~"indexdb.*"})
changes(process_start_time_seconds{job="vmsingle-victoria-metrics"}[1d])   # recent restarts
```

```bash
kubectl logs -n monitoring deploy/vmsingle-victoria-metrics --tail=200 | grep -iE 'tsid|index|corrupt'
```

Correlate with the past: an unclean shutdown, an OOMKill mid-merge, or a disk-full
event are the usual precursors. Check whether
[VMTooManyRestarts](VMTooManyRestarts.md) or
[VMSingleDiskRunsOutOfSpace](VMSingleDiskRunsOutOfSpace.md) fired recently.

## Mitigation

1. Read the logs first.
2. If an unclean shutdown came before the alert, wait and confirm that the counter
   stops. A restart does not repair the index on disk.
3. Persistent misses point at on-disk index damage. That is a data-integrity
   conversation, not a restart: capture the logs before doing anything
   destructive.
4. On this platform the store is **not replicated** (single `vmsingle`), so there
   is no healthy copy to fail over to. Do not delete the `VMSingle` resource:
   `removePvcAfterDelete: true` deletes its volume.

## Escalation

Critical. Escalate with the log excerpt — silent incomplete query results are the
kind of failure that erodes trust in every dashboard afterwards.

## Related

- [VMTooManyRestarts](VMTooManyRestarts.md)
- [VMSingleDiskRunsOutOfSpace](VMSingleDiskRunsOutOfSpace.md)
