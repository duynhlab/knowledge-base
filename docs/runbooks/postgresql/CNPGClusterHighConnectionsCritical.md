---
type: runbook
severity: critical
source: "chart ([`cluster-high_connection-critical.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/cnpg/cluster-high_connection-critical.yaml))"
clusters: "`platform-db`, `product-db`"
custom_queries: "— (built-in `cnpg_backends_total` + `cnpg_pg_settings_setting{name=\"max_connections\"}`)"
grafana: "CloudNativePG, pg-maintenance"
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterHighConnectionsCritical

## Meaning

Fires when a CNPG instance uses **>95%** of `max_connections` for **5 minutes**:

```promql
sum by (pod) (cnpg_backends_total) /
max by (pod) (cnpg_pg_settings_setting{name="max_connections"}) * 100 > 95
```

`max_connections` is 200 on both clusters. The rule reads the built-in
`cnpg_backends_total`, which also counts replication connections. Those use
`max_wal_senders` slots, not `max_connections`, so the real usage is a little
lower than the alert value.

## Impact

PostgreSQL keeps the last 3 connections for superusers. Applications are refused
from there on (`FATAL: remaining connection slots are reserved for roles with the
SUPERUSER attribute`), and at 100% everybody is refused (`FATAL: sorry, too many
clients already`). Sessions that are open continue. The poolers queue clients
that need a new server connection.

## Diagnosis

### PromQL

```promql
# Chart alert ratio per pod
sum by (pod, cnpg_io_cluster) (cnpg_backends_total)
/ max by (pod, cnpg_io_cluster) (cnpg_pg_settings_setting{name="max_connections"})
* 100

# Without replication connections (standbys, PeerDB), by pod
sum by (pod, cnpg_io_cluster) (cnpg_backends_total{usename!~"streaming_replica|peerdb_.*"})

# By state (idle in transaction often the culprit)
sum by (datname, state) (cnpg_pg_stat_activity_count_count{cnpg_io_cluster="$CLUSTER"})
```

### Grafana

- **CloudNativePG** — Session States
- **PostgreSQL — Maintenance (CNPG)** (`pg-maintenance`) — Idle-in-tx sessions

### kubectl / psql

```bash
export NAMESPACE=platform   # or product
export CLUSTER=platform-db  # or product-db

kubectl get pods -n "$NAMESPACE" -l "cnpg.io/cluster=$CLUSTER"
kubectl top pods -n "$NAMESPACE" -l "cnpg.io/cluster=$CLUSTER"

kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -- psql -c "
SELECT datname, usename, state, count(*)
FROM pg_stat_activity
WHERE backend_type = 'client backend'
GROUP BY 1, 2, 3
ORDER BY count DESC;
"

kubectl exec -n "$NAMESPACE" "services/${CLUSTER}-rw" -- psql -c "
SHOW max_connections;
SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend';
"
```

**Poolers** (most services connect through one, not direct):

```bash
# product-db: PgDog
kubectl logs -n product deploy/pgdog-product -c pgdog --tail=50
# platform-db: PgBouncer
kubectl logs -n platform -l cnpg.io/poolerName=platform-db-pooler-rw --tail=50
```

```promql
# PgDog: clients that wait, and server connections in use
sum by (database) (pgdog_cl_waiting{namespace="product"})
sum by (database) (pgdog_sv_active{namespace="product"})
```

**Direct connections (exceptions):**

- Every product-db service, payment included (client TLS), uses PgDog for
  runtime traffic. See
  [PgDog operations](pooler-operations.md).
- Temporal, Keycloak and the PeerDB catalog connect direct to
  `platform-db-rw:5432`. OpenBAO connects direct to both clusters.
- **Init/migration jobs** connect direct to `-rw:5432`.

## Mitigation

1. **Reduce connection churn** — verify app pool sizes (`pgxpool` max conns) are
   not excessive; both service poolers use transaction pooling.
2. **Clear idle / idle-in-transaction sessions** — see
   [CNPGIdleInTransaction.md](CNPGIdleInTransaction.md).
3. **Increase `max_connections`** only as a temporary measure. Change it in the
   cluster's `instance.yaml` in Git; Flux reverts a live edit. The change
   **restarts every instance**, the primary included. For `product-db`, raise it
   on `product-db-replica` first, because recovery there pauses when its value is
   lower than the primary's. Memory must absorb `work_mem` (32 MB) for each sort
   or hash in each session.
4. **Do not add pooler replicas** for this alert. Each PgDog replica can open 30
   server connections for each database, so a new replica adds backends. Lower
   `poolSize` in Git if the poolers hold too many connections.
5. **Do not** disable PgDog to "free connections" — that increases direct
   backend count.

## Escalation

- **Immediate** if apps report connection failures — treat as P1 alongside
  [CNPGClusterOffline.md](CNPGClusterOffline.md) triage if errors are widespread.
- Link [Emergency recovery](emergency-recovery.md) if
  the cluster is unreachable, not merely saturated.
