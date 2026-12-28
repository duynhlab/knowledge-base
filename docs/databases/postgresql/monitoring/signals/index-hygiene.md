---
type: reference
summary: "Index size and scan counts from pg_stat_user_indexes help identify candidates for tuning."
verified: "2026-12-28 homelab@958176b6"
---

# Index hygiene signals

The index hygiene signals come from the custom query `pg_stat_user_indexes`: per-index scan counts and size. **No alert** fires on them. Use them for periodic tuning and capacity reviews.

## Metrics

| Column | Metric | Usage |
|--------|--------|-------|
| `idx_scan` | `cnpg_pg_stat_user_indexes_idx_scan` | COUNTER (zero = unused) |
| `index_bytes` | `cnpg_pg_stat_user_indexes_index_bytes` | GAUGE |

## PromQL

```promql
# Unused indexes (never scanned since stats reset)
cnpg_pg_stat_user_indexes_index_bytes{cnpg_io_cluster="product-db"}
  and (cnpg_pg_stat_user_indexes_idx_scan == 0)

# Largest indexes
topk(20, cnpg_pg_stat_user_indexes_index_bytes{cnpg_io_cluster="product-db"})
```

## When to act

- `idx_scan == 0` on large indexes: candidate for drop after verifying no
  unique/FK constraint dependency (use `\d+` / catalog checks in psql).
- High `idx_scan` with poor query performance: wrong index or need composite
  index. Correlate with [pg-query-performance dashboard](../../../../observability/grafana/README.md)
  and [CNPGLowCacheHitRatio runbook](../../../../runbooks/postgresql/CNPGLowCacheHitRatio.md).

## Limits

| Item | Limit |
|---|---|
| Statistics | Counters survive a clean restart and reset after a crash, a restore or `pg_stat_reset()`. Each instance counts its own scans, so check the primary and the standbys, and check `stats_reset` in `pg_stat_database`, before dropping. |
| Partial indexes and FK indexes | May show low scan but are still required |

## Related

- [custom-metrics.md](../custom-metrics.md): the `pg_stat_user_indexes` custom query.
- [pg-query-performance dashboard](../../../../observability/grafana/README.md): query performance to correlate with.
- [CNPGLowCacheHitRatio runbook](../../../../runbooks/postgresql/CNPGLowCacheHitRatio.md): the alert for a low cache-hit ratio.
