---
type: runbook
severity: critical
category: availability
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/apiserver-alerts.yaml`"
metrics: "`up{job=\"apiserver\"}` (kube-apiserver ServiceMonitor scrape)"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Kubernetes → Kubernetes Cluster Overview"
local_stack: "not present — no Kubernetes in the compose stack"
---

# KubeAPIServerDown

## Meaning

API server is unreachable for 5 minutes (`absent(up{job="apiserver"} == 1)`).
Because the expr uses `absent()`, it also fires if the scrape target vanishes
— verify with `kubectl` before concluding the control plane itself is dead.

## Impact

Control plane down — the cluster is unmanageable: no deploys, no Flux
reconciliation, no scaling, no self-healing, no kubectl. Already-running pods
keep serving for a while, but every recovery mechanism the platform relies on
is offline.

## Diagnosis

### kubectl / logs

```bash
kubectl cluster-info
kubectl get --raw '/readyz?verbose'
kubectl get servicemonitor -n monitoring kube-apiserver   # the scrape, if the API answers

# In Kind (these work without the API server):
docker ps -a --filter name=homelab-control-plane
docker exec homelab-control-plane crictl ps -a --name 'kube-apiserver|etcd'
docker exec homelab-control-plane sh -c 'crictl logs --tail 50 "$(crictl ps -a -q --name kube-apiserver | head -1)"'
docker exec homelab-control-plane journalctl -u kubelet --no-pager -n 50
```

### PromQL

```promql
# Alert expr
absent(up{job="apiserver"} == 1)
```

## Mitigation

1. `kubectl` works → the scrape is broken, not the API server. Fix the
   `kube-apiserver` ServiceMonitor. Do not restart anything.
2. Check etcd health ([EtcdMembersDown](EtcdMembersDown.md)). The API server
   depends on it.
3. Check for resource exhaustion on the control-plane node and on the host disk.
4. In Kind: `docker restart homelab-control-plane`. This restarts every static
   Pod on the node. It also stops the Envoy edge proxies, which run on that
   node, so the site is down until the container is back.

## Escalation

Page — control-plane-down is the cluster-unmanageable class, and every other
alert's mitigation depends on the API server answering. Expect a wave of
co-firing alerts ([KubeNodeNotReady](KubeNodeNotReady.md), Flux failures)
that are all downstream of this one — fix here first. Do not start "fixing"
workloads that look broken while the API server is out: a `kubectl` change
against a flapping control plane can fail or half-apply.

## Related

- [KubeAPIServerHighLatency](KubeAPIServerHighLatency.md),
  [KubeAPIServerErrorRate](KubeAPIServerErrorRate.md),
  [KubeAPIServerHighInflight](KubeAPIServerHighInflight.md) — the degraded
  precursors to a full outage.
- [KubeNodeNotReady](KubeNodeNotReady.md) — all nodes NotReady at once usually
  means the control plane, not the nodes.
