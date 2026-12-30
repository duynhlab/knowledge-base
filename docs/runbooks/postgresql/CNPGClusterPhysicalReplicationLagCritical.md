---
type: runbook
severity: critical
source: "`prometheusrules/postgres/replication-health.yaml` (homelab-authored; replaced the chart rule 2026-09-06)"
clusters: "`platform-db`, `product-db`"
grafana: CloudNativePG
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterPhysicalReplicationLagCritical

## Meaning

A replication slot is more than **1 GB** of WAL behind its primary for
**5 minutes**, read from the primary's slot view. The alert label `slot_name`
names the slot. `_cnpg_*` belongs to a standby. `peerflow_slot_*` (`product-db`
only) belongs to PeerDB, not to a standby; for that one see
[CDC operations](../../databases/postgresql/cdc/README.md#operations).

The primary also keeps that WAL on its disk. On `platform-db` there is no limit.
On `product-db`, `max_slot_wal_keep_size` is 1 GB: PostgreSQL invalidates a slot
that falls further behind. Its lag then has no value and **this alert clears
although the standby is not repaired**. Check `wal_status` before you close it.

This rule counted **seconds** (>15 s) until 2026-09-06 and could not be trusted —
see below.

## Why this rule counts bytes

It used to read `cnpg_pg_replication_lag`. That metric is 0 only while the
standby's received and replayed positions are equal. In all other cases it is
`now() - pg_last_xact_replay_timestamp()`, the age of the last replayed
transaction. On an **idle** cluster that age grows without new WAL, so the metric
can report minutes of "lag" with **0 bytes** behind. Measured on 2026-09-06:
`product-db` reported 45 minutes of lag with `sent_lsn = replay_lsn`.

`cnpg_pg_replication_slots_pg_wal_lsn_diff` reads about 0 when a replica is caught up,
however long the cluster has been quiet. It is taken from the **primary's** view
(`cnpg_io_instanceRole="primary"`) because replicas report a stale copy — one was
measured at `-134193152`.

Two limits worth knowing. The slot name identifies the replica, not the pod, so
map `_cnpg_<cluster>_<n>` (with underscores) to `<cluster>-<n>`. And
`product-db-replica` replays from the object-store WAL archive, not by streaming,
so it has no slot on `product-db`. No replication alert covers it: this rule
cannot see it, and
[`CNPGClusterStandbyNotStreaming`](CNPGClusterStandbyNotStreaming.md) excludes a
designated primary.

## Impact

The cluster has one less usable standby. Synchronous replication (`ANY 1`) keeps
each acknowledged commit on at least one standby, so one slow standby does not
lose commits. If **no** standby keeps up, every `COMMIT` on the primary waits.
Only the related-products query of product-service reads from a standby, and PgDog
sends it to the primary when the replica is more than 2 s behind.

## Diagnosis

Full procedure in
[CNPGClusterPhysicalReplicationLagWarning.md](CNPGClusterPhysicalReplicationLagWarning.md)
plus:

```bash
# Slot state on the primary: active, and wal_status (lost = invalidated)
kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -c postgres -- psql -c "
SELECT slot_name, slot_type, active, wal_status,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS retained
FROM pg_replication_slots;
"

# Long queries, without the replication connections (they are always 'active')
kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -- psql -c "
SELECT pid, now() - query_start AS duration, query
FROM pg_stat_activity
WHERE backend_type = 'client backend' AND state = 'active' AND now() - query_start > interval '5 minutes'
ORDER BY duration DESC;
"
```

## Mitigation

1. If the slot is not active or its `wal_status` is `lost`, the standby is
   disconnected, not slow. Follow
   [`CNPGClusterStandbyNotStreaming`](CNPGClusterStandbyNotStreaming.md#mitigation).
2. Terminate runaway long queries on primary (with approval) if they generate
   excessive WAL. Take the `pid` from the query above only; terminating a
   replication connection makes the lag worse.
3. If the replica is short of CPU or memory, raise `spec.resources` in Git. It
   applies to every instance and restarts them one by one, the primary included.
4. If checkpoints are frequent, tune them — [CNPGCheckpointPressure.md](CNPGCheckpointPressure.md).
5. For DR context: [cnpg-dr-replica-bootstrap.md](cnpg-dr-replica-bootstrap.md).

## Escalation

**P1** if lag sustained >30m or failover imminent.
