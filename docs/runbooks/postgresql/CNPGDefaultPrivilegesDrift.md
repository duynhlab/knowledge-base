---
type: runbook
severity: critical
source: "[`role-membership-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/role-membership-alerts.yaml) ([ADR-088](../../decisions/adr/ADR-088-platform-owns-database-authorization/))"
clusters: "`platform-db`, `product-db`"
custom_query: "`pg_default_privileges` ([platform-db](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/configmaps/monitoring-queries.yaml), [product-db](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/configmaps/monitoring-queries.yaml)), per database in `target_databases`"
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGDefaultPrivilegesDrift

## Meaning

Fires when `cnpg_pg_default_privileges_drift` is 1 for **15 minutes**: the
owner's default privileges for an object type (`objtype`: `r` table, `S`
sequence, `f` function) in that database are missing, or the entry for the
runtime is not exactly the declared one. For functions, a `PUBLIC` entry also
counts. An extra entry for another role is not detected. The role catalog CronJob (Job-owned databases) or the pgroles
policy restores them; a drift that outlives them means the reconciler is
failing.

Guarded entries: per database `<svc>`: tables `<svc>_runtime=arwd/<svc>_owner`, sequences `<svc>_runtime=rU/<svc>_owner` (schema `public`), functions `<svc>_owner=X/<svc>_owner` with no PUBLIC entry (global).

| Cluster | Databases | Applied by |
|---|---|---|
| `platform-db` | `review` | The role catalog Job |
| `platform-db` | `user`, `shipping`, `notification` | pgroles |
| `product-db` | `product`, `inventory`, `cart`, `order`, `checkout`, `payment` | pgroles |

## Impact

- Missing table/sequence entry: the next migration's tables are unreadable by
  the runtime; the service fails on its new feature.
- Extra rights (for example `TRUNCATE`, `D`): the runtime gets more than CRUD
  on every future table.
- Function entry missing or PUBLIC present: every new function is executable by
  every login.

## Diagnosis

```bash
# Cluster from the alert label cnpg_cluster
export NAMESPACE=platform CLUSTER=platform-db   # or product and product-db
PRIMARY="$(kubectl get pod -n "$NAMESPACE" \
  -l "cnpg.io/cluster=$CLUSTER,cnpg.io/instanceRole=primary" \
  -o jsonpath='{.items[0].metadata.name}')"
DB=review   # alert label datname
```

```bash
kubectl exec -n "$NAMESPACE" "$PRIMARY" -c postgres -- psql -U postgres -d "$DB" -c \
  "SELECT pg_get_userbyid(defaclrole), defaclnamespace::regnamespace, defaclobjtype, defaclacl FROM pg_default_acl;"
kubectl -n "$NAMESPACE" get cronjob,jobs -l "app.kubernetes.io/name=${CLUSTER}-authz"
```

## Mitigation

For `review`, re-run the catalog:

```bash
JOB="authz-manual-$(date +%s)"
kubectl -n "$NAMESPACE" create job --from="cronjob/${CLUSTER}-authz" "$JOB"
kubectl -n "$NAMESPACE" logs -f "job/$JOB"
```

The catalog adds missing rights. It does **not** remove extra default rights of
the runtime. If the entry has more than the declared set, remove it first, then
re-run the catalog (use `SEQUENCES` for `objtype` `S`):

```bash
kubectl exec -n platform "$PRIMARY" -c postgres -- psql -U postgres -d review -c \
  "ALTER DEFAULT PRIVILEGES FOR ROLE review_owner IN SCHEMA public REVOKE ALL ON TABLES FROM review_runtime;"
```

For a pgroles-owned database, read the policy's status and its latest plan. The
policy reconciles every 5 minutes and also revokes rights it does not declare:

```bash
kubectl -n "$NAMESPACE" get postgrespolicy,postgrespolicyplan
kubectl -n "$NAMESPACE" describe postgrespolicy "${CLUSTER}-${DB}"
```

## Escalation

Extra rights or a PUBLIC `EXECUTE` default are an access change; find who made
it before closing.
