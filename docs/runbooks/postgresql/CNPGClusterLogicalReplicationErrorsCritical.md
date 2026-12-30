---
type: runbook
severity: critical
source: chart
status: inactive
status_note: on homelab
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterLogicalReplicationErrorsCritical

## Meaning

≥5 logical replication errors (apply plus sync) on one subscription in
**5 minutes**. The rule has no waiting time.

No cluster has a PostgreSQL subscription, and no monitoring query exports
`cnpg_pg_stat_subscription_*`, so this rule has no data. PeerDB reads
`product-db` through publications and slots; see
[CDC operations](../../databases/postgresql/cdc/README.md#operations).

## Impact

Persistent replication failure — manual intervention required.

## Diagnosis

On the subscriber. The error text is in the PostgreSQL log, not in a catalog view:

```bash
kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -c postgres -- psql -c \
  "SELECT subname, apply_error_count, sync_error_count FROM pg_stat_subscription_stats;"
kubectl logs -n "$NAMESPACE" -l "cnpg.io/cluster=$CLUSTER,cnpg.io/instanceRole=primary" \
  -c postgres --tail=500 | grep -i 'logical replication'
```

See also [CNPGClusterLogicalReplicationErrors.md](CNPGClusterLogicalReplicationErrors.md).

## Mitigation

Fix the cause first (schema drift, a conflicting row, permissions). The worker
retries on its own. Drop and recreate the subscription only as a last step:
`DROP SUBSCRIPTION` also drops its slot on the publisher, and a new initial copy
conflicts with rows that are still in the target tables.

## Escalation

**P1** when rule is active in production.
