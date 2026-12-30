---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/victoriametrics/health-alerts.yaml`"
metrics: "`process_max_fds - process_open_fds < 100`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "VictoriaMetrics → VictoriaMetrics - single-node · VictoriaMetrics - vmagent · VictoriaMetrics - vmalert"
local_stack: present
---

# VMProcessNearFDLimits

## Meaning

A process has fewer than 100 free file descriptors for 5 minutes. The rule has no
`job` filter, so it covers every scraped process that exports these metrics, not
only VictoriaMetrics. Read the `job` label first. VictoriaMetrics uses descriptors for two very different things — **data part files** and **network
connections** — and which one is growing decides the fix.

## Impact

Hitting the limit is abrupt and total: new connections are refused and new part
files cannot be created, so both querying and ingestion fail at once. Unlike
memory pressure there is no gradual degradation to warn you.

## Diagnosis

```promql
bottomk(10, process_max_fds - process_open_fds)   # which process, and what is left
process_open_fds{job=~"(vm|vl|vt).*"}
vm_parts{type!~".*/inmemory"}            # part files -- storage side of vmsingle
vm_tcplistener_conns                     # connections -- network side
```

```bash
# For vmsingle. Use the workload from the job label for another process.
kubectl exec -n monitoring deploy/vmsingle-victoria-metrics -- sh -c 'ls /proc/1/fd | wc -l'
kubectl exec -n monitoring deploy/vmsingle-victoria-metrics -- grep -i 'open files' /proc/1/limits
```

Many part files usually means merges are not keeping up. Many connections usually
means a client is not reusing them.

## Mitigation

1. **Part files growing** → merge pressure; often downstream of churn.
2. **Connections growing** → find the client. A misbehaving scraper or a dashboard
   opening a connection per panel refresh will do it.
3. Raising the `nofile` ulimit is legitimate for a genuinely large deployment and
   a band-aid otherwise. A pod spec has no field for it: the limit comes from the
   container runtime on the node.

## Escalation

Critical — the failure mode is a cliff, not a slope.

## Related

- [VMServiceDown](VMServiceDown.md)
- [VMSingleTooHighChurnRate](VMSingleTooHighChurnRate.md)
