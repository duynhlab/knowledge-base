---
type: runbook
severity: critical
source: chart
status: inactive
status_note: on homelab
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterLogicalReplicationLaggingCritical

## Meaning

Receipt or apply lag **>300s**, or **>4 GiB** buffered, for **2 minutes**.

No cluster has a PostgreSQL subscription, and no monitoring query exports
`cnpg_pg_stat_subscription_*`, so this rule has no data.

## Impact

The publisher keeps the WAL that the subscription slot still needs, so the
**publisher's** disk can fill. Catch-up takes long.

## Diagnosis

See [CNPGClusterLogicalReplicationLagging.md](CNPGClusterLogicalReplicationLagging.md).

## Mitigation

Reduce the write load on the publisher if needed. Give the subscriber more
resources. Resync only if it cannot catch up.

## Escalation

**P1** when active in production.
