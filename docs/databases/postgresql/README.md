---
type: hub
summary: "The database index connects PostgreSQL lessons with deployed cluster design and recovery procedures."
verified: "2026-12-28 homelab@958176b6"
---

# PostgreSQL

CloudNativePG manages PostgreSQL for the platform and commerce workloads.

## Choose a path

### Learn PostgreSQL

| Task | Start here |
|---|---|
| Study internals on deployed CNPG clusters | [14 chapters with a read-only lab each](./internals/README.md) |

### Understand this homelab

Follow this order after the relevant fundamentals chapter. Configuration claims
are checked against the manifests, not against a live cluster. Historical lab and
drill records keep the versions they measured.

| Order | Question | Canonical guide |
|---|---|---|
| 1 | What runs, and where do applications connect? | [Architecture](./architecture.md) |
| 2 | How does CNPG bootstrap, reconcile and handle failure? | [CloudNativePG](./cloudnativepg.md) |
| 3 | What limits concurrency, storage and recovery headroom? | [Storage and capacity](./storage-and-capacity.md) |
| 4 | Which connections, identities and privileges are allowed? | [Security and access](./security-and-access.md), then [role management](./declarative-role-management.md) |
| 5 | What changes when connections are pooled? | [Poolers](./poolers.md) |
| 6 | What must survive to recover data? | [Backup policy](./backup-policy.md), [DR](./disaster-recovery.md), then [targets and evidence](./reliability-targets.md) |
| 7 | How do we diagnose and change the platform? | [Troubleshooting](./observability-and-troubleshooting.md), then [maintenance](../../runbooks/postgresql/maintenance-and-upgrades.md) |
| 8 | How does data leave for analytics? | [Commerce CDC (PeerDB)](./cdc/README.md) |
| 9 | How do I check, recover or drill the CDC stream? | [Operate commerce CDC](./cdc/operations.md) |
| 10 | Which extensions are installed or allowed? | [Extensions](./extensions.md) |
| 11 | Which roles own, migrate and serve data on both clusters? | [Authorization](./authorization.md) (RFC-0029, ADR-088), then [evidence](./authorization-evidence.md) |
| 12 | Which metrics and signals are collected, and which alerts read them? | [Metrics and monitoring](./monitoring/README.md) |
| 13 | Where can I inspect per-execution events and server-side percentiles? | [pg_stat_ch and ClickHouse](monitoring/query-telemetry.md) |

### Operate and recover

| Need | Start here |
|---|---|
| Database is unavailable; cause unknown | [Emergency recovery](../../runbooks/postgresql/emergency-recovery.md) |
| Restart, upgrade, scale, expand storage or maintain a node | [Maintenance and upgrades](../../runbooks/postgresql/maintenance-and-upgrades.md) |
| Restore a backup or prove recovery | [Backup/restore](../../runbooks/postgresql/backup-restore.md), then [drills](../../runbooks/postgresql/restore-and-failover-drills.md) |
| Login breaks after a credential change | [Pooler operations](../../runbooks/postgresql/pooler-operations.md), then the owning [rotation runbook](../../runbooks/postgresql/procedures.md) |
| Assess remaining platform risks | [Review findings and follow-ups](./reference/platform-review.md) |
| Add a service database or bootstrap a DR replica | [Database runbooks](../../runbooks/postgresql/procedures.md) |
| Check measured RTO and data convergence | [GameDay drills](../../decisions/rfc/RFC-0021/gameday.md) |

### Reference and history

| Task | Reference |
|---|---|
| Compare operators and backup tools or study retired Zalando procedures | [Database reference](./reference/README.md) |
| Review why owner, migrator and runtime roles are split and migrations connect directly | [RFC-0029](../../decisions/rfc/RFC-0029/) for the design and [architecture](./architecture.md) for current routing |
| Assess independent failure domains | [Cross-region DR roadmap](./cross-region-dr.md) (**planned**, not deployed) |
| See the connection, recovery and CDC paths as diagrams | [Database architecture diagrams](./diagrams/README.md) |
| Find a design decision | [RFCs and ADRs](../../decisions/README.md) |

## Database inventory

| Item | Current state |
|---|---|
| **Operator** | CloudNativePG 1.30.2 |
| **PostgreSQL** | 18.7 on `platform-db`; 18.6 on `product-db` and its replica |
| **Operational clusters** | `platform-db`, `product-db` |
| **DR cluster** | `product-db-replica`: one instance, co-located recovery copy |
| **Poolers** | CNPG PgBouncer for `platform-db`; PgDog for `product-db`; a session-mode CNPG PgBouncer for CDC (`product-db-pooler-cdc`) |
| **CDC** | PeerDB mirrors `order`, `checkout`, `payment` into ClickHouse ([Commerce CDC](./cdc/README.md)) |
| **Backup** | Barman Cloud plugin to RustFS-compatible object storage |
| **Historical operator** | Zalando Postgres Operator: reference only, not deployed |

## References

- [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- [CloudNativePG 1.30 documentation](https://cloudnative-pg.io/docs/1.30/)
- [PgDog documentation](https://docs.pgdog.dev/)
