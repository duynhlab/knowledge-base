---
type: runbook
severity: critical
category: storage
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/workload-alerts.yaml`"
metrics: "`kubelet_volume_stats_available_bytes`, `kubelet_volume_stats_capacity_bytes` (kubelet)"
status: inactive
verified: "2026-12-30 homelab@d83c9651"
status_note: "on Kind: local-path volumes are hostPath, so the kubelet reports no VolumeStats"
dashboard: "Kubernetes → Kubernetes Cluster Overview (row \"Storage\", empty on Kind)"
local_stack: "not present — no Kubernetes in the compose stack"
---

# KubePersistentVolumeFillingUpCritical

## Meaning

PVC has less than 5% free space for 5 minutes — the escalation of
[KubePersistentVolumeFillingUp](KubePersistentVolumeFillingUp.md); same
investigation queries apply. At this level the next burst of writes can take
the volume to zero.

## Impact

The workload is close to ENOSPC. A database stops on a full volume, and writes
that it has not accepted are lost to the client. Whatever fills the volume next —
a checkpoint, a WAL burst, a log rotation — hits the wall mid-write.

This alert cannot fire on Kind, because the metrics do not exist there. A
local-path volume also has no size limit of its own: it shares the host disk with
every other volume. On Kind, watch [KubeNodeDiskPressure](KubeNodeDiskPressure.md)
and the free space of the host.

## Diagnosis

Same investigation queries as
[KubePersistentVolumeFillingUp](KubePersistentVolumeFillingUp.md).

### kubectl / logs

```bash
# Check PVC usage
# (on a local-path volume, df shows the host disk and not the PVC)
kubectl exec -n "$NAMESPACE" "$POD" -- df -h /path/to/mount

# Check PVC capacity
kubectl get pvc -n "$NAMESPACE" "$PVC" -o jsonpath='{.status.capacity.storage}{"\n"}'

# Can this volume grow? Empty or false means no (local-path on Kind)
kubectl get storageclass -o custom-columns=NAME:.metadata.name,EXPAND:.allowVolumeExpansion
```

### PromQL

```promql
# Alert expr
kubelet_volume_stats_available_bytes
/ kubelet_volume_stats_capacity_bytes
< 0.05
and kubelet_volume_stats_capacity_bytes > 0
```

## Mitigation

1. Act immediately — expand the PVC now (or free space) before the workload
   hits ENOSPC. Change the size in git: Flux owns the claims. The local-path
   StorageClass `standard` on Kind does not allow expansion.
2. If expansion is impossible, stop the writer while you free space. Flux
   restores the replica count at its next reconcile, so suspend the owning
   HelmRelease or Kustomization first, and resume it after.

## Escalation

Page — this is the immediate-data-loss class; someone must be expanding the
volume or stopping the writer within minutes, not triaging a ticket. Stay
paged until free space is back above the 15% warning band, not merely above
5%. Do not restart the pod to "flush" space, and never hand-delete WAL or
data files — a restart on a full volume can leave a database unable to
recover at all.

## Related

- [KubePersistentVolumeFillingUp](KubePersistentVolumeFillingUp.md) — the 15%
  early warning this alert escalates from.
