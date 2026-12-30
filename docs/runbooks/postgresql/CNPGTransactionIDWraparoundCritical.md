---
type: runbook
severity: critical
source: deep-signal
clusters: "`platform-db`, `product-db`"
custom_queries: "— (built-in `cnpg_pg_database_xid_age`)"
grafana: pg-maintenance
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGTransactionIDWraparoundCritical

## Meaning

`age(datfrozenxid)` exceeds **1,500,000,000** for **10 minutes**. PostgreSQL
refuses new transaction IDs when fewer than three million are left before 2³¹
(about 2,147,000,000). Emergency intervention required.

## Impact

Imminent write shutdown on affected database(s). All mutating API paths for
services on that database fail. Reads and `VACUUM` continue to work.

## Diagnosis

Same as [CNPGTransactionIDWraparoundWarning.md](CNPGTransactionIDWraparoundWarning.md)
— execute immediately.

Find what holds the oldest transaction ID back. Run this on the primary:

```bash
kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -c postgres -- psql -c "
SELECT 'session' AS kind, pid::text AS name,
       greatest(age(backend_xid), age(backend_xmin)) AS xid_age
  FROM pg_stat_activity WHERE backend_xid IS NOT NULL OR backend_xmin IS NOT NULL
UNION ALL
SELECT 'prepared', gid, age(transaction) FROM pg_prepared_xacts
UNION ALL
SELECT 'slot', slot_name, greatest(age(xmin), age(catalog_xmin))
  FROM pg_replication_slots WHERE xmin IS NOT NULL OR catalog_xmin IS NOT NULL
ORDER BY xid_age DESC LIMIT 20;
"
```

```promql
max by (cnpg_io_cluster, datname) (cnpg_pg_database_xid_age)
```

## Mitigation

1. **Immediately** end what blocks vacuum, with IC approval: a session with
   `pg_terminate_backend(<pid>)`, a prepared transaction with `ROLLBACK PREPARED`.
   A slot named `_cnpg_*` or `peerflow_slot_*` has an owner; repair the standby or
   the CDC mirror before you think of a drop.
2. Run a plain, database-wide `VACUUM` as `postgres` on the primary. Do **not** use
   `VACUUM FREEZE` or `VACUUM FULL`: the first does more work than necessary, and
   the second needs a transaction ID.

   ```bash
   kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -c postgres -- \
     psql -U postgres -d <datname> -c "VACUUM (VERBOSE);"
   ```

3. Watch `pg_stat_progress_vacuum` and xid age until below warning threshold.
4. Open incident — follow
   [Emergency recovery](emergency-recovery.md).

## Escalation

**P0** — page database recovery owner and IC. Do not defer to next business day.
