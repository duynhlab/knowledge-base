---
type: runbook
severity: critical
source: "[`role-membership-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/role-membership-alerts.yaml) ([ADR-086](../../decisions/adr/ADR-086-guard-membership-options/))"
clusters: "`platform-db`, `product-db`"
custom_query: "`pg_role_membership` ([platform-db](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/configmaps/monitoring-queries.yaml), [product-db](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/configmaps/monitoring-queries.yaml))"
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGRoleMembershipDrift

## Meaning

Fires when `cnpg_pg_role_membership_drift` is 1 for **5 minutes**. A guarded
membership is missing, or its `ADMIN`, `INHERIT` or `SET` option differs from the
shape written in the query. CNPG `DatabaseRole.inRoles` models only the
membership's name: if CNPG recreates it, PostgreSQL defaults apply
(`ADMIN FALSE, INHERIT TRUE, SET TRUE`), and CNPG never checks the catalog
afterwards.

Guarded edges: `vault_rotator → <svc>_runtime` = `ADMIN TRUE, INHERIT FALSE, SET FALSE` · `<svc>_migrator → <svc>_owner` = `ADMIN FALSE, INHERIT FALSE, SET TRUE` · `db_authz → authz_admin` = `ADMIN FALSE, INHERIT TRUE, SET TRUE` ([ADR-088](../../decisions/adr/ADR-088-platform-owns-database-authorization/)). The services are notification,
user, shipping and review on `platform-db`, and product, inventory, cart, order,
checkout and payment on `product-db`.

## Impact

For `vault_rotator → <svc>_runtime`:

- **`ADMIN` lost, or the edge revoked:** OpenBAO can no longer rotate that
  service's password. The current credential keeps working; the next
  rotation fails.
- **`INHERIT` or `SET` gained:** the rotation administrator can read and write
  that service's data, which the edge is shaped to prevent.

For `<svc>_migrator → <svc>_owner`: without `SET`, the migrator cannot become the
owner, and the next migration fails. For `db_authz → authz_admin`: the role
catalog Job and pgroles can no longer apply roles and grants.

## Diagnosis

### PromQL

```promql
# Which edge, and which option
max by (cnpg_io_cluster, member, parent) (cnpg_pg_role_membership_drift)
max by (member, parent) (cnpg_pg_role_membership_present)
max by (member, parent) (cnpg_pg_role_membership_admin_option)
max by (member, parent) (cnpg_pg_role_membership_inherit_option)
max by (member, parent) (cnpg_pg_role_membership_set_option)
```

### psql

```bash
# Cluster from the alert label cnpg_cluster
export NAMESPACE=platform CLUSTER=platform-db   # or product and product-db
PRIMARY="$(kubectl get pod -n "$NAMESPACE" \
  -l "cnpg.io/cluster=$CLUSTER,cnpg.io/instanceRole=primary" \
  -o jsonpath='{.items[0].metadata.name}')"
kubectl exec -n "$NAMESPACE" "$PRIMARY" -c postgres -- psql -U postgres -d postgres -c "
SELECT member.rolname AS member, parent.rolname AS parent,
       grantor.rolname AS grantor,
       m.admin_option, m.inherit_option, m.set_option
  FROM pg_auth_members m
  JOIN pg_roles member  ON member.oid  = m.member
  JOIN pg_roles parent  ON parent.oid  = m.roleid
  JOIN pg_roles grantor ON grantor.oid = m.grantor
 WHERE member.rolname = 'vault_rotator';"   # the alert label member
```

PostgreSQL 16+ keeps one row per grantor. The query ORs the options across rows,
because any one grant is enough to confer the option.

Before repairing, find out why it drifted. Check whether a `DatabaseRole` was
recreated (`kubectl get databaserole -n "$NAMESPACE"`, events) or a manual `GRANT`
was run (the PostgreSQL log on the primary).

## Mitigation

The catalog CronJob restores a `<svc>_migrator → <svc>_owner` edge every 10
minutes. If it does not, read its last Job
([`CNPGRoleConfigDrift`](CNPGRoleConfigDrift.md#mitigation) shows how to re-run it).
Nothing restores the options of the other two edges. Do it on the primary as
`postgres`. Use the statement for the edge in the alert:

| Edge | Statement |
|---|---|
| `vault_rotator → <svc>_runtime` | `GRANT <svc>_runtime TO vault_rotator WITH INHERIT FALSE, SET FALSE, ADMIN TRUE;` |
| `db_authz → authz_admin` | `GRANT authz_admin TO db_authz WITH INHERIT TRUE, SET TRUE, ADMIN FALSE;` |

For example, for `notification`:

```bash
kubectl exec -n "$NAMESPACE" "$PRIMARY" -c postgres -- psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 -c \
  "GRANT notification_runtime TO vault_rotator WITH INHERIT FALSE, SET FALSE, ADMIN TRUE;"
```

If a second grantor's row still carries `INHERIT` or `SET`, revoke that grant:
`REVOKE <parent> FROM <member> GRANTED BY <grantor>`. Then run the
`GRANT` above again. The alert resolves within about a minute.

If `ADMIN` was missing for a while, check that the rotation of that service still
works: step 3 of [Rotate the `vault_rotator` credential](rotate-vault-rotator-credential.md#verification).

## Escalation

- Gained `INHERIT` / `SET`: treat it as a security incident. Find who changed it,
  then review what `vault_rotator` did in that service's database. pgAudit records
  DDL and writes only, so it does not show reads.
- Lost `ADMIN`: restore it in working hours; rotation is paused, not broken for
  traffic.
