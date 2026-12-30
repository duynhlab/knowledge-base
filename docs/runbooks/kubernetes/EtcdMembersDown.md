---
type: runbook
severity: critical
category: availability
source: "`.../prometheusrules/kubernetes/controlplane-alerts.yaml`"
metrics: "`up{job=~\".*etcd.*\"}`"
status: inert
verified: "2026-12-30 homelab@d83c9651"
status_note: "on Kind: no etcd scrape exists"
dashboard: "Kubernetes → Kubernetes Cluster Overview (no etcd panel)"
local_stack: not present
---

# EtcdMembersDown

## Meaning

An etcd member is unreachable. On a multi-member cluster, losing one is a
redundancy loss; losing quorum stops all writes to the Kubernetes API.

**It cannot fire here.** Kind runs a single-member etcd inside the control-plane
container and this platform does **not scrape it** — `up{job=~".*etcd.*"}`
returns no series, along with every other `etcd_*` metric. The rule is kept
because its expression is correct on any cluster that does scrape etcd; the
catalog marks it 💤.

## Impact

Where it works: quorum loss means the API server cannot write, so the cluster
becomes read-only and then unmanageable.

Here: etcd failure surfaces indirectly instead, as
[KubeAPIServerDown](KubeAPIServerDown.md) or API-server latency, because the API
server is the only thing talking to it.

## Diagnosis

With no metrics, go to the container:

```bash
docker ps | grep control-plane
docker exec homelab-control-plane crictl ps -a --name etcd
kubectl logs -n kube-system etcd-homelab-control-plane --tail=80

# The same log when the API server does not answer
docker exec homelab-control-plane sh -c 'crictl logs --tail 80 "$(crictl ps -a -q --name etcd | head -1)"'

# The API server's own view of storage health.
# A failed check comes back as an error on stderr, so keep 2>&1.
kubectl get --raw '/readyz?verbose' 2>&1 | grep -i etcd
```

`/readyz?verbose` is the most useful of these — it reports an `etcd` check
without needing a scrape. No etcd line at all means that the API server did not
answer.

## Mitigation

1. On Kind, etcd shares the control-plane container's fate.
   `docker restart homelab-control-plane` restarts etcd and keeps its data. It
   also stops the API server and the Envoy edge proxies, which run on that node,
   until the container is back.
2. A slow or full disk is a common cause of etcd trouble. All Kind nodes are
   containers on one host disk, and every local-path PV writes to that same
   disk. Check the free space of the host.
3. To make this alert live, add an etcd scrape — that is a deliberate change, not
   an incident action.

## Escalation

Not applicable as written. If etcd is genuinely suspected, escalate through the
API-server alerts, which do work.

## Related

- [KubeAPIServerDown](KubeAPIServerDown.md) — how etcd trouble actually surfaces
  here.
- [EtcdHighCommitDurations](EtcdHighCommitDurations.md),
  [EtcdHighFsyncDurations](EtcdHighFsyncDurations.md),
  [EtcdHighNumberOfLeaderChanges](EtcdHighNumberOfLeaderChanges.md) — the other
  three inert etcd rules.
