---
type: explanation
summary: "PeerDB streams order, checkout and payment ledger changes from product-db into ClickHouse."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Commerce CDC with PeerDB

Orders, checkout sessions and the payment ledger leave product-db as a
continuous change stream and land in ClickHouse, where analytics-service reads
them. The business databases never serve an analytical query, and nothing in
the service code knows the stream exists. The procedures are in
[Operate commerce CDC](operations.md).

## How it works

### What PeerDB is

PeerDB is a replication engine built for PostgreSQL as the source. It reads
the write-ahead log through logical replication (`pgoutput`) and writes the
changes straight into a destination (ClickHouse here) without a message
broker in between. A **peer** is one end of a connection (a source database or
the ClickHouse target); a **mirror** is one stream from a source peer to a
target peer over one publication and one replication slot.

A mirror runs in two phases. The **initial snapshot** copies every published
table in partitions while holding a consistent snapshot of the source; the
**CDC phase** then reads the slot continuously, groups changes into batches,
stages them as Avro files in S3, and has ClickHouse load them. Each row lands
with three bookkeeping columns: `_peerdb_version` (ordering), `_peerdb_is_deleted`
(a delete is a tombstone, not a removal) and `_peerdb_synced_at`. The target
tables are `ReplacingMergeTree(_peerdb_version)`, so reading with `FINAL`
yields the latest version of every row, deletes included.

On this cluster PeerDB is four workloads plus three dependencies it borrows
from the platform:

| Part | Role |
|---|---|
| `flow-api` | API for peers, mirrors and status (`:8113` HTTP, `:8112` gRPC) |
| `flow-worker` | Temporal worker that runs the CDC workflows |
| `flow-snapshot-worker` | Holds the exported snapshot while the initial copy runs |
| `peerdb-server` | PeerDB's SQL layer (Postgres wire protocol); runs the catalog migrations at start. Peers and mirrors here are created through `flow-api`, not SQL |
| `peerdb_catalog` (platform-db) | Peers, mirrors, schema history, batch progress |
| Temporal (namespace `peerdb`) | Durable scheduling and retries of every mirror step |
| RustFS bucket `analytics-service-cdc` | Avro staging between a batch and its ClickHouse load |

The chart also ships a web UI, its own catalog PostgreSQL, its own Temporal, and
Datadog and Pyroscope hooks. All five are turned off here: the catalog and
Temporal come from the platform, and the control API stays cluster-internal.

ClickHouse acquired PeerDB; its managed form is ClickHouse Cloud's ClickPipes
for Postgres. This platform runs it itself: the PeerDB core is AGPL-3.0 and the
upstream Helm chart (`peerdb-enterprise`) is ELv2; the owner accepted both for
internal self-hosting (2026-10-23, on the ADR-066 tracker).

### Why Temporal

PeerDB does not run its own loop. Every mirror is a long-running **Temporal
workflow**, and every step of it (pull a batch, stage it, load it, normalize)
is an activity that Temporal records, times out and retries with backoff. That
is what makes a restart harmless: when `flow-worker` dies, another worker
picks the workflow up at the step it reached. On Kind on 2026-10-23 a primary
restart reconnected in about three minutes and a PeerDB restart in about six,
with no manual step. Pause, resume and terminate are signals to the workflow, so a
mirror stops at a safe point instead of mid-batch. A separate scheduled
workflow records slot sizes and metrics every minute.

Temporal is mandatory, not optional. The chart supports three ways to provide
it: its own bundled Temporal (the upstream default), Temporal Cloud, or an
external server. This platform uses the external mode with the server it
already runs for the order and checkout sagas: namespace `peerdb`, task queue
`homelab`, search attribute `MirrorName` (ADR-066, *Dependency isolation*).
The cost is a shared blast radius. If Temporal stops, the mirrors stop but lose
nothing while the slots keep the WAL. `CDCReplicationSlotInactive` fires after
five minutes; past the 1 GB cap a mirror needs a resync. Move PeerDB to its own Temporal only if CDC and the sagas
start to contend for the frontend or the history shards.

### Architecture

The topology answers which components carry a committed row from product-db to
the analytics read API, and what each hop speaks.

[![Commerce CDC path: pg_cron heartbeats and logical replication on product-db flow through the CDC pooler to PeerDB's flow-worker and snapshot worker, which stage Avro in RustFS and load ClickHouse raw tables; serving views feed analytics-service; flow-api and peerdb-server use Temporal and the platform-db catalog](../diagrams/cdc.svg)](../diagrams/cdc.svg)
Source: [`databases/cdc.drawio`](../diagrams/cdc.drawio) · [PNG](../diagrams/img/cdc.png)

A row's path through one mirror:

```mermaid
sequenceDiagram
    participant App as order-service
    participant PG as product-db (order)
    participant PB as product-db-pooler-cdc
    participant W as flow-worker
    participant S3 as RustFS staging
    participant CH as ClickHouse analytics
    participant API as analytics-service
    App->>PG: INSERT / UPDATE orders
    PG-->>PB: pgoutput change (published columns only)
    PB-->>W: same stream, TLS to PeerDB
    W->>S3: Avro batch
    W->>CH: load batch into _peerdb_raw_analytics_service_order
    CH->>S3: s3() reads the Avro
    W->>CH: normalize into order_orders (_peerdb_version)
    API->>CH: SELECT … FROM order_orders_live (FINAL, no tombstones)
```

### Platform behavior

#### What crosses is declared twice

The column-listed CNPG `Publication`s decide what PostgreSQL emits; each
mirror's table mapping excludes every column outside the same allowlist, so a
column added upstream reaches neither the stream nor the target. The allowlist
file exists twice, once for the Compose prototype and once for the cluster, and
the publications and `views.sql` repeat its tables and columns: change them together.
The files are in [On this platform](#on-this-platform).

#### Who may read what

Each `peerdb_<db>` is a CNPG `DatabaseRole` (only a superuser or a role that
has REPLICATION itself can grant that attribute) with SELECT on its published tables only, granted by
`product-db-cdc-bootstrap` (Job, then a CronJob every 10 min): in one
transaction it revokes the role's table privileges and grants SELECT on exactly
the tables in publication `analytics_<db>`, so the publication is the only list.

product-db's HBA admits each role to its own database only; PeerDB reaches
product-db only through the CDC pooler, which a NetworkPolicy opens to the
`peerdb` namespace alone. In ClickHouse, `analytics_ingest` owns the `analytics`
database and nothing else; the serving views run as `analytics_view_owner`,
which cannot log in; `analytics_reader` sees the ten views only.

#### Why not pgroles, and why the publications sit in the CDC wave

The grants and the publications name app tables, which the service migrations
create in `apps-local`. Inside the service pgroles policies, in
`databases-local` (whose `wait: true` waits on every object it applies), they
deadlocked a cold bring-up: the wave waited on grants for tables that exist only
once it is Ready, and each failed plan also withheld the runtime default
privileges. pgroles allows one policy per database, so a separate CDC policy is
refused (`ConflictingPolicy`). The publications now live in `cdc-local` and
converge once the tables exist; the bootstrap CronJob grants what they publish;
and `peerdb-bootstrap` waits for every published table to be readable as
`peerdb_<db>` before it creates a mirror (cold bring-up, 2026-10-23).

#### Why the pooler is PgBouncer

PgDog, the application pooler, works in transaction mode, and a replication
connection must keep its server connection for life. The CDC pooler runs
PgBouncer in session mode, verifies the primary
(`server_tls_sslmode: verify-full`) and presents a homelab-ca certificate to PeerDB, which verifies it
with the CA in `peerdb-ca-trust`. Verified on Kind 2026-10-23: `IDENTIFY_SYSTEM`
and a temporary `pgoutput` slot through the pooler succeed; a wrong host name,
the wrong CA, plaintext and the bare primary are refused
(`scripts/analytics/cdc-source-check.sh`).

#### Heartbeats

product-db runs the `postgresql-cron` operand (CNPG 18.6 + pg_cron 1.6.8)
through an `ImageCatalog`: CNPG reads the PostgreSQL major from an image tag,
and this image's tag is its own release version. pg_cron lives in `postgres`;
`analytics_heartbeat` schedules one 30-second job per source database (and a
daily cleanup of its own run history) from the `product-db-cdc-bootstrap` Job.
The heartbeat row replicates like any other row, so the age ClickHouse sees is
the end-to-end lag. The scheduler runs on the primary only and follows a
promotion.

#### Replicated target

The ClickHouse peer sets `replicated: true` and no cluster: the `analytics`
database is itself `Replicated`, so PeerDB's DDL reaches all three replicas
without `ON CLUSTER` or `Distributed` tables. PeerDB names an explicit Keeper
path in its `ReplicatedReplacingMergeTree` DDL, which a Replicated database
refuses by default; the `analytics_ingest` profile sets
`database_replicated_allow_replicated_engine_arguments = 2`, so ClickHouse uses
the database's own path instead.

#### WAL safety

`max_slot_wal_keep_size` is 1GB: when a mirror stops consuming, PostgreSQL
invalidates its slot once the slot holds back more WAL than that. The check runs
at checkpoints, so the retained WAL can pass 1GB for a while. An invalidated slot
needs a resync ([recreate a mirror that
stopped](operations.md#recreate-a-mirror-that-stopped)). The cap keeps a stalled
mirror from filling the primary's disk.

#### Failover keeps the mirrors

PeerDB creates its slots with `FAILOVER true`
(`PEERDB_POSTGRES_ENABLE_FAILOVER_SLOTS`), and CNPG syncs failover slots to
every standby: `replicationSlots.highAvailability.synchronizeLogicalDecoding`
makes the operator manage `synchronized_standby_slots`, and the Cluster sets
`sync_replication_slots` and `hot_standby_feedback` itself. After a
promotion the new primary already holds each slot at a position the old
primary's standbys confirmed, so PeerDB resumes without a resync.

## Operations

The procedures live in [Operate commerce CDC](operations.md).

| Situation | Procedure |
|---|---|
| Is it healthy? | [Check health](operations.md#check-health) |
| A fresh cluster, or a cluster that already exists | [Bring up CDC](operations.md#bring-up-cdc) |
| A column or a table to add | [Add a column or a table](operations.md#add-a-column-or-a-table) |
| A mirror that stopped | [Recreate a mirror that stopped](operations.md#recreate-a-mirror-that-stopped) |
| A slot with `failover = false` | [Turn on failover for an old slot](operations.md#turn-on-failover-for-an-old-slot) |
| After every switchover | [Check the old primary after a switchover](operations.md#check-the-old-primary-after-a-switchover) |
| Restoring product-db | [Restore product-db](operations.md#restore-product-db) |
| Rolling pg_cron back | [Roll pg_cron back](operations.md#roll-pg_cron-back) |
| Drills and their results | [Drills](operations.md#drills) |
| An error seen before | [Troubleshooting](operations.md#troubleshooting) |

## On this platform

| Fact | Value |
|---|---|
| Engine | PeerDB core **v0.37.5**, upstream chart `peerdb` **0.9.21**, namespace `peerdb`, Flux wave `cdc-local` |
| Sources | `order`, `checkout`, `payment` on product-db, through `product-db-pooler-cdc` (CNPG PgBouncer, session mode, TLS both hops) |
| Mirrors | `analytics_service_order`, `analytics_service_checkout`, `analytics_service_payment`: one replication slot each (`peerflow_slot_analytics_service_<db>`) |
| What crosses | Exactly the ADR-067 allowlist: 7 tables, named columns only, plus one heartbeat table per database |
| Target | ClickHouse database `analytics` (Replicated, 3 replicas), raw tables `<db>_<table>`, serving views `<db>_<table>_live` |
| State | Catalog `peerdb_catalog` on platform-db (verify-full); Temporal namespace `peerdb`; staging bucket `analytics-service-cdc` on RustFS |
| Freshness | pg_cron writes a heartbeat every 30 s in each source; the read API is stale beyond 120 s and unavailable beyond 300 s |

| Object | File |
|---|---|
| Column-listed CNPG `Publication`s | [`kubernetes/infra/configs/cdc/source/publications.yaml`](repo:homelab/kubernetes/infra/configs/cdc/source/publications.yaml) |
| Allowlist, cluster | [`kubernetes/infra/configs/cdc/bootstrap/allowlist.json`](repo:homelab/kubernetes/infra/configs/cdc/bootstrap/allowlist.json) |
| Allowlist, Compose prototype | [`local-stack/analytics/allowlist.json`](repo:homelab/local-stack/analytics/allowlist.json) |

## Limits

| Item | Limit |
|---|---|
| WAL retained by a mirror that stops consuming | 1GB (`max_slot_wal_keep_size`), checked at checkpoints; then PostgreSQL invalidates its slot |
| Analytics and CDC dashboard | Not provisioned: the JSON in [ClickHouse analytics](../../clickhouse/analytics/) is imported by hand |
| Automatic credential rotation | Not installed yet: ADR-089 asks for a manual rotation every 90 days. Its automatic 720 h rotation covers the service runtime logins only |

## Alternatives

The choice and its reasons live in [ADR-066](../../../decisions/adr/ADR-066-adopt-peerdb-for-commerce-cdc/#alternatives-considered)
and the [RFC-0030 research](../../../decisions/rfc/RFC-0030/research.md); this
table answers the operator's question: what each option would mean to run.

| Question | **PeerDB (in use)** | Debezium + Kafka/Redpanda | ClickHouse `MaterializedPostgreSQL` | ClickPipes for Postgres | Home-grown batch | Airbyte |
|---|---|---|---|---|---|---|
| Shape | Continuous CDC straight into the target | CDC into a broker; consumers apply it | ClickHouse replicates by itself | PeerDB as a managed service | Scheduled copies | General ELT with connectors |
| Updates and deletes | Yes (version + tombstone) | Yes, the consumer applies them | Yes | Yes | Platform code owns watermarks and deletes | Yes, connector-dependent |
| What we would operate | PeerDB + catalog + staging, on Temporal we already run | Broker, Connect, schemas, consumers | Almost nothing | Nothing (SaaS) | A job, and all its edge cases | Its own server, workers and database |
| Maturity for this path | Production, purpose-built for Postgres → ClickHouse | Very mature, general purpose | Experimental, DDL limits | GA on ClickHouse Cloud | As good as our code | Mature, not specialised |
| Why not here | n/a | Disproportionate for one consumer | Below the production bar | Managed only; the platform self-hosts | Moves the hard state machine into our code | Not evaluated in ADR-066; another control plane |

Revisit the choice when several consumers need replayable events (a broker
starts to pay for itself), when the target stops being ClickHouse, or when the
platform moves to ClickHouse Cloud. These are the triggers ADR-066 records.

## Related

### On this site

- [Operate commerce CDC](operations.md): health checks, bring-up, recovery, drills and troubleshooting.
- [Analytics API](../../../services/api/analytics.md): the read API that serves these rows.
- [ClickHouse analytics](../../clickhouse/analytics/): the target side.
- [Connection poolers](../poolers.md): PgDog and PgBouncer.
- [PostgreSQL extensions](../extensions.md): how `pg_cron` is delivered and preloaded.
- [RFC-0030](../../../decisions/rfc/RFC-0030/): the design.
- [ADR-066](../../../decisions/adr/ADR-066-adopt-peerdb-for-commerce-cdc/): PeerDB.
- [ADR-067](../../../decisions/adr/ADR-067-constrain-commerce-cdc-source-allowlist/): the allowlist.
- [ADR-068](../../../decisions/adr/ADR-068-schedule-cdc-heartbeats-with-pg-cron/): the heartbeats.
- [ADR-069](../../../decisions/adr/ADR-069-serve-commerce-analytics-through-read-only-service/): the read API.

### External references

- [PeerDB documentation](https://docs.peerdb.io)
- CloudNativePG: [publications and logical replication](https://cloudnative-pg.io/docs/1.30/logical_replication/), [image catalogs](https://cloudnative-pg.io/docs/1.30/image_catalog/), [connection pooling](https://cloudnative-pg.io/docs/1.30/connection_pooling/)
- ClickHouse: [Replicated database engine](https://clickhouse.com/docs/engines/database-engines/replicated), [ReplacingMergeTree](https://clickhouse.com/docs/engines/table-engines/mergetree-family/replacingmergetree)
- [pg_cron](https://github.com/citusdata/pg_cron)
