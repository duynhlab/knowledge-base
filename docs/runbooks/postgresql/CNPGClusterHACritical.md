---
type: runbook
severity: critical
source: chart
clusters: "`platform-db`, `product-db` (3 instances each); not the 1-instance DR `product-db-replica`, see [`CNPGDRClusterOffline`](./CNPGDRClusterOffline.md)"
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterHACritical

## Meaning

For **5 minutes**, no instance of the cluster has had a replication client:

```promql
max by (job) (cnpg_pg_replication_streaming_replicas - cnpg_pg_replication_is_wal_receiver_up) < 1
```

`cnpg_pg_replication_streaming_replicas` counts every row of
`pg_stat_replication`. On `product-db` that includes the PeerDB logical
replication connections. While PeerDB is connected, this alert can stay silent
with no standby left. Use [`CNPGClusterStandbyNotStreaming`](CNPGClusterStandbyNotStreaming.md)
and the query under Diagnosis for that case.

## Impact

**Writes stop.** Both clusters use synchronous replication with `ANY 1` and
`dataDurability: required`. With no standby, a `COMMIT` on the primary waits
until a standby returns. Reads on the primary continue. There is also no
instance to fail over to.

## Diagnosis

```promql
# Replication clients for each instance (PeerDB included on product-db)
cnpg_pg_replication_streaming_replicas{cnpg_io_cluster="$CLUSTER"}
# 1 = this standby has a WAL receiver
cnpg_pg_replication_is_wal_receiver_up{cnpg_io_cluster="$CLUSTER", cnpg_io_instanceRole="replica"}
```

```bash
export NAMESPACE=platform   # or product
export CLUSTER=platform-db  # or product-db

kubectl get pods -n "$NAMESPACE" -l "cnpg.io/cluster=$CLUSTER"
# A standby has application_name = its pod name
kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -c postgres -- psql -c \
  "SELECT application_name, usename, state, sync_state FROM pg_stat_replication;"
# Commits that wait for a standby
kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -c postgres -- psql -c \
  "SELECT count(*) FROM pg_stat_activity WHERE wait_event = 'SyncRep';"
```

## Mitigation

1. Check replica pod events (`kubectl describe pod`).
2. NetworkPolicy blocking replication port 5432 between instances?
3. Disk full on replica? On Kind the disk alerts are inactive, so check the free
   space of the node.
4. CNPG recreates a missing pod on its existing volume. It does not re-clone a
   standby that has diverged. For that case follow
   [`CNPGClusterStandbyNotStreaming`](CNPGClusterStandbyNotStreaming.md#mitigation).
5. Last resort, with IC approval: set `dataDurability: preferred` in the
   cluster's `instance.yaml` in Git. Writes continue without a standby, and a
   loss of the primary then loses those commits. Flux reverts a live edit. Set
   it back to `required` when the standbys return.

## Escalation

**P0** while commits wait for a standby or the primary is unhealthy. **P1** until
the replica count is restored.
