---
type: reference
summary: "Dashboard trends help forecast PostgreSQL disk exhaustion without triggering alerts."
verified: "2026-12-28 homelab@958176b6"
---

# Capacity planning signals

The capacity planning signals are dashboard-only metrics: **no alert** fires on these series. Use them for trends, forecasting, and investigating disk runbooks when active in production. Database size comes from CNPG's **built-in** `pg_database` query; `pg_table_size` is a custom query (see [builtin-metrics.md](../builtin-metrics.md) / [custom-metrics.md](../custom-metrics.md)).

## Metrics

| Query | Metric | Labels |
|-------|--------|--------|
| `pg_database` (built-in) | `cnpg_pg_database_size_bytes` | `datname` |
| `pg_table_size` (custom) | `cnpg_pg_table_size_total_bytes`, `cnpg_pg_table_size_table_bytes` | `datname`, `schemaname`, `tablename` |

## PromQL

```promql
# Per-database growth
cnpg_pg_database_size_bytes{cnpg_io_cluster="product-db"}

# Largest tables
topk(20, cnpg_pg_table_size_total_bytes{cnpg_io_cluster="product-db"})
```

## When to act

- Steady growth: plan PVC expansion (production) or a VACUUM bloat check, see
  [CNPGAutovacuumFallingBehind](../../../../runbooks/postgresql/CNPGAutovacuumFallingBehind.md).
- Sudden spike: deploy regression, bulk import, or missing partition strategy.
- Kind: disk **alerts** inactive. Use these gauges manually.

## Limits

| Item | Limit |
|---|---|
| `pg_table_size` | Returns **top 30 tables** per target database only |

### target_databases gap

Per-db table metrics cover platform service DBs and product/cart/order only.
The other databases (`payment`, `checkout`, `inventory`, `keycloak`, `temporal`,
`temporal_visibility`, `peerdb_catalog`) appear in the built-in
`cnpg_pg_database_size_bytes` (cluster-wide `pg_database` query) but not in per-db
top-table lists until added to `target_databases` in the monitoring ConfigMap.

## Related

- [builtin-metrics.md](../builtin-metrics.md): the built-in `pg_database` query.
- [custom-metrics.md](../custom-metrics.md): the custom `pg_table_size` query.
- [CNPGAutovacuumFallingBehind](../../../../runbooks/postgresql/CNPGAutovacuumFallingBehind.md): the VACUUM bloat check.
