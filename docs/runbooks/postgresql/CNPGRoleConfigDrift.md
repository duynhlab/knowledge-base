---
type: runbook
severity: critical
source: "[`role-membership-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/role-membership-alerts.yaml) ([ADR-088](../../decisions/adr/ADR-088-platform-owns-database-authorization/))"
clusters: "`platform-db`, `product-db`"
custom_query: "`pg_role_config` ([platform-db](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/configmaps/monitoring-queries.yaml), [product-db](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/configmaps/monitoring-queries.yaml))"
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGRoleConfigDrift

## Meaning

Fires when `cnpg_pg_role_config_drift` is 1 for **15 minutes**: a guarded
migrator is missing, or its session defaults (`pg_roles.rolconfig`) are not
exactly `role=<svc>_owner`. The role catalog CronJob restores the value every
10 minutes, so a drift that lasts 15 minutes outlived at least one run. Then the CronJob is failing, or
something rewrites the value faster than it.

Guarded roles, each `<svc>_migrator` = `{role=<svc>_owner}`:

- `platform-db`: `review`, `user`, `shipping`, `notification`
- `product-db`: `product`, `inventory`, `cart`, `order`, `checkout`, `payment`

## Impact

The migrator no longer becomes the owner at login. The next migration either
fails (it has no rights of its own) or, if someone granted it rights directly,
creates objects owned by the migrator that the runtime cannot use and that the
owner's default privileges never reach.

## Diagnosis

```bash
# Cluster from the alert label cnpg_cluster
export NAMESPACE=platform CLUSTER=platform-db   # or product and product-db
PRIMARY="$(kubectl get pod -n "$NAMESPACE" \
  -l "cnpg.io/cluster=$CLUSTER,cnpg.io/instanceRole=primary" \
  -o jsonpath='{.items[0].metadata.name}')"
```

```bash
kubectl exec -n "$NAMESPACE" "$PRIMARY" -c postgres -- psql -U postgres -d postgres -c \
  "SELECT rolname, rolinherit, rolconfig FROM pg_roles WHERE rolname LIKE '%\_migrator';"
kubectl -n "$NAMESPACE" get cronjob,jobs -l "app.kubernetes.io/name=${CLUSTER}-authz"
```

A failed catalog Job (`KubeJobFailed`) is the usual cause; its log names the
statement. An `ALTER ROLE … RESET` in the PostgreSQL log points at a person.

## Mitigation

Re-run the catalog; it restores `role=`:

```bash
JOB="authz-manual-$(date +%s)"
kubectl -n "$NAMESPACE" create job --from="cronjob/${CLUSTER}-authz" "$JOB"
kubectl -n "$NAMESPACE" logs -f "job/$JOB"
```

The alert resolves within about a minute after the value is right. If the
run fails, fix what its log names (see
[`authorization.md`](../../databases/postgresql/authorization.md#the-role-catalog-job)).

## Escalation

An unexplained `rolconfig` change on a migrator is a change to who owns new
objects: find who made it before closing.
