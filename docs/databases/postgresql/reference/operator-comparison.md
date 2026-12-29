---
type: reference
summary: "The comparison examines how CloudNativePG and the Zalando operator manage PostgreSQL on Kubernetes."
verified: "2026-12-29 homelab@3bf76ae5"
---

# PostgreSQL Kubernetes operators compared

This is a **conceptual** comparison of two PostgreSQL operators and keeps the
decision-making surface small. **The platform now runs CloudNativePG only**:
all Postgres was migrated off the Zalando operator, which is no longer deployed
(see [database architecture](../architecture.md)). Zalando is retained here purely for
comparison and learning.

## Executive summary

| Dimension | CloudNativePG | Zalando Postgres Operator |
|-----------|---------------|---------------------------|
| Repository status | Operator image `1.30.2`, repository pin | Last recorded operator `v1.15.1`, retired |
| HA model | CNPG operator + instance manager | Patroni inside Spilo pods |
| Pod model | Custom pod controller, no StatefulSets | StatefulSet-managed Spilo pods |
| Coordination | Kubernetes API | Patroni DCS via Kubernetes Endpoints/ConfigMaps |
| Backup model | Barman Cloud Plugin + `ObjectStore` CRs; `Backup` / `ScheduledBackup` use `method: plugin` | WAL-G built into Spilo |
| Best fit | Kubernetes-native, security-sensitive, DR-heavy deployments | Patroni-oriented teams, quick setup, auto secrets, established Spilo upgrade workflows |

The short version:

- Choose **CloudNativePG** when Kubernetes-native operations, security posture,
  declarative DR, replica clusters, and quorum-based failover matter most.
- Choose **Zalando** when you want the mature Patroni/Spilo operating model,
  built-in WAL-G, auto-generated secrets, PgBouncer, and in-place major version
  upgrade workflows.
- Running both is valid when different workloads have different operational
  requirements.

## Current homelab mapping

All clusters run on **CloudNativePG**:

| Cluster | Operator | Why |
|---------|----------|-----|
| `platform-db` | CloudNativePG | Consolidated platform cluster (`user`, `notification`, `shipping`, `review`, `keycloak`, `temporal`, `peerdb_catalog`); PostgreSQL 18.7; 3-node HA (sync quorum `ANY 1`); CNPG PgBouncer `Pooler` (`platform-db-pooler-rw`, ADR-026); Barman backups |
| `product-db` | CloudNativePG | Primary cluster for product, cart, order, checkout, inventory, and payment; PostgreSQL 18.6; sync quorum `ANY 1`; PgDog (`pgdog-product`); backup/PITR; DR replica |
| `product-db-replica` | CloudNativePG | DR replica cluster following the `product-db` object-store backup/WAL path |

## Architecture difference

```mermaid
flowchart TB
  subgraph cnpg ["CloudNativePG"]
    cnpgCr["Cluster CR"]
    cnpgOp["CNPG operator"]
    cnpgPod["PostgreSQL pod"]
    im["Instance Manager"]
    pgA["PostgreSQL"]
    cnpgCr --> cnpgOp
    cnpgOp --> cnpgPod
    cnpgPod --> im
    im --> pgA
    cnpgOp <--> k8sA["Kubernetes API"]
  end

  subgraph zalando ["Zalando"]
    zalCr["postgresql CR"]
    zalOp["Zalando operator"]
    sts["StatefulSet"]
    spilo["Spilo pod"]
    patroni["Patroni"]
    pgB["PostgreSQL"]
    zalCr --> zalOp
    zalOp --> sts
    sts --> spilo
    spilo --> patroni
    patroni --> pgB
    patroni <--> dcs["DCS Endpoints"]
  end
```

CloudNativePG keeps the PostgreSQL pod minimal and moves most lifecycle
orchestration into the operator and instance manager. Zalando delegates HA to
Patroni inside each Spilo pod, so failover can continue even if the operator is
temporarily unavailable.

## Decision matrix

| Requirement | Prefer CNPG | Prefer Zalando |
|-------------|:-----------:|:--------------:|
| Non-root/read-only-rootfs security posture | Yes | n/a |
| Native replica clusters for DR | Yes | Yes (Patroni standby cluster) |
| Quorum-based failover safety | Yes | n/a |
| Declarative databases, roles, extensions | Yes | Yes (`preparedDatabases`, `databases`, `users`) |
| Volume snapshot backups | Yes | n/a |
| Volume expansion | Yes | Yes (`storage_resize_mode`) |
| Patroni-native operational model | n/a | Yes |
| Pod-level failover without operator availability | n/a | Yes |
| Auto-generated database user secrets | n/a | Yes |
| Cross-namespace secret convenience | n/a | Yes |
| Operator-managed PgBouncer | Yes (`Pooler`) | Yes (`enableConnectionPooler`) |
| Offline in-place major version upgrades | Yes (`pg_upgrade`) | Yes |
| Operator UI | n/a | Yes |

## Production guidance

### Use CloudNativePG when

- The workload is new and can be designed around Kubernetes-native primitives.
- Security posture matters: non-root pods, read-only root filesystem, and
  capability dropping are required.
- You need replica clusters or distributed DR topology.
- You want declarative PostgreSQL extensions, roles, databases, and backup
  objects as Kubernetes resources.
- You can operate the CNPG operator as part of the database control plane.

### Use Zalando when

- Your team already knows Patroni and wants `patronictl` style operations.
- You value autonomous pod-level HA even when the operator is unavailable.
- Auto-generated secrets and cross-namespace secret delivery reduce platform
  complexity.
- Your existing in-place upgrade rehearsals and recovery procedures are
  built around Spilo. CNPG also supports offline in-place `pg_upgrade`; the
  difference is the operating procedure, not absence of the capability.
- Existing runbooks, dashboards, and team muscle memory are Patroni/Spilo based.

## Trade-off summary

| Operator | Strengths | Watch-outs |
|----------|-----------|------------|
| CloudNativePG | Kubernetes-native design, strong security posture, replica clusters, quorum failover, declarative resource model | Operator availability matters for failover orchestration; offline major upgrades require outage, extension compatibility and recovery rehearsal |
| Zalando | Mature Patroni/Spilo stack, autonomous failover, WAL-G, PgBouncer, auto secrets, in-place upgrades | Spilo allows privilege escalation by default and needs a custom image to run as non-root, StatefulSet constraints, no CNPG-style quorum failover |

## Related

### On this site

- [Maintenance guide](../../../runbooks/postgresql/maintenance-and-upgrades.md#postgresql-major-release-reference-not-a-scheduled-rollout): CNPG's offline `pg_upgrade` and alternative migration methods.
- [cloudnativepg.md](../cloudnativepg.md): CloudNativePG feature and operations deep dive. Use it for operator internals and feature details.
- [Replication and slots](../internals/12-replication-and-slots.md): Sync vs async replication and commit behavior.
- [Backup policy](../backup-policy.md): Deployed backup, WAL archiving, PITR, and retention policy.
- [disaster-recovery.md](../disaster-recovery.md): HA, DR, PITR, RTO, and RPO operating model. Production-ready DRP model for this homelab.

### External references

- [CloudNativePG 1.30 PostgreSQL upgrades](https://cloudnative-pg.io/docs/1.30/postgres_upgrades/): the upstream source for the offline `pg_upgrade`.
