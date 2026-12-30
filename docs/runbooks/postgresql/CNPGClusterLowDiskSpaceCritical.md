---
type: runbook
severity: critical
source: chart
status: inactive
status_note: "on Kind: local-path CSI does not emit `kubelet_volume_stats_*`"
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterLowDiskSpaceCritical

## Meaning

PVC usage **>90%** for **5 minutes** on an instance of the cluster. Each instance
has one 10 Gi PVC that holds both the data and `pg_wal`.

On Kind, local-path does not enforce the PVC size. The real limit is the node's
filesystem, which all pods on that node share.

## Impact

Imminent write failure. When there is no space for WAL, PostgreSQL shuts down.
CNPG does not start it again until there is space, and it does not fail over for
this cause. A full disk stops the database but does not corrupt it.

## Diagnosis

See [CNPGClusterLowDiskSpaceWarning.md](CNPGClusterLowDiskSpaceWarning.md). Then
find what holds the space:

```bash
kubectl exec -n "$NAMESPACE" "$POD" -c postgres -- \
  du -sh /var/lib/postgresql/data/pgdata /var/lib/postgresql/data/pgdata/pg_wal
kubectl exec -n "$NAMESPACE" "$POD" -c postgres -- df -h /var/lib/postgresql/data
```

## Mitigation

1. **Never delete files in `pg_wal` by hand.** That can make the instance
   unrecoverable. Remove the reason that PostgreSQL keeps the WAL: archiving that
   fails ([CNPGWALArchiveFailing.md](CNPGWALArchiveFailing.md)) or an inactive slot
   ([CNPGInactiveSlotRetainingWAL.md](CNPGInactiveSlotRetainingWAL.md)).
2. Expand the PVC if its storage class allows it. Raise `spec.storage.size` in the
   cluster's `instance.yaml` in Git. The Kind class `standard` does not allow it;
   free space on the node there.
3. Stop non-essential writers if disk cannot expand.
4. Follow [Emergency recovery](emergency-recovery.md) if
   instance down.

## Escalation

**P0** in production when active.
