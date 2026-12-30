---
type: runbook
severity: critical
source: "`prometheusrules/postgres/replication-health.yaml` (homelab-authored)"
metrics: "`cnpg_pg_replication_in_recovery`, `cnpg_pg_replication_is_wal_receiver_up`"
clusters: "`platform-db`, `product-db` — every instance whose role is `replica`. `product-db-replica` (DR) has one instance, its **designated primary**, which is excluded: it is in recovery for the life of the cluster and replays from the object-store WAL archive, so it has no WAL receiver by design."
grafana: CloudNativePG
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterStandbyNotStreaming

## Meaning

On 2026-09-08, the unfiltered expression had paged for 11 hours on the healthy
DR designated primary, `product-db-replica-1`. Excluding
`cnpg_io_instanceRole="primary"` prevents that archive-recovery false positive.

An instance is **in recovery but has no WAL receiver** for 5 minutes. It is a
standby that has stopped replicating: not slow, not lagging — disconnected.

This is deliberately independent of any lag measurement. A standby with no
receiver has nothing to measure lag against, and on an idle cluster the
time-based lag metric is unreliable anyway
([why](CNPGClusterPhysicalReplicationLagWarning.md#why-this-rule-counts-bytes)).

## Impact

Redundancy is gone for that instance, and it degrades from there:

- **The cluster is one failure closer to a write outage.** A three-instance
  cluster with one dead standby is really a two-instance cluster. When the second
  standby is lost too, every `COMMIT` waits (`dataDurability: required`).
- **The primary retains WAL for the dead slot.** On `platform-db` it only grows.
  Local-path volumes have no quota, so it can consume the node filesystem. On
  `product-db`, `max_slot_wal_keep_size` stops it at about 1 GB, and PostgreSQL
  then invalidates the slot (`wal_status = lost`).
- **CNPG can report every instance `healthy`** in cluster status while this is true.
- **This alert does not watch the DR cluster.** No replication alert reports that
  `product-db-replica` stopped replaying. Check it by hand
  ([DR replica quick checks](cnpg-dr-replica-bootstrap.md#quick-checks)).

## Diagnosis

```bash
NS=product; CLUSTER=product-db; POD=product-db-3   # POD = the pod in the alert
PRIMARY=$(kubectl -n $NS get pod -l cnpg.io/cluster=$CLUSTER,cnpg.io/instanceRole=primary \
  -o jsonpath='{.items[0].metadata.name}')
echo "$PRIMARY"

# 1. Confirm: in recovery, no receiver
kubectl -n $NS exec $POD -c postgres -- psql -U postgres -tAc \
  "SELECT pg_is_in_recovery(), (SELECT count(*) FROM pg_stat_wal_receiver);"

# 2. Which timeline: first the standby, then the primary. A healthy standby can
#    show the old one until its next restartpoint, so confirm with step 4.
kubectl -n $NS exec $POD -c postgres -- psql -U postgres -tAc \
  "SELECT timeline_id FROM pg_control_checkpoint();"
kubectl -n $NS exec $PRIMARY -c postgres -- psql -U postgres -tAc \
  "SELECT timeline_id FROM pg_control_checkpoint();"

# 3. What the primary is holding for it
kubectl -n $NS exec $PRIMARY -c postgres -- psql -U postgres -tAc \
  "SELECT slot_name, active, wal_status,
          pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn))
   FROM pg_replication_slots;"

# 4. The reason, usually one line in the pod log
kubectl -n $NS logs $POD -c postgres --tail=500 | grep -iE 'timeline|replication slot|streaming'
```

## Common causes

Historical incident, 2026-09-06: a timeline-3 failover stranded `product-db-3`
and the `product-db-replica` DR cluster on timeline 2. No standby-streaming
alert covered that failure then.

| Cause | Signal | Action |
|---|---|---|
| **Timeline divergence after a failover** | pod log: `Refusing to restore future timeline history file`; standby `timeline_id` lower than the primary's | The standby cannot follow the new timeline on its own. Re-create the instance (Mitigation, step 3) |
| **Slot invalidated** (`product-db`, more than 1 GB behind) | `wal_status` is `lost`; the log shows `can no longer access replication slot` | Drop the slot (Mitigation, step 2) |
| Network partition to the primary | receiver absent, no timeline mismatch | Check NetworkPolicy and the `-rw` Service endpoints |
| Primary refused the connection | primary log shows auth or `max_wal_senders` errors | Check `pg_hba` entries and `max_wal_senders` |
| Slot dropped while the standby was down | `pg_replication_slots` has no row for it | CNPG creates the slot again. The standby gets missing WAL from the archive. Re-create the instance only if it still does not stream |

## Mitigation

1. Identify which of the causes above applies: the timelines in step 2 of the
   diagnosis, the slot in step 3, the log in step 4.
2. Slot invalidated: its WAL is already gone, so nothing is lost with the slot.
   Drop it on the primary. CNPG creates a new one, and the standby reads the
   missing WAL from the archive. Use the slot name from step 3 of the diagnosis;
   the example is for `product-db-3`.

   ```bash
   kubectl -n $NS exec $PRIMARY -c postgres -- psql -U postgres -c \
     "SELECT pg_drop_replication_slot('_cnpg_product_db_3');"
   ```

3. Diverged, or still not streaming: re-create the instance. CNPG clones it again
   from the primary under the same name. **This deletes all local data of that
   instance.** First confirm that `$POD` is not `$PRIMARY`. Also confirm that
   another standby is streaming; without one, writes wait and the primary is the
   only copy.

   ```bash
   # One command for both: a PVC stays Terminating until its pod is gone
   kubectl -n $NS delete pvc/$POD pod/$POD
   ```

4. Verify the slot goes `active = t` and its retained WAL falls back to near
   zero, and that this alert clears.

## Escalation

**P1**. **P0** if no standby is streaming, because writes then wait.

> Do **not** drop an inactive slot that is still valid (`wal_status` is not
> `lost`) only to reclaim WAL. The primary can then discard WAL the standby still
> needs. If the archive does not have it, the standby must be rebuilt.

## Related

- [`CNPGClusterPhysicalReplicationLagWarning`](CNPGClusterPhysicalReplicationLagWarning.md) / [`Critical`](CNPGClusterPhysicalReplicationLagCritical.md) — byte lag while still connected
- [`CNPGClusterHAWarning`](CNPGClusterHAWarning.md) — the streaming-replica count, which drops for the same reason
- [`docs/databases/postgresql/disaster-recovery.md`](../../databases/postgresql/disaster-recovery.md)
