---
type: explanation
summary: "The PostgreSQL recovery plan defines how to respond to data loss and restore database service."
verified: "2026-12-29 homelab@3bf76ae5"
---

# PostgreSQL disaster recovery plan

This page defines the PostgreSQL disaster recovery plan (DRP) for the platform
and is the system of record for recovery paths and DR topology. The platform is
the concrete implementation, but the structure is written as a production-ready
operating standard that can be applied to a real environment after the known
gaps are closed. Targets and measured evidence belong to
[reliability targets](./reliability-targets.md); commands belong to runbooks.

## How it works

### Core DRP concepts

| Concept | Meaning | Protects against | Does not protect against |
|---------|---------|------------------|--------------------------|
| HA failover | Promote an already-running replica after primary failure | Pod, node, process, or primary PVC failure | Bad writes, `DROP TABLE`, corruption replicated to standbys |
| DR promotion | Promote a separate replica cluster after losing the primary cluster/site | Cluster/site failure | Logical corruption unless recovered to a clean point |
| PITR | Restore base backup, then replay WAL to a chosen time/LSN | Human error, bad migration, accidental delete | Very short RTO unless restore is automated and tested |
| Logical restore | Restore selected database/schema/table from dump | Selective recovery and migrations | Full-cluster RTO/RPO targets |
| Reporting clone | Restore or replicate to a separate read workload | Query isolation for data team | Strict freshness unless streaming-based |

Replication copies the current state. PITR preserves history. If an engineer
runs `DROP TABLE` on the primary, the HA replicas will also receive that WAL.
The correct recovery path is PITR or selective restore, not HA failover.

### Standby taxonomy

```mermaid
flowchart TB
  incident["What do you need?"]
  incident --> ha["Fast failover for primary pod failure"]
  incident --> dr["Recover when primary cluster is lost"]
  incident --> pitr["Undo bad data change"]
  incident --> reporting["Isolated reads for data team"]

  ha --> hotStandby["In-cluster hot standby or replica"]
  dr --> replicaCluster["DR replica cluster"]
  pitr --> restoreCluster["PITR restore cluster"]
  reporting --> reportingClone["Reporting clone or read replica"]

  hotStandby --> cnpgInstances["CNPG spec.instances > 1"]
  replicaCluster --> cnpgReplica["CNPG replica.enabled true"]
  restoreCluster --> recoveryTarget["bootstrap.recovery.recoveryTarget"]
```

#### In-cluster HA standby

An HA standby is an already-running PostgreSQL replica inside the same database
cluster. In CNPG, additional `spec.instances` become replicas managed by the
operator. They can receive streaming WAL, serve read-only traffic via `-r` /
`-ro` services, and be promoted during failover.

In `product-db`, the HA posture is 3 instances with synchronous quorum `ANY 1`.
The guarantee is "at least one reachable synchronous standby must acknowledge",
not "every replica is synchronous at all times".

#### DR standby / replica cluster

A DR standby is a separate cluster. `product-db-replica` follows `product-db` from
RustFS object-store backups and archived WAL. It is a DR target, not part of
the normal application write path.

#### PITR restore cluster

A PITR restore cluster is created to recover to a specific timestamp or LSN.
It is the correct tool for bad migrations, accidental deletes, or logical
corruption.

#### Reporting clone

A reporting clone is a non-incident read target. It can be restored from backup
or maintained as a replica cluster. It protects the production write path from
expensive analytical queries, but its data freshness must be documented.

### Current recovery topology

This diagram answers which recovery mechanisms protect each operational
cluster. The canonical client and pooler topology remains in
[database architecture](./architecture.md).

```mermaid
flowchart LR
    Platform["platform-db<br/>3-instance synchronous HA"]
    Product["product-db<br/>3-instance synchronous HA"]
    PlatformStore[("platform-db<br/>base backups + WAL")]
    ProductStore[("product-db<br/>base backups + WAL")]
    DR["product-db-replica<br/>continuous recovery"]
    PlatformRestore["Isolated restore / PITR"]
    ProductRestore["Isolated restore / PITR"]

    Platform -->|"archive"| PlatformStore
    Product -->|"archive"| ProductStore
    PlatformStore -->|"restore"| PlatformRestore
    ProductStore -->|"restore"| ProductRestore
    ProductStore -->|"replay"| DR

    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    class Platform,Product platform;
    class PlatformStore,ProductStore data;
    class DR,PlatformRestore,ProductRestore worker;
```

Runtime health is deliberately not copied into this design page. Inspect it with
the [emergency recovery](../../runbooks/postgresql/emergency-recovery.md) and
[backup/restore](../../runbooks/postgresql/backup-restore.md) runbooks; retain measured outcomes
in the [drill record](../../runbooks/postgresql/restore-and-failover-drills.md).

### Backup and WAL flow

```mermaid
sequenceDiagram
  participant Sched as ScheduledBackup
  participant CNPG as CNPG Operator
  participant Primary as product-db Primary
  participant Barman as Barman Cloud
  participant RustFS as RustFS
  participant DR as product-db-replica

  Sched->>CNPG: Create Backup resource
  CNPG->>Primary: Run online physical backup
  Primary->>Barman: Upload base backup
  Barman->>RustFS: Put base backup objects
  Primary->>Barman: Archive completed WAL segments
  Barman->>RustFS: Put WAL objects
  DR->>RustFS: Poll and fetch WAL
  DR->>DR: Replay WAL in recovery
```

## Production-ready DRP baseline

A production DRP must define:

- Ownership: who declares the incident, approves restore/promotion, executes recovery, and validates service health.
- RTO/RPO targets by data criticality.
- Backup and WAL archiving controls.
- Restore drills with measured RTO and retained evidence.
- Monitoring for backup age, WAL archival failure, replication lag, object-store reachability, and DR replica health.
- A clear decision tree for HA failover, DR promotion, PITR restore, and logical/selective restore.

### Ownership

| Responsibility | Production baseline |
|----------------|---------------------|
| Incident commander | Owns incident declaration, timeline, communication, and go/no-go decisions |
| Database recovery owner | Executes backup validation, restore, PITR, or promotion steps |
| Service owner | Validates app behavior and smoke tests after recovery |
| Security owner | Reviews secret access, object-store access, and audit evidence |
| Change approver | Approves DR promotion or write-path cutover |

### RTO/RPO policy

| Data class | Example | Production baseline |
|------------|---------|---------------------|
| Critical transactional | `order`, cart checkout path | Zero-loss HA objective subject to surviving WAL and promotion safety; DR RPO depends on recoverable archived WAL, not just archive interval; RTO measured by drills |
| Important user-facing | identity and user profiles | Small RPO may be acceptable if documented; restore must be tested |
| Supporting/non-critical | notification, shipping metadata, review | RPO/RTO can be looser, but owner must accept impact |
| Analytics/reporting | reporting clone | Freshness SLA instead of failover RPO |

### Control baseline

| Control | Current platform state | Production baseline |
|---------|-----------------------|---------------------|
| Backup type | Physical backup + WAL archive | Same, plus immutable/versioned off-cluster object store |
| Restore drills | Two recorded in August 2026: a `product-db` PITR and a planned switchover ([drill evidence](#known-gaps-and-next-improvements)); no recurring cadence yet | Monthly or quarterly, with measured RTO evidence |
| Object-store credentials | One RustFS identity for backup writes and restore reads on all three clusters | Separate backup writer and restore reader identities |
| DR location | Same Kubernetes cluster | Separate cluster/region/failure domain |
| Change control | GitOps manifests | GitOps plus explicit incident/change approval |
| Evidence | Manual command output | Stored drill record with backup ID, timestamps, validation, and final RTO/RPO |

## RPO/RTO matrix

| Scenario | Primary recovery path | Expected RPO | Expected RTO | Verification status |
|----------|-----------------------|--------------|--------------|---------------------|
| `product-db` primary pod crash | CNPG HA failover | Zero-loss objective if acknowledged WAL survives on the promoted candidate | Not measured | Requires drill. DR-2026-08-B measured a planned switchover (11.4 s, RPO 0), not a crash |
| `product-db` replica failure | CNPG recreates or resyncs replica | 0 for primary writes | No failover needed | Requires drill |
| All `product-db` replicas unavailable | With `dataDurability: required`, synchronous commits can block until an eligible standby returns | Depends on sync availability | No failover capacity until repaired | Requires drill |
| Entire `product-db` cluster lost | Promote `product-db-replica` or restore to new cluster | Bounded by WAL archive/replay lag | Not measured | Requires drill |
| Accidental `DROP TABLE` | PITR restore to timestamp before change | Depends on chosen target | Restore time plus validation | Recorded on `product-db`: DR-2026-08-A, 2 m 12 s to a validated throwaway cluster |
| RustFS outage | Keep local primary running; archive backlog risk grows | Risk grows if WAL cannot archive | Depends on object-store recovery | `CNPGWALArchiveFailing` and the backup alerts watch it; requires drill |
| `platform-db` primary pod crash | CNPG HA failover | Zero-loss objective if acknowledged WAL survives on the promoted candidate | Not measured | Requires drill |
| `platform-db` whole cluster lost | Barman restore-to-new-cluster | Since last WAL archive | Manual restore time | Requires drill |

```mermaid
flowchart LR
  lastBackup["Last successful base backup"]
  lastWal["Last archived WAL"]
  incident["Incident time"]
  restorePoint["Chosen restore point"]
  serviceBack["Service validated"]

  lastBackup --> lastWal
  lastWal --> incident
  incident --> restorePoint
  restorePoint --> serviceBack
  lastWal -. "RPO gap" .-> incident
  incident -. "RTO duration" .-> serviceBack
```

## Recovery decision flow

```mermaid
flowchart TB
  start["Incident or request"]
  primaryDown["Primary pod or node down?"]
  wholeClusterLost["Whole primary cluster lost?"]
  badData["Bad data change or corruption?"]
  reportingNeed["Need isolated reporting reads?"]

  start --> primaryDown
  primaryDown -->|"yes"| haFailover["Use automatic HA failover"]
  primaryDown -->|"no"| wholeClusterLost
  wholeClusterLost -->|"yes"| drPromotion["Promote DR replica or restore to new cluster"]
  wholeClusterLost -->|"no"| badData
  badData -->|"yes"| pitr["Perform PITR restore"]
  badData -->|"no"| reportingNeed
  reportingNeed -->|"yes"| reportingClone["Create or use reporting clone"]
  reportingNeed -->|"no"| investigate["Continue investigation"]

  haFailover --> validate["Validate database and app"]
  drPromotion --> validate
  pitr --> validate
  reportingClone --> validate
```

## Runbook ownership

This page owns policy and recovery-path selection. Commands and mutable
procedures have one operational owner:

| Situation | Runbook |
|---|---|
| Failure mode is not yet known | [Emergency recovery](../../runbooks/postgresql/emergency-recovery.md) |
| Check backup health, create a backup, or restore/PITR | [Backup and restore](../../runbooks/postgresql/backup-restore.md) |
| Rehearse failover, restore, or DR promotion | [Restore and failover drills](../../runbooks/postgresql/restore-and-failover-drills.md) |
| Bootstrap or rebuild the DR replica | [CNPG DR replica bootstrap](../../runbooks/postgresql/cnpg-dr-replica-bootstrap.md) |

The following sequence captures the approval and routing boundary for a DR
promotion; executable steps remain in the runbooks.

### DR promotion outline

```mermaid
sequenceDiagram
  participant IC as Incident Commander
  participant DBO as Database Owner
  participant DR as product-db-replica
  participant PgDog as PgDog
  participant App as Application

  IC->>DBO: Declare primary cluster loss
  DBO->>DR: Verify recovery state and last replay point
  DBO->>DR: Promote DR cluster
  DBO->>PgDog: Update routing to DR primary
  App->>PgDog: Reconnect and smoke test
  DBO->>IC: Report RTO/RPO and validation evidence
```

Go/no-go checks before promotion:

- Confirm the primary cluster is unavailable or must not accept writes.
- Confirm no split-brain risk.
- Confirm the DR replica replay point is acceptable.
- Get incident commander approval.

## Compliance and evidence checklist

Capture the following for every restore or DR drill:

- Incident or drill ID.
- Start and end timestamps.
- Cluster name and namespace.
- Backup ID and backup completion time.
- Recovery target timestamp or LSN.
- WAL archive health output.
- Restore or promotion command output.
- Schema validation.
- Row-count validation for critical tables.
- Application smoke test result.
- Final measured RTO and RPO.
- Deviations, gaps, and follow-up actions.

## On this platform

The authoritative cluster inventory is in [database architecture](./architecture.md).
For recovery, the important distinction is that `platform-db` and `product-db`
have local synchronous HA, while only `product-db` has a separate
object-store-fed replica cluster.

### CNPG DRP: `platform-db`

`platform-db` is a 3-node CloudNativePG cluster with synchronous quorum `ANY 1` and
a CNPG PgBouncer `Pooler` (`platform-db-pooler-rw`, ADR-026): the same HA
posture as `product-db`, which pools through PgDog instead. Its DR path is the
Barman Cloud Plugin backup at `s3://pg-backups-cnpg/platform-db/` (restore-to-new-cluster).
Temporal persistence (`temporal`, `temporal_visibility`) lives on this cluster and
connects **directly** to `platform-db-rw.platform:5432` (no pooler).

Consolidated from the former `auth-db`, `shared-db`, and `temporal-db` clusters
(RFC-0018). No separate platform DR replica cluster in this RFC: HA + Barman PITR only.

### CNPG DRP: `product-db` and `product-db-replica`

`product-db` is configured with:

- 3 instances.
- Synchronous replication quorum: `method: any`, `number: 1`, `dataDurability: required`.
- `archive_timeout: 5min`.
- Physical backups and WAL archiving to `s3://pg-backups-cnpg/product-db/`.
- Daily and every-6h `ScheduledBackup` resources.
- `product-db-replica` bootstrapped from the primary object-store backup path.
- A separate daily backup and WAL chain for `product-db-replica`, retained for
  seven days under its own Barman `serverName`.

```mermaid
sequenceDiagram
  participant App
  participant Primary as product-db Primary
  participant ReplicaA as Replica A
  participant ReplicaB as Replica B

  App->>Primary: COMMIT
  Primary->>Primary: Flush WAL locally
  Primary->>ReplicaA: Stream WAL
  Primary->>ReplicaB: Stream WAL
  ReplicaA-->>Primary: ACK first
  Primary-->>App: COMMIT OK
  Note over ReplicaB: May still be catching up
```

#### DR replica rebuild precondition

The Git manifest is not the only state involved in a re-clone. The DR cluster
reads from the primary's `product-db-cluster` Barman identity but archives to a
different `product-db-replica-cluster*` identity. A fresh bootstrap refuses to
write to a non-empty identity, correctly preventing unrelated PostgreSQL
timeline histories from being mixed.

Deleting the CNPG `Cluster` does not clear that object-store state. Every
rebuild must therefore include an explicit, database-owner-approved precondition:
rotate the DR write `serverName` to a new unique generation in Git while the
`databases-cnpg-dr-local` Flux wave is suspended. Preserve the old generation;
cleaning it is a separate retention-controlled action. The exact procedure and
validation gates live in
[CNPG DR replica bootstrap](../../runbooks/postgresql/cnpg-dr-replica-bootstrap.md#owner-approved-rebuild-procedure).

#### Production baseline

For a production deployment of this pattern:

- Keep synchronous quorum for critical transactional workloads.
- Place at least one DR target in a separate Kubernetes cluster or region.
- Use an object store with independent durability, versioning, and immutability.
- Test restore-to-new-cluster and DR promotion before declaring the design production-ready.
- Use the Barman Cloud Plugin / CNPG-I `ObjectStore` model for CNPG backup and recovery.

### Barman Cloud Plugin current state

The current platform manifests use the Barman Cloud Plugin and `ObjectStore`
CRs instead of in-tree CNPG `barmanObjectStore`. This keeps the configuration
aligned with upstream CNPG's long-term backup direction.

Current object-store target:

```yaml
apiVersion: barmancloud.cnpg.io/v1
kind: ObjectStore
metadata:
  name: product-db-backup-store
  namespace: product
spec:
  retentionPolicy: "30d"
  configuration:
    destinationPath: s3://pg-backups-cnpg/product-db
    endpointURL: http://rustfs-svc.rustfs.svc.cluster.local:9000
    s3Credentials:
      accessKeyId:
        name: pg-backup-rustfs-credentials
        key: ACCESS_KEY_ID
      secretAccessKey:
        name: pg-backup-rustfs-credentials
        key: ACCESS_SECRET_KEY
    wal:
      compression: gzip
      maxParallel: 4
    data:
      compression: gzip
      jobs: 4
      immediateCheckpoint: false
```

```yaml
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: product-db
  namespace: product
spec:
  plugins:
    - name: barman-cloud.cloudnative-pg.io
      isWALArchiver: true
      parameters:
        barmanObjectName: product-db-backup-store
        serverName: product-db-cluster
```

The migration **is production-accepted**: a plugin-backed on-demand backup and a
PITR restore from it are both recorded in
[DR-2026-08-A](../../runbooks/postgresql/restore-and-failover-drills.md#dr-2026-08-a-drill-a-product-db-pitr-the-barman-acceptance-gate)
(2026-08-07). The retention hold that acceptance carried does not bind here: the
Kind cluster and its RustFS bucket are rebuilt by every `make up`, and the bucket
holds only plugin-era prefixes, so there is no surviving in-tree prefix to
retire. The hold stays meaningful for a durable store ([RFC-0011](../../decisions/rfc/RFC-0011/)).

## Limits

The platform intentionally keeps some failure domains together: the DR replica
placement and the object store in the table below. Those are acceptable learning
trade-offs for this environment, not production architecture. In production, the DR replica and object store should live in
independent failure domains, with versioning, immutability, and least-privilege
backup/restore identities.

### Known gaps and next improvements

| Item | Limit |
|---|---|
| DR replica placement | `product-db-replica` runs in the same Kubernetes cluster and namespace as `product-db`. |
| Object store | RustFS runs inside the platform rather than in an independent object-store failure domain. It shares the platform's failure domain. |
| DR re-clones | DR re-clones require an owner-approved GitOps rotation of the Barman write `serverName`; automatic safe lifecycle management for orphaned generations is not implemented. |
| Drill evidence | Restore drills and DR promotions are not yet recorded as recurring evidence. **Partly closed**: two records exist: [DR-2026-08-B](../../decisions/rfc/RFC-0021/gameday.md#0102-evidence-record) (a planned `product-db` switchover) and [DR-2026-08-A](../../runbooks/postgresql/restore-and-failover-drills.md#dr-2026-08-a-drill-a-product-db-pitr-the-barman-acceptance-gate) (a `product-db` PITR restore, 2026-08-07, measured RTO 2 m 12 s). Still missing: a `platform-db` restore, a DR-promotion rehearsal, the cadence, and a cross-domain drill log. |
| `kubectl cnpg` plugin | The recorded environment had `kubectl cnpg` v1.30.0; the operator is now 1.30.2, so check the installed plugin version before using a procedure. It has no `switchover` verb: planned switchovers go through `kubectl cnpg promote <cluster> <instance>`. |
| `platform-db` DR replica | No separate **`platform-db-replica`** DR cluster: platform tier recovery is in-cluster HA + Barman PITR only (RFC-0018 follow-up). |

### Production-forward improvements

- Move DR replica or restore target to another cluster/region.
- Move backup object storage to an independent durable service with versioning and object lock.
- Split backup writer and restore reader credentials.
- Add monthly restore drills with retained evidence.
- Record a `platform-db` restore drill and a DR-promotion rehearsal. The
  plugin-backed PITR path itself is already proven for `product-db` by
  DR-2026-08-A.
- Decide whether a **`platform-db-replica`** DR cluster is needed (product line already has `product-db-replica`).

## Related

### On this site

- [Replication and slots](./internals/12-replication-and-slots.md): physical/logical replication and commit behavior.
- [WAL and checkpoints](./internals/04-wal-and-checkpoints.md): WAL, checkpoints, and crash recovery.
- [Backup policy](./backup-policy.md): current schedules, retention, and PITR inputs.
- [CloudNativePG](./cloudnativepg.md): CloudNativePG operator deep dive.

Child playbooks, the operational sub-pages that turn this plan into routine practice and incident response:

- [Reliability targets](./reliability-targets.md): per-tier RPO/RTO targets vs as-built, mapped to clusters.
- [Restore and failover drills](../../runbooks/postgresql/restore-and-failover-drills.md): restore/failover drill cadence, roles, and evidence log.
- [Cross-region DR](./cross-region-dr.md): cross-zone/cross-region roadmap (current co-location → independent failure domains).
- [Emergency recovery](../../runbooks/postgresql/emergency-recovery.md): "start here when it's down" recovery runbook.

### External references

- [CloudNativePG documentation](https://cloudnative-pg.io/docs/1.30/)
- [CloudNativePG Barman Cloud Plugin](https://cloudnative-pg.io/plugin-barman-cloud/)
- [Zalando Postgres Operator documentation](https://postgres-operator.readthedocs.io/en/latest/)
- [PostgreSQL WAL documentation](https://www.postgresql.org/docs/current/wal-intro.html)
