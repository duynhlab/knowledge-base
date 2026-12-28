---
type: reference
summary: "Look up every custom monitoring query the CNPG exporter runs: what it watches, its columns, and how to query and alert on it."
verified: "2026-12-28 homelab@958176b6"
---

# PostgreSQL custom metrics

This page lists every custom monitoring query the CNPG exporter runs, what it watches, why it
matters operationally, and how to query and alert on it. The metrics that need no custom SQL
are in the [built-in metrics inventory](builtin-metrics.md).

## Conventions

`[per-db]` = runs against each `target_databases` entry and carries a `datname`
label. `[cluster]` = runs once per instance (instance-wide view).

### Naming convention

The exporter maps `{query_name}_{column_name}` → metric, then CNPG prepends
`cnpg_`. A column with `usage: LABEL` becomes a label; `COUNTER`/`GAUGE` become
the value.

- Query `pg_stat_statements`, column `calls` → **`cnpg_pg_stat_statements_calls`**.

**Note:** Every PromQL example below uses the live `cnpg_`-prefixed name. Series carry
`cnpg_io_cluster` (`platform-db`/`product-db`) and `namespace`; filter or group
by `cnpg_io_cluster` to separate clusters.

## Custom PostgreSQL monitoring queries

All PostgreSQL runs on **CloudNativePG**. Beyond the built-in `cnpg_collector_*`
health metrics, each cluster loads a custom-queries ConfigMap
(`spec.monitoring.customQueriesConfigMap`) that turns hand-written SQL into
Prometheus metrics. This page documents that custom set. It is the source of
truth for the `pg-query-performance` and `pg-maintenance` Grafana boards and the
deep-signal alerts. (The `pg-io-waits` board reads the two `[cluster]` IO/wait
queries below.)

| Quick facts | Value |
|---|---|
| Source | CNPG built-in exporter (`:9187`), per-cluster custom-queries ConfigMap |
| Clusters | `platform-db` (ns `platform`), `product-db` (ns `product`): same queries, different `target_databases`; `product-db` adds `cdc_standby_slots`. The DR replica loads none |
| Per-db scope | platform: user, notification, shipping, review · product: product, cart, order |
| Live queries | The [reference below](#custom-query-reference) lists them all |
| Metric prefix | `cnpg_`: the exporter prepends it to every series (`cnpg_pg_stat_statements_calls`) |
| Related alerts | [`alert-catalog.md` § PostgreSQL (CloudNativePG)](../../../observability/alerting/alert-catalog.md#postgresql-cloudnativepg) |
| Runbooks | [PostgreSQL runbook index](../../../runbooks/postgresql/README.md) |

## Custom query reference

### Query performance

#### `pg_stat_statements` `[per-db]`

- **What:** top 100 statements per database, ordered by total execution time
  (excludes utility/`BEGIN`/`COMMIT`/`SAVEPOINT` noise and the `postgres` db).
- **Columns:** labels `user, datname, queryid, query`; counters `calls`,
  `time_milliseconds` (total exec time), `rows`, `shared_blks_{hit,read,dirtied,written}`,
  `local_blks_*`, `temp_blks_{read,written}`, `blk_read_time`, `blk_write_time`
  (PG17+ `shared_blk_*_time`, live only with `track_io_timing=on`).
- **Why:** the single most useful tuning signal: find slow, chatty, cache-missing,
  or disk-spilling queries. Requires the `pg_stat_statements` extension, which both
  clusters preload and every service `Database` declares.
- **PromQL:**
  ```promql
  # Top 10 statements by exec time /s
  topk(10, sum by (queryid, query) (rate(cnpg_pg_stat_statements_time_milliseconds{cnpg_io_cluster="platform-db"}[5m])))
  # Mean latency per call
  rate(cnpg_pg_stat_statements_time_milliseconds[5m]) / clamp_min(rate(cnpg_pg_stat_statements_calls[5m]), 1)
  # Per-query cache hit ratio
  rate(cnpg_pg_stat_statements_shared_blks_hit[5m]) / clamp_min(rate(cnpg_pg_stat_statements_shared_blks_hit[5m]) + rate(cnpg_pg_stat_statements_shared_blks_read[5m]), 1)
  ```
- **Alerts:** none fire on `pg_stat_statements` directly. `CNPGLowCacheHitRatio` and
  `CNPGTempFileSpill` alert on the **built-in** `pg_stat_database`; `pg_stat_statements`
  is the drill-down to isolate the offending query. Board: `pg-query-performance`.
- **Runbooks:** [CNPGLowCacheHitRatio](../../../runbooks/postgresql/CNPGLowCacheHitRatio.md), [CNPGTempFileSpill](../../../runbooks/postgresql/CNPGTempFileSpill.md)

### Sessions & contention

#### `pg_stat_activity_count` `[cluster]`

- **What:** backend count grouped by database, connection `state`, and user.
- **Columns:** labels `datname, state, usename`; gauge `count`.
- **Why:** see connection mix (active vs idle vs `idle in transaction`) and which
  user/db is holding connections; complements pooler metrics.
- **PromQL:** `sum by (state) (cnpg_pg_stat_activity_count_count{cnpg_io_cluster="platform-db"})`
- **Runbook:** diagnostic in [CNPGClusterHighConnectionsCritical](../../../runbooks/postgresql/CNPGClusterHighConnectionsCritical.md)

**Note:** **Connection saturation** uses **built-in** metrics, not a custom query: the
`pg_connection_limits` custom query was removed (2026-07-18) as redundant.
Use `sum by (pod) (cnpg_backends_total) / cnpg_pg_settings_setting{name="max_connections"}`
(the chart alert's expr). Runbooks:
[CNPGClusterHighConnectionsWarning](../../../runbooks/postgresql/CNPGClusterHighConnectionsWarning.md),
[CNPGClusterHighConnectionsCritical](../../../runbooks/postgresql/CNPGClusterHighConnectionsCritical.md).
See [builtin-metrics.md](builtin-metrics.md).

#### `pg_locks_count` `[cluster]`

- **What:** held locks grouped by database and lock `mode`.
- **Columns:** labels `datname, mode`; gauge `count`.
- **Why:** a spike in `ExclusiveLock`/`RowExclusiveLock` (or growth overall) flags
  contention before it becomes a stall.
- **PromQL:** `sum by (mode) (cnpg_pg_locks_count_count{cnpg_io_cluster="platform-db"})`

#### `pg_blocking_queries` `[cluster]`

- **What:** count of sessions currently **waiting on a lock** held by another.
- **Columns:** gauge `blocked_queries` (cluster-level; no per-pid detail).
- **Why:** the clearest lock-contention signal; sustained >0 means queries are stuck.
- **PromQL:** `max by (cnpg_io_cluster) (cnpg_pg_blocking_queries_blocked_queries)`
- **Alert:** `CNPGBlockedQueries`.
- **Runbook:** [CNPGBlockedQueries](../../../runbooks/postgresql/CNPGBlockedQueries.md)

#### `pg_long_running_transactions` `[cluster]`

- **What:** instance-wide age of the oldest transaction and idle-in-transaction
  sessions (from `pg_stat_activity`).
- **Columns:** gauges `oldest_transaction_seconds`, `oldest_idle_in_transaction_seconds`,
  `idle_in_transaction_count`, `longest_active_query_seconds`.
- **Why:** long/idle transactions pin dead tuples (blocking VACUUM) and hold back
  xid freezing → the root cause of bloat and wraparound. The classic Senior-DBA signal.
- **PromQL:** `max by (cnpg_io_cluster) (cnpg_pg_long_running_transactions_oldest_transaction_seconds)`
- **Alerts:** `CNPGLongRunningTransaction`, `CNPGIdleInTransaction`; board: `pg-maintenance`.
- **Runbooks:** [CNPGLongRunningTransaction](../../../runbooks/postgresql/CNPGLongRunningTransaction.md), [CNPGIdleInTransaction](../../../runbooks/postgresql/CNPGIdleInTransaction.md)

### Autovacuum, bloat & maintenance

#### `pg_stat_user_tables_autovacuum` `[per-db]`

- **What:** per-table live/dead tuples and vacuum/analyze counts.
- **Columns:** labels `datname, schemaname, relname`; gauges `n_dead_tup`,
  `n_live_tup`; counters `autovacuum_count`, `autoanalyze_count`.
- **Why:** a high dead/(dead+live) ratio means autovacuum is falling behind → bloat,
  slower scans, wasted disk.
- **PromQL:**
  ```promql
  cnpg_pg_stat_user_tables_autovacuum_n_dead_tup
    / clamp_min(cnpg_pg_stat_user_tables_autovacuum_n_dead_tup + cnpg_pg_stat_user_tables_autovacuum_n_live_tup, 1)
  ```
- **Alert:** `CNPGAutovacuumFallingBehind`.
- **Runbook:** [CNPGAutovacuumFallingBehind](../../../runbooks/postgresql/CNPGAutovacuumFallingBehind.md)

#### `pg_stat_progress_vacuum` `[per-db]`

- **What:** live progress of **running** VACUUM/autovacuum operations. Emits rows
  only while a vacuum is in flight (usually none).
- **Columns:** labels `datname, pid, relname, phase`; gauges `heap_blks_total`,
  `heap_blks_scanned`, `heap_blks_vacuumed`, `index_vacuum_count`, `num_dead_item_ids`.
- **Why:** answers "is a big table vacuuming right now, and how far along?" during an
  incident; distinguishes a stuck vacuum from a slow one.
- **PromQL:** `cnpg_pg_stat_progress_vacuum_heap_blks_scanned / clamp_min(cnpg_pg_stat_progress_vacuum_heap_blks_total, 1)`

#### `pg_table_size` `[per-db]`

- **What:** top 30 tables by size (heap + indexes + TOAST).
- **Columns:** labels `datname, schemaname, tablename`; gauges `total_bytes`,
  `table_bytes`.
- **Why:** capacity planning, see [signals/capacity-planning.md](signals/capacity-planning.md).
- **PromQL:** `topk(20, cnpg_pg_table_size_total_bytes{cnpg_io_cluster="platform-db"})`

#### `pg_stat_user_indexes` `[per-db]`

- **What:** per-index scan counts and size.
- **Columns:** labels `datname, schemaname, relname, indexrelname`; counters
  `idx_scan`, `idx_tup_read`, `idx_tup_fetch`; gauge `index_bytes`.
- **Why:** unused indexes, see [signals/index-hygiene.md](signals/index-hygiene.md).
- **PromQL:** `cnpg_pg_stat_user_indexes_index_bytes and (cnpg_pg_stat_user_indexes_idx_scan == 0)`

### IO & waits

#### `pg_stat_io` `[cluster]`

- **What:** instance-wide IO by **backend type × object × context**
  (PG16+ view; PG18 adds the `*_bytes` columns). The labels are fixed enums, so
  the cardinality is bounded by design.
- **Columns:** labels `backend_type, object, context`; counters `reads`,
  `read_bytes`, `read_time`, `writes`, `write_bytes`, `write_time`, `extends`,
  `fsyncs`, `fsync_time`, `hits`, `evictions`, `reuses` (`*_time` live because
  `track_io_timing=on`).
- **Why:** answers the question `pg_stat_statements` (per-query) cannot:
  **who is doing the IO** (checkpointer vs autovacuum vs client backends)
  and whether shared buffers are under pressure (`evictions` climbing while
  `hits` flatten).
- **PromQL:**
  ```promql
  # Read ops/s by backend
  sum by (backend_type) (rate(cnpg_pg_stat_io_reads{cnpg_io_cluster="product-db"}[5m]))
  # Buffer pressure: evictions vs hits
  sum(rate(cnpg_pg_stat_io_evictions[5m])) / clamp_min(sum(rate(cnpg_pg_stat_io_hits[5m])), 1)
  ```
- **Alerts:** none yet, deliberately observe-first
  ([alert catalog § coverage gaps](../../../observability/alerting/alert-catalog.md#coverage-gaps--recommended-additions)).
  Board: `pg-io-waits`.

#### `pg_wait_events` `[cluster]`

- **What:** active backends grouped by `wait_event_type` (`Lock`, `IO`,
  `LWLock`, `Client`, … or `CPU` = running, no wait), sampled from
  `pg_stat_activity` at scrape time.
- **Columns:** label `wait_event_type`; gauge `active_backends`.
- **Why:** the trend of *where active sessions are stuck*. **Honest limit:**
  this is scrape-interval sampling, not `pg_wait_sampling` (that extension is
  not in the operand image, and no extension image for it is deployed): a
  wait that starts and ends between two scrapes is invisible.
- **PromQL:**
  ```promql
  sum by (wait_event_type) (cnpg_pg_wait_events_active_backends{cnpg_io_cluster="product-db"})
  ```
- **Alerts:** none; `CNPGBlockedQueries` already alerts on the `Lock` class
  via its own query. Board: `pg-io-waits`.

### Storage & checkpoints

Database size and checkpoint activity are served by CNPG's **built-in** default
queries. The custom `pg_database_size` and `pg_stat_checkpointer` queries were
removed (2026-07-18) as redundant (they shadowed a superset built-in):

- Database size → built-in `pg_database` → `cnpg_pg_database_size_bytes`
  (+ `cnpg_pg_database_xid_age` / `cnpg_pg_database_mxid_age`).
- Checkpoints → built-in `pg_stat_checkpointer` → `cnpg_pg_stat_checkpointer_checkpoints_req`
  / `_checkpoints_timed` / `_write_time` / `_sync_time` / `_buffers_written`
  (+ `_restartpoints_*`). Alert `CNPGCheckpointPressure`, runbook
  [CNPGCheckpointPressure](../../../runbooks/postgresql/CNPGCheckpointPressure.md).

### Authorization and CDC guards

#### `pg_role_membership`, `pg_role_config`, `pg_default_privileges`

- **What:** compare the live catalog with the declared
  [authorization](../authorization.md): membership options on each guarded edge,
  the migrators' `role=` setting, and each owner's default privileges.
  `pg_default_privileges` is `[per-db]` and covers every service database of the
  cluster; the other two are `[cluster]`.
- **Columns:** gauge `drift` in all three (1 = not the declared shape). Labels:
  `member, parent` (membership, with the gauges `present`, `admin_option`,
  `inherit_option`, `set_option`), `role` (config), `datname, objtype` (defaults).
- **PromQL:** `max by (cnpg_io_cluster, member, parent) (cnpg_pg_role_membership_drift)`
- **Alerts:** `CNPGRoleMembershipDrift`, `CNPGRoleConfigDrift`,
  `CNPGDefaultPrivilegesDrift`, and the two `…GuardMissing` rules
  (`role-membership-alerts.yaml`).
- **Runbooks:** [CNPGRoleMembershipDrift](../../../runbooks/postgresql/CNPGRoleMembershipDrift.md), [CNPGRoleConfigDrift](../../../runbooks/postgresql/CNPGRoleConfigDrift.md), [CNPGDefaultPrivilegesDrift](../../../runbooks/postgresql/CNPGDefaultPrivilegesDrift.md)

#### `cdc_standby_slots` `[cluster]` (product-db only)

- **What:** the PeerDB slots on each instance: synced copies, and stale copies a
  switchover left behind.
- **Columns:** gauges `in_recovery`, `synced`, `stale`.
- **PromQL:** `cnpg_cdc_standby_slots_synced and on (pod) (cnpg_cdc_standby_slots_in_recovery == 1)`
- **Alert:** `CDCStandbySlotsNotSynced`. Procedure:
  [check the old primary after a switchover](../cdc/operations.md#check-the-old-primary-after-a-switchover).

### Query telemetry pipeline

#### `pg_stat_ch` `[cluster]` (one target database)

- **What:** `pg_stat_ch_stats()`: the pg_stat_ch extension's shared-memory
  ring and ClickHouse export counters, one row per instance. Declared with a
  single `target_databases` entry (`product` / `user`) because the function
  reads cluster-wide shared memory and the extension's SQL objects exist only
  there; it carries a `datname` label that is not meaningful.
- **Columns:** counters `enqueued_events`, `dropped_events`, `exported_events`,
  `send_failures`, `dsa_oom_count`; gauges `queue_size`, `queue_usage_pct`,
  `last_success_age_seconds`, `last_error_age_seconds` (`-1` until the first
  success/error).
- **Why:** the extension drops events instead of slowing PostgreSQL, so these
  counters are the only evidence that the picture in ClickHouse is complete.
  The query events themselves are not metrics: they live in ClickHouse
  `pg_stat_ch.events_raw`, see [query-telemetry.md](query-telemetry.md).
- **PromQL:**
  ```promql
  # Capture vs delivery, per cluster
  sum by (cnpg_io_cluster) (rate(cnpg_pg_stat_ch_enqueued_events[5m]))
  sum by (cnpg_io_cluster) (rate(cnpg_pg_stat_ch_exported_events[5m]))
  # Loss in the last 10 minutes
  sum by (cnpg_io_cluster) (increase(cnpg_pg_stat_ch_dropped_events[10m]) + increase(cnpg_pg_stat_ch_send_failures[10m]))
  ```
- **Alerts:** `PgStatChExportFailing`, `PgStatChDroppingEvents`,
  `PgStatChNotExporting` (`pg-stat-ch-alerts.yaml`). Board:
  `postgresql-query-telemetry` → *Exporter health*.
- **Runbooks:** [PgStatChExportFailing](../../../runbooks/postgresql/PgStatChExportFailing.md), [PgStatChDroppingEvents](../../../runbooks/postgresql/PgStatChDroppingEvents.md), [PgStatChNotExporting](../../../runbooks/postgresql/PgStatChNotExporting.md)

**Note:** **Not custom queries.** Replication lag (`cnpg_pg_replication_lag`), WAL
(`cnpg_collector_pg_wal`), backups (`barman_cloud_cloudnative_pg_io_*`, from the Barman plugin),
xid/mxid age (`cnpg_pg_database_xid_age`/`mxid_age`), database size
(`cnpg_pg_database_size_bytes`), checkpoints (`cnpg_pg_stat_checkpointer_*`) and
per-database `pg_stat_database` come from CNPG's **built-in** collectors.
The full inventory is in [`builtin-metrics.md`](builtin-metrics.md).

**Note:** **No latency heatmap from metrics.** `pg_stat_statements` exposes totals +
calls only (no per-bucket histogram), so a query-latency distribution is not
derivable from these metrics: the boards chart mean/total exec time instead.
Server-side p50/p95/p99 over time come from the per-execution events in
ClickHouse ([query-telemetry.md](query-telemetry.md)), not from VictoriaMetrics.

## Writing a runbook from a custom query

Use this checklist when adding a new custom query or promoting a dashboard signal
to an alert. Template: [the runbook template](../../../_templates/runbook.md).

1. **Meaning:** state the SQL source view, metric name, threshold, and `for` duration.
2. **Impact:** what breaks for users (latency, errors, data risk).
3. **Diagnosis:** PromQL from the alert expr + drill-down; platform `kubectl exec`
   against `services/${CLUSTER}-rw`; name Grafana board row (`pg-maintenance` vs
   `pg-query-performance`).
4. **Mitigation:** safe ops first; link procedural docs under `docs/runbooks/postgresql/`.
5. **Wire:** add `runbook_url` on the rule, in `deep-signals-alerts.yaml` or in the chart rule file.

Placeholders: `$NAMESPACE` = `platform`|`product`, `$CLUSTER` =
`platform-db`|`product-db`. Filter PromQL with `cnpg_io_cluster`. For per-db
queries use `queryid` in tickets, not the full `query` label.

## Configuration reference

Custom queries live in a per-cluster ConfigMap referenced from the CNPG `Cluster`
`spec.monitoring.customQueriesConfigMap`. The two files are listed under
[Where it lives](#where-it-lives).

Each query:

```yaml
query_name:
  query: "SELECT ..."
  target_databases:          # optional — run per database and add a datname label
    - "user"
  metrics:
    - column_name:
        usage: "COUNTER|GAUGE|LABEL"
        description: "..."
```

- **`target_databases`:** the exporter runs the query once per listed database and
  labels the result with `datname`. Omit it for an instance-wide query
  (e.g. `pg_stat_activity_count`, `pg_blocking_queries`). The ConfigMap carries the
  `cnpg.io/reload: ""` label, so edits are hot-reloaded without a pod restart.
- **`usage`:** `LABEL` → Prometheus label; `COUNTER`/`GAUGE` → metric value.

## Verification

**Note:** **CNPG pod model.** No exporter sidecar: the instance manager serves `:9187`
from the `postgres` container; custom queries come from the ConfigMap, not a
mounted `queries.yaml`.

```bash
# New custom metrics present in the store (both clusters):
kubectl -n monitoring port-forward svc/vmsingle-victoria-metrics 8428:8428 &
curl -s 'http://localhost:8428/api/v1/label/__name__/values' | tr ',' '\n' \
  | grep -E 'cnpg_pg_(stat_statements|locks_count|blocking_queries|long_running_transactions|stat_progress_vacuum|stat_user_tables_autovacuum)'

# Straight from an instance's exporter:
kubectl exec -n platform platform-db-1 -c postgres -- \
  curl -s http://localhost:9187/metrics | grep '^cnpg_pg_long_running_transactions'
```

If a query is missing, check the instance-manager log for SQL errors and confirm
the ConfigMap is referenced:

```bash
kubectl logs -n platform platform-db-1 -c postgres | grep -i 'monitoring\|error'
kubectl get cluster -n platform platform-db -o jsonpath='{.spec.monitoring.customQueriesConfigMap}'
```

## Where it lives

| Object | File |
|---|---|
| `platform-db` custom queries ConfigMap | [`kubernetes/infra/configs/databases/clusters/platform-db/configmaps/monitoring-queries.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/configmaps/monitoring-queries.yaml) |
| `product-db` custom queries ConfigMap | [`kubernetes/infra/configs/databases/clusters/product-db/configmaps/monitoring-queries.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/configmaps/monitoring-queries.yaml) |

## Limits

| Item | Limit |
|---|---|
| payment, checkout, inventory, keycloak, temporal, temporal_visibility, peerdb_catalog | No per-db statement, table, index or vacuum metrics yet |

## Related

- [README.md](README.md): learning path and hub
- [`builtin-metrics.md`](builtin-metrics.md): CNPG built-in exporter + collector metrics
- [`alert-catalog.md`](../../../observability/alerting/alert-catalog.md#postgresql-cloudnativepg): PostgreSQL alerts (chart set + deep-signal set)
- [PostgreSQL runbook index](../../../runbooks/postgresql/README.md): per-alert runbooks
- [Database architecture](../architecture.md): database integration
- [`promql-guide.md`](../../../observability/metrics/promql-guide.md): PromQL functions and examples
