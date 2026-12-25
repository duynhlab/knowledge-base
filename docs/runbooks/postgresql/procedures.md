---
type: runbook
summary: "Database procedures cover CloudNativePG, PgDog, backup recovery and service database access."
---

# Database runbooks

Task-focused operations and troubleshooting for CloudNativePG clusters, PgDog
poolers, backups, and RFC-0012 service-database lifecycle.

## Day-2 operations

| When to use | Runbook |
|---|---|
| Restart, upgrade, scale, expand storage or maintain a node | [maintenance-and-upgrades.md](./maintenance-and-upgrades.md) |
| Add a service database to `product-db` (RFC-0012 triplet) | [add-service-database.md](./add-service-database.md) |
| Rotate a service database password (forced or emergency; both clusters) | [rotate-cnpg-service-password.md](./rotate-cnpg-service-password.md) |
| Rotate the privileged `platform-db` OpenBAO database administrator | [rotate-vault-rotator-credential.md](./rotate-vault-rotator-credential.md) |
| Unknown database outage or recovery path | [emergency-recovery.md](./emergency-recovery.md) |
| Pooler ops — PgDog (`pgdog-product`) + CNPG PgBouncer (`platform-db-pooler-rw`) | [pooler-operations.md](./pooler-operations.md) |
| Bootstrap or promote `product-db-replica` | [cnpg-dr-replica-bootstrap.md](./cnpg-dr-replica-bootstrap.md) |
| Backup health, manual backup, restore, PITR | [backup-restore.md](./backup-restore.md) |
| Rehearse restore, failover, or DR promotion | [restore-and-failover-drills.md](./restore-and-failover-drills.md) |

## Related

- [homelab-troubleshooting skill](repo:homelab/.agents/skills/homelab-troubleshooting/SKILL.md) — how agents route a database incident here; state changes need approval
- [Database hub](../../databases/postgresql/README.md)
- [Emergency recovery](./emergency-recovery.md) — start here when a cluster is down
- [PostgreSQL alert runbooks](README.md) — per-alert on-call guides
- [Backup policy](../../databases/postgresql/backup-policy.md) — current schedule and retention
