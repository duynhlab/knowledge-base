---
type: how-to
summary: "Check, bring up, change, recover and drill the PeerDB stream from product-db to ClickHouse."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Operate commerce CDC

Check the PeerDB mirrors that carry orders, checkout sessions and the payment
ledger from product-db into ClickHouse, and bring them back when one stops.
This page is for the operator of the stream. How it works and why it is built
this way are in [Commerce CDC with PeerDB](README.md).

## Steps

### Check health

These commands check the source, the slots, the mirrors and the TLS hops.
`--pii` mutates (G6.4). `STATUS_RUNNING` alone does not prove health: a mirror
keeps that status while its stream is down, so read the slots and the heartbeat
age too ([Troubleshooting](#troubleshooting)).

```bash
kubectl -n peerdb port-forward svc/flow-api 18113:8113 &
curl -s localhost:18113/v1/mirrors/list            # every mirror STATUS_RUNNING
scripts/analytics/cdc-source-check.sh               # source side: G3.1–G3.4
scripts/analytics/cdc-target-check.sh [--pii]       # slots + mirrors (G6.2); --pii mutates (G6.4)
scripts/db-tls-check.sh                             # includes the cdc-pooler hop (G3.6)
kubectl -n product exec <primary> -c postgres -- psql -d postgres -Atc \
  "SELECT slot_name, active, wal_status FROM pg_replication_slots WHERE slot_type='logical'"
```

### Bring up CDC

Bring-up on a fresh cluster needs nothing by hand: `cdc-local` installs
PeerDB, `product-db-cdc-bootstrap` creates the heartbeats, `peerdb-bootstrap`
creates the peers and admits the mirrors one source at a time (order, then
checkout, then payment: each waits for its heartbeat and every table's row
count in ClickHouse), and `analytics-views` creates the serving views once the
raw tables exist.

On a cluster that already exists, two things never re-run: CNPG's
`postInitSQL` (apply its four pg_cron statements once as the superuser: see
[ADR-068](../../../decisions/adr/ADR-068-schedule-cdc-heartbeats-with-pg-cron/)) and
the OpenBAO bootstrap seeds (write them through a staff OIDC token,
[runbook](../../../runbooks/secrets/add-secret-live-cluster.md)).

### Add a column or a table

Adding a column or a table is a contract change:

1. Update the allowlist (both copies).
2. Make the same change by hand in
   `kubernetes/infra/configs/cdc/source/publications.yaml` and
   `kubernetes/infra/configs/cdc/bootstrap/views.sql`; the repository has no
   generator for them.
3. For a new table, add the view grants of `analytics_view_owner` and
   `analytics_reader` in the ClickHouse installation.
4. Resync the mirror so the snapshot carries the column.

`cdc-source-check.sh` (G3.1) then compares the live publications with the allowlist.

The SELECT grant follows the publication on the next `product-db-cdc-bootstrap`
run (10 min).

### Recreate a mirror that stopped

For a mirror that stopped (`wal_status = lost`, a failed workflow, a dropped
target table): terminate it and let `peerdb-bootstrap` recreate it with a fresh
snapshot. Terminating drops PeerDB's slot but keeps our publication. The first
command goes through the `flow-api` port-forward from [Check health](#check-health).

```bash
curl -s -X POST localhost:18113/v1/mirrors/state_change -H 'Content-Type: application/json' \
  -d '{"flowJobName":"analytics_service_order","requestedFlowState":"STATUS_TERMINATING"}'
# drop the mirror's tables in ClickHouse, then re-run the bootstrap Job
kubectl -n peerdb delete job peerdb-bootstrap && flux reconcile kustomization cdc-local -n flux-system
```

### Turn on failover for an old slot

PeerDB creates its slots as failover slots, and CNPG syncs them to every
standby ([Failover keeps the mirrors](README.md#failover-keeps-the-mirrors)).
Check a standby with `SELECT slot_name, synced FROM pg_replication_slots`. A slot
created before the setting was on has `failover = false` and no standby copy:
pause its mirror, run the line below as the superuser, then resume.

```bash
psql "dbname=<db> replication=database" -c \
  "ALTER_REPLICATION_SLOT peerflow_slot_analytics_service_<db> (FAILOVER true)"
```

### Check the old primary after a switchover

Do this after every switchover. A primary demoted cleanly (a switchover,
which also ends every rolling update) keeps its own copies of the PeerDB slots.
They are not synced, and the slot-sync worker then stops with `same name slot
"…" already exists on the standby`, so that standby has no valid failover copy
and pins old WAL. Drop them on that standby; the worker recreates them as synced
copies within seconds:

```bash
kubectl -n product exec <old-primary> -c postgres -- psql -Atc \
  "SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots
   WHERE slot_type = 'logical' AND NOT synced AND pg_is_in_recovery()"
```

The `pg_is_in_recovery()` guard makes it a no-op on the primary, where every
slot reads `synced = false` and dropping one would break its mirror.
`CDCStandbySlotsNotSynced` fires when a standby has held fewer than three
synced copies for 15 minutes (custom query `cdc_standby_slots` in product-db's
monitoring ConfigMap). Automatic dropping was considered and declined: the
alert plus this command is the procedure.

### Restore product-db

Restoring product-db works on the `postgresql-cron` operand like any other
recovery. `scripts/analytics/pgcron-restore-check.sh` restores a throwaway
cluster from the Barman store and asserts pg_cron is available. A recovery
Cluster must set `min_wal_size`/`max_wal_size` itself: product-db uses 64 MiB
WAL segments, and PostgreSQL refuses a `min_wal_size` below two of them.

## Drills

`scripts/analytics/cdc-drills.sh <drill>` runs the drills. The results are from
Kind, 2026-10-23. Each one writes rows with negative ids and deletes them
afterwards. Run them one at a time:

| Gate | Drill | Result |
|---|---|---|
| G7.1 | insert, update, NULL to value and back, delete on `orders` | each visible in the `_live` view in about 11 s; the delete leaves a tombstone in the raw table |
| G7.2 | heartbeat age sampled for 10 min | max 40 s against the 120 s stale threshold |
| G7.3 | promote a standby (`kubectl cnpg promote`) with writes before and after | 100/100 rows in ClickHouse 36 s later, no duplicates; the synced slots were active on the new primary |
| G7.5 | pause a mirror, write ~1.2 GB of WAL past the 1 GB cap, resync | slot invalidated (`wal_status = lost`), data volume 36 %; resync back to RUNNING with every order in 33 s, the new slot created as a failover slot |
| G7.4 | add and drop a column that is not on the allowlist | the column never reaches ClickHouse; the mirror stays RUNNING |
| G7.8 | pause the pg_cron heartbeats (`GATE=kind ANALYTICS_URL=<url> scripts/analytics-freshness-drill.sh`) | stale at +126 s, 503 at +301 s, healthy 47 s after resuming |
| G1.3, G2.5 | restore and rollback (`pgcron-*` scripts) | see [Restore product-db](#restore-product-db) and [Roll pg_cron back](#roll-pg_cron-back) |

## Where it lives

| Object | File |
|---|---|
| Source check | [`scripts/analytics/cdc-source-check.sh`](repo:homelab/scripts/analytics/cdc-source-check.sh) |
| Slot and mirror check | [`scripts/analytics/cdc-target-check.sh`](repo:homelab/scripts/analytics/cdc-target-check.sh) |
| TLS check, with the cdc-pooler hop | [`scripts/db-tls-check.sh`](repo:homelab/scripts/db-tls-check.sh) |
| CDC drills | [`scripts/analytics/cdc-drills.sh`](repo:homelab/scripts/analytics/cdc-drills.sh) |
| Heartbeat freshness drill | [`scripts/analytics-freshness-drill.sh`](repo:homelab/scripts/analytics-freshness-drill.sh) |
| pg_cron restore check | [`scripts/analytics/pgcron-restore-check.sh`](repo:homelab/scripts/analytics/pgcron-restore-check.sh) |
| pg_cron rollback drill | [`scripts/analytics/pgcron-rollback-drill.sh`](repo:homelab/scripts/analytics/pgcron-rollback-drill.sh) |

The publications and the allowlists are in
[Commerce CDC with PeerDB](README.md#on-this-platform).

## Verify

The read API's own verdict is the end-to-end check: `/analytics/v1/protected/commerce/overview`
answers `stale=false` while every heartbeat is under 120 s old.

Alerts watch the path from both ends: the slots from CNPG's exporter, the
mirrors from PeerDB's own metrics, and freshness from analytics-service
([catalog § CDC and analytics](../../../observability/alerting/alert-catalog.md#cdc-and-analytics-rfc-0030)).
PeerDB exports OTLP metrics to the platform collector with the `peerdb_` prefix.

## Roll back

### Roll pg_cron back

Rolling pg_cron back has one safe order: drop `pg_cron` from
`shared_preload_libraries` first, then move to the stock operand. The stock
image has no `pg_cron.so`, so the reverse order leaves instances that cannot
start. Heartbeats stop while pg_cron is unloaded, and the read API turns stale
after 120 s. Rolling forward is the mirror image: put `imageCatalogRef` back and
remove `imageName` in one patch, then add the preload. Flux cannot do that step
alone, because it never owned the hand-set `imageName`: server-side apply keeps
the field, and CNPG rejects `imageName` next to `imageCatalogRef`.
`scripts/analytics/pgcron-rollback-drill.sh` rehearses the whole round trip with
Flux suspended.

## Troubleshooting

These traps were learned the hard way (Kind, 2026-10-23).

| Symptom | Meaning and fix |
|---|---|
| `CREATE USER` on the operator-managed cluster fails with `ACCESS_STORAGE_READONLY` | ClickHouse users are configuration. Declare users and grants in the CHI `users:` block, as `analytics_view_owner` is. |
| `cron.schedule_in_database(…, username)` from a non-superuser fails | It fails even when the name is the caller's own (pg_cron 1.6.8). Schedule without it. |
| The load balancer answers from two replicas with "table does not exist" | Without `replicated: true` PeerDB creates plain `ReplacingMergeTree` tables inside the Replicated database: they live on one replica, and the load balancer then answers from the other two with this error. |
| PgBouncer answers `server conn crashed? (SQLSTATE 08P01)` | A primary restart drops every mirror's stream. PeerDB reconnected on its own about three minutes later. During that gap every mirror still reports `STATUS_RUNNING`, so judge health by `pg_replication_slots.active` and heartbeat age, never by mirror status (G2.5 run, 2026-10-23). |
| The worker logs `relation "dynamic_settings" does not exist` | It does so for a few seconds after a fresh install, until `peerdb-server` finishes the catalog migrations. Harmless. |

## Related

- [Commerce CDC with PeerDB](README.md): how the stream works, who may read what, and the alternatives.
- [Restore and failover drills](../../../runbooks/postgresql/restore-and-failover-drills.md): the switchover drill that the old primary check follows.
- [Add a secret on a live cluster](../../../runbooks/secrets/add-secret-live-cluster.md): the OpenBAO seeds on a cluster that already exists.
- [Alert catalog](../../../observability/alerting/alert-catalog.md#cdc-and-analytics-rfc-0030): the CDC and analytics alerts.
