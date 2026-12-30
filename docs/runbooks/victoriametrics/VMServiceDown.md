---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/health-alerts.yaml`"
metrics: "`up{job=~\".*(victoriametrics|vmselect|vminsert|vmstorage|vmagent|vmalert|vmsingle|vmalertmanager|vmauth).*\"} == 0`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "VictoriaMetrics → VictoriaMetrics - single-node · VictoriaMetrics - vmagent · VictoriaMetrics - vmalert"
local_stack: present
---

# VMServiceDown

## Meaning

The scrape of a VictoriaMetrics component fails for 2 minutes. Seven jobs on this
cluster match the rule, and they are **not** equivalent:

| Job | Losing it costs |
|---|---|
| `vmsingle-victoria-metrics` | The metric store — everything |
| `vmagent-victoria-metrics` | Ingestion. Scrapes stop, and the services cannot push metrics |
| `vmalert-victoria-metrics` | **All alert evaluation.** Every alert and recording rule stops |
| `vmalertmanager-victoria-metrics` | Alert delivery; rules still fire into nothing |
| `*-reloader-http` (×3) | Config reload sidecars of vmagent, vmalert and vmalertmanager. Least urgent |

**`vlsingle-victoria-logs` and `vtsingle-victoria-traces` are not covered.** Their
job names do not match the rule, so the log store or the trace store can be down
without this alert. A target that disappears has no `up` series and does not
match either.

## Impact

**The self-referential problem is the point.** If `vmsingle` is down, the alert
about it comes from the system that is down. If `vmalert` is down, no alert fires
at all — including this one. The [Watchdog](../observability/Watchdog.md) alert
always fires, so its absence proves that the pipeline is broken. Alertmanager
routes it to the empty receiver `watchdog-null`, so nobody is notified when it
stops. Look for it in Alertmanager.

## Diagnosis

```bash
kubectl get pods -n monitoring | grep -E 'victoria-(metrics|logs|traces)'
kubectl logs -n monitoring <pod> --previous --tail=50
kubectl describe pod -n monitoring <pod> | tail -30
```

```promql
up{job=~"(vm|vl|vt).*-victoria-(metrics|logs|traces).*"} == 0
count(up{job=~"(vm|vl|vt).*-victoria-(metrics|logs|traces).*"})   # 9 with the log and trace stores
```

Check whether it is the pod or the scrape — a running pod with a
failed scrape can be a network or `VMServiceScrape` problem, not an outage. The
operator creates the `VMServiceScrape` objects.

## Mitigation

1. **OOMKilled** → a common cause; see
   [VMTooHighMemoryUsage](VMTooHighMemoryUsage.md). Restarting without
   addressing memory just repeats it.
2. **Disk full** → [VMSingleDiskRunsOutOfSpace](VMSingleDiskRunsOutOfSpace.md).
3. **CrashLoop with a config error** → check the reloader sidecar and the
   generated config; a bad rule or scrape config stops startup.
4. It is operator-managed (`VMSingle`/`VMAgent`/`VMAlert`/`VMAlertmanager` CRs).
   Fix the CR in git, not the Deployment or StatefulSet.
5. Do **not** delete the `VMSingle` resource to recreate it. It has
   `removePvcAfterDelete: true`, so the volume and the metric history go with it.
6. Do not delete the vmagent pod while `vmsingle` is down. Its queue is an
   `emptyDir` and is lost with the pod.

## Escalation

Critical. Name the component — "VictoriaMetrics is down" is several different
incidents, and `vmalert` being down means you will not be told about any of the
others.

## Related

- [VMTooManyRestarts](VMTooManyRestarts.md) — flapping rather than down.
- [VMTooHighMemoryUsage](VMTooHighMemoryUsage.md) — a common cause.
- [VMAgentPersistentQueueIsDroppingData](VMAgentPersistentQueueIsDroppingData.md)
  — what a long `vmsingle` outage does to ingestion.
