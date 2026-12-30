---
type: runbook
severity: critical
source: chart
status: inactive
status_note: on homelab
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGClusterLogicalReplicationStoppedCritical

## Meaning

For **15 minutes** the subscription is disabled, or it is enabled with no worker
process and more than 0.1 GiB of backlog.

No cluster has a PostgreSQL subscription, and no monitoring query exports
`cnpg_pg_stat_subscription_*`, so this rule has no data.

## Impact

The subscriber gets no changes. The publisher keeps WAL for the slot, so its disk
can fill.

## Diagnosis

See [CNPGClusterLogicalReplicationStopped.md](CNPGClusterLogicalReplicationStopped.md).

## Mitigation

1. If the subscription is disabled on purpose, leave it and tell its owner.
2. If not, fix the cause and enable it: `ALTER SUBSCRIPTION <name> ENABLE;`. It
   continues from its slot when the slot still exists on the publisher.
3. If the slot is lost, a new subscription with a new initial copy is necessary.
   Coordinate this with the IC.

## Escalation

**P1** when active.
