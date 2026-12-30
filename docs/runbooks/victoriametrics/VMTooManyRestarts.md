---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/health-alerts.yaml`"
metrics: "`changes(process_start_time_seconds{...}[15m]) > 2`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "VictoriaMetrics → VictoriaMetrics - single-node · VictoriaMetrics - vmagent · VictoriaMetrics - vmalert"
local_stack: present
---

# VMTooManyRestarts

## Meaning

A VictoriaMetrics component has restarted more than twice in 15 minutes. The rule
uses `process_start_time_seconds` rather than the Kubernetes restart count, so it
sees every container restart inside one pod. A replaced pod has a new `instance`
label and starts a new series, so the rule does not count pod replacements.

The rule matches the jobs of vmsingle, vmagent, vmalert and vmalertmanager. The
VictoriaLogs and VictoriaTraces stores are not covered.

There is no `for:` on this rule: the `changes()` window is the dampening.

## Impact

A crash loses in-flight state. For `vmagent` that is unflushed buffers. Its disk
queue survives a container restart. For `vmsingle` it is the newest samples in
memory and the caches, so the first minutes after a crash are slow
([VMSingleTooHighSlowInsertsRate](VMSingleTooHighSlowInsertsRate.md)). A
crashlooping component is effectively down while appearing to run.

## Diagnosis

```bash
kubectl get pods -n monitoring | grep -E 'vmsingle|vmagent|vmalert'   # vmalert also matches vmalertmanager
kubectl describe pod -n monitoring <pod> | grep -A8 'Last State'
kubectl logs -n monitoring <pod> --previous --tail=80
kubectl logs -n monitoring <pod> -c config-reloader --tail=80   # not in the vmsingle pod
```

The exit reason separates the three cases that matter:

| Reason | Cause |
|---|---|
| `OOMKilled` | Memory — [VMTooHighMemoryUsage](VMTooHighMemoryUsage.md) |
| `Error` + config message | A bad rule or scrape config; the reloader sidecar log says which |
| `Error` + panic | Genuine bug; capture the stack before restarting again |

## Mitigation

Fix the reason, not the restart. Raising the memory limit is right for
`OOMKilled` and wrong for everything else. Config errors are fixed in the CR in
git — the operator regenerates the config, so an edit to its
Secret or ConfigMap is reverted.

## Escalation

Critical. A flapping `vmalert` means alert evaluation is intermittent, which is
worse than it being cleanly down, because the gaps are invisible.

## Related

- [VMServiceDown](VMServiceDown.md)
- [VMTooHighMemoryUsage](VMTooHighMemoryUsage.md)
