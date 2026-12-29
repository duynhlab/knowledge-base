---
type: reference
summary: "The PostgreSQL monitoring index links CloudNativePG metrics and custom queries to diagnostics and on-call procedures."
verified: "2026-12-29 homelab@3bf76ae5"
---

# PostgreSQL metrics and monitoring

CloudNativePG metrics, custom query signals, diagnostic workflows, and on-call
runbooks for the platform database layer.

| Quick facts | |
|---|---|
| Clusters | `platform-db` (ns `platform`), `product-db` (ns `product`), DR `product-db-replica` |
| Exporter | CNPG built-in `:9187` — prefix `cnpg_` (backup series: `barman_cloud_cloudnative_pg_io_*` from the Barman Cloud plugin) |
| Custom queries | One ConfigMap per operational cluster; the DR replica runs the default queries only ([list](custom-metrics.md)) |
| Per-db scope | platform: user, notification, shipping, review · product: product, cart, order |
| **Not in per-db queries** | platform: keycloak, temporal, temporal_visibility, peerdb_catalog · product: payment, checkout, inventory |
| Query events | one per execution, in ClickHouse `pg_stat_ch` via the pg_stat_ch extension — [query-telemetry.md](query-telemetry.md) |
| Alerts | The rules in `prometheusrules/postgres/` — [alert catalog § PostgreSQL (CloudNativePG)](../../../observability/alerting/alert-catalog.md#postgresql-cloudnativepg) |
| Runbooks | [postgresql/](../../../runbooks/postgresql/README.md) (one file per alert) |
| Dashboards | pg-query-performance, pg-maintenance, pg-io-waits, CloudNativePG Cluster Overview, postgresql-query-telemetry |

## Learning path

1. **Architecture** — scrape path + rule layout: [Scrape architecture & rule layout](#scrape-architecture--rule-layout)
   below; full VM topology in [victoriametrics.md](../../../observability/metrics/victoriametrics.md)
2. **Signals** — what each query measures and how to PromQL it:
   built-in metrics [builtin-metrics.md](builtin-metrics.md), custom queries
   [custom-metrics.md](custom-metrics.md)
3. **Runbooks** — per-alert Meaning / Impact / Diagnosis / Mitigation:
   [PostgreSQL runbook index](../../../runbooks/postgresql/README.md)
4. **Deep internals** — vendor-neutral PostgreSQL concepts:
   [PostgreSQL internals](../internals/README.md)
5. **Emergency** — cluster down triage (before runbook detail):
   [emergency recovery](../../../runbooks/postgresql/emergency-recovery.md)

## Document map

| Doc | Purpose |
|-----|---------|
| [builtin-metrics.md](builtin-metrics.md) | CNPG built-in metric inventory (default queries + collector) |
| [custom-metrics.md](custom-metrics.md) | Custom query reference, PromQL, alert/runbook links |
| [query-telemetry.md](query-telemetry.md) | Per-execution query events (pg_stat_ch → ClickHouse): percentiles over time, errors, top statements, exporter health |
| [signals/capacity-planning.md](signals/capacity-planning.md) | Database/table size signals (no alert) |
| [signals/index-hygiene.md](signals/index-hygiene.md) | Unused index detection (no alert) |

## Metric layers

| Layer | Metrics | Alerts |
|-------|---------|--------|
| CNPG built-in | `cnpg_collector_*`, `cnpg_pg_replication_lag`, `cnpg_pg_settings_*` | Chart rules (HA, offline, connections, …) |
| Barman Cloud plugin | `barman_cloud_cloudnative_pg_io_*` (backup timestamps, first recoverability point) | Backup rules (`backup-alerts.yaml`) |
| Custom queries | `cnpg_pg_stat_statements_*`, `cnpg_pg_blocking_queries_*`, `cnpg_pg_role_*`, … | Deep-signal, authorization-guard and CDC slot rules |
| pg_stat_ch export health | `cnpg_pg_stat_ch_*` (custom query); the events themselves are rows in ClickHouse, not metrics | `PgStatCh*` rules |
| PgDog pooler | `pgdog_*` via `:9090` | — (investigate via connection runbooks) |

Connection alerts and dashboards use built-in **`cnpg_backends_total`** and
**`cnpg_pg_settings_setting{name="max_connections"}`**; see the
[HighConnections runbook](../../../runbooks/postgresql/CNPGClusterHighConnectionsCritical.md).

## Scrape architecture & rule layout

Each CNPG cluster runs the built-in exporter on `:9187` (all series prefixed `cnpg_` —
built-in collectors plus custom queries referenced via `spec.monitoring.customQueriesConfigMap`),
scraped by a **per-cluster `PodMonitor`**. PgDog poolers expose OpenMetrics on `:9090` via a
`ServiceMonitor`. VMAgent scrapes both and remote-writes to VMSingle; VMAlert evaluates the
PostgreSQL `PrometheusRule`s. Full VM topology and rule pipeline:
[VictoriaMetrics](../../../observability/metrics/victoriametrics.md).

**Scraped clusters:** all three — `platform-db` (ns `platform`), `product-db` and
`product-db-replica` (ns `product`), each via its own `PodMonitor` selecting
`cnpg.io/cluster`. The DR replica was deliberately unscraped until it gained a
`ScheduledBackup`: the backup alerts read metrics, so an unscraped cluster
emits nothing and `PostgresBackupTooOld` can never fire for it — a scheduled
backup nobody watches. Expect `cnpg_io_cluster` values `platform-db`,
`product-db`, `product-db-replica`.

**Alert rules** — chart-generated per cluster under
`prometheusrules/postgres/{cnpg,cnpg-platform-db}/`, plus the hand-authored files
beside them (backup, deep signals, replication health, role membership, CDC,
pg_stat_ch and the DR cluster). Full catalog:
[alert-catalog § PostgreSQL (CloudNativePG)](../../../observability/alerting/alert-catalog.md#postgresql-cloudnativepg).

**Audit / query-plan logging** — `pgaudit` (`log: "ddl, write"`) and `auto_explain` write to CNPG
pod logs, tailed by the Vector DaemonSet into VictoriaLogs (no separate exporter):
[Vector, PostgreSQL pipeline](../../../observability/logging/vector.md#postgresql-pipeline).

## Related

- [Database integration guide](../architecture.md)
- [PgDog operations](../../../runbooks/postgresql/pooler-operations.md)
- [PromQL guide](../../../observability/metrics/promql-guide.md)
- [Metrics hub](../../../observability/metrics/README.md)
