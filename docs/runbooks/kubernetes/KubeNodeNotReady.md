---
type: runbook
severity: critical
category: nodes
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/node-alerts.yaml`"
metrics: "`kube_node_status_condition` (kube-state-metrics)"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Kubernetes → Kubernetes Cluster Overview"
local_stack: "not present — no Kubernetes in the compose stack"
---

# KubeNodeNotReady

## Meaning

The node's Ready condition has been `False` or `Unknown` for 5 minutes. The
kubelet has stopped heartbeating healthily — after the eviction timeout (5
minutes by default) the control plane starts to evict that node's pods.

## Impact

Pods get evicted and stateful workloads are disrupted: everything scheduled on
this node is rescheduled (if capacity exists elsewhere) or lost from the
serving pool. A pod with a local-path volume cannot move: its volume is on that
node, so it stays `Pending` until the node is back.

The Kind cluster has four nodes: `homelab-control-plane`, `homelab-worker`,
`homelab-worker2` and `homelab-worker3`. The control-plane node also runs the API
server, etcd and the Envoy edge proxies, so its loss takes the whole platform
down.

## Diagnosis

### kubectl / logs

```bash
kubectl get nodes
kubectl describe node "$NODE"
kubectl get events -A --field-selector involvedObject.name="$NODE"

# In Kind the container has the name of the node
docker ps -a --filter name=homelab
docker exec "$NODE" journalctl -u kubelet --no-pager -n 100
```

### PromQL

```promql
# Alert expr
kube_node_status_condition{condition="Ready", status="true"} == 0
```

## Mitigation

1. Check kubelet logs on the node.
2. Check for disk pressure or memory pressure conditions.
3. In Kind: restart the container of that node (`docker restart "$NODE"`). This
   restarts every pod on the node.

## Escalation

Page — a NotReady node means evictions and stateful disruption are already in
motion, and on this platform's node count there is no capacity slack to hide
behind. If every node flips NotReady at once, suspect the metrics pipeline or
API server before the hardware, and check
[KubeAPIServerDown](KubeAPIServerDown.md). Do not immediately drain or delete
the node: mass-rescheduling stateful pods off a node that is about to recover
does more damage than the blip itself.

## Related

- [KubeNodeMemoryPressure](KubeNodeMemoryPressure.md),
  [KubeNodeDiskPressure](KubeNodeDiskPressure.md) — pressure conditions that
  often precede NotReady.
- [KubeAPIServerDown](KubeAPIServerDown.md) — control-plane loss can present
  as all nodes NotReady.
