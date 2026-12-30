---
type: explanation
summary: "ClickHouse keeps 90 days of OTel logs and traces for SQL on the platform; this page explains how it is wired and routes to the other ClickHouse pages."
verified: "2026-12-30 homelab@95b11f43"
---

# ClickHouse

ClickHouse is the open-source columnar OLAP store that gives the platform
**long-retention SQL over OpenTelemetry logs and traces**: the cross-day
analytics the 7-day, LogsQL / Jaeger-compatible API ops primaries can't, plus
the `otel_logs`↔`otel_traces` `trace_id` JOIN in one store (**RFC-0019 Phase B**).
This page explains how the store is built and why, for anyone who queries or
operates it, and it routes to the other ClickHouse pages. It leaves out
symptom-first triage ([operations](operations.md)), the dashboards
([ClickHouse in Grafana](grafana.md)) and the hands-on lab
([playground](playground.md)).

## Why it exists

### Why ClickHouse stores logs and traces

VictoriaLogs and VictoriaTraces both cap at **7-day** retention and answer
**LogsQL / VictoriaTraces' Jaeger-compatible query API only**. There is no
cross-day **SQL/OLAP** over
structured log/trace fields (errors by service over weeks, duration percentiles,
status mixes) and no way to **JOIN** logs↔traces on `trace_id` in one store. RED
metrics on VictoriaMetrics do not substitute for log/trace search.

ClickHouse fills exactly that gap as a **supplementary** backend: the OTel
Collector dual-writes logs and traces to it while the ops primaries keep running
untouched. It is **not** a replacement for CloudNativePG (OLTP source of truth)
or for the primary observability stack.

**In one line:** the same OTel telemetry, a second sink. Because everything is
instrumented with OpenTelemetry (the vendor-neutral "narrow waist"), a new
backend is a Collector-exporter change, not an application change.

### Where each store belongs

Engine contrast (Postgres B-tree vs MergeTree, VL vs CH): [fundamentals](fundamentals.md).
On this platform:

| Need | Store |
|------|-------|
| Order/payment source of truth | PostgreSQL (`product-db` / `platform-db`) |
| RED metrics, alerting | VictoriaMetrics |
| Live ops log/trace triage (7d) | VictoriaLogs / VictoriaTraces |
| Long-retention SQL, `GROUP BY`, `trace_id` JOIN (90d) | **ClickHouse** |

## How it works

### What ClickHouse is

**ClickHouse** is an open-source **OLAP** database: append ingest, columnar
parts, SQL aggregation. On this platform it is the **90-day** store for
`GROUP BY`, percentiles, and `trace_id` correlation. It is not LogsQL "find this
line", and not a replacement for PostgreSQL OLTP.

Full engine lesson (OLAP vs OLTP vs search, columnar files, MergeTree,
VLDB figures, 1 shard × 3 vs the paper's 2×2): **[fundamentals.md](fundamentals.md)**.
Making `otel_*` queries cheap: **[schema-and-queries.md](schema-and-queries.md)**.

### Core components

| Piece | Role |
|-------|------|
| **clickhouse-server** | Query engine + storage (native TCP `:9000`, HTTP `:8123`) |
| **clickhouse-operator** | Altinity operator; reconciles a `ClickHouseInstallation` CR into a StatefulSet |
| **Table engine** | Storage semantics. **MergeTree** is the analytics default |
| **Part** | Immutable on-disk chunk produced by an insert batch |
| **Granule** | ~8192-row read unit; the sparse index points at the first row of each granule |
| **Materialized view** | Insert trigger that fills a `TO` table; in the `otel` database, `otel_traces_trace_id_ts`: [materialized-views.md](materialized-views.md) |

MergeTree parts, sparse granules, and skipping indexes: [fundamentals](fundamentals.md).
Prove prune on the live tables: [Playground](playground.md).

### Architecture

The Collector fans telemetry out to the current backends in parallel.
ClickHouse is the supplementary SQL sink for logs and traces; a failure there
must not stall the VictoriaLogs or VictoriaTraces operational paths
(`sending_queue` + `retry_on_failure` isolate it). Older sink ordinals included
retired Tempo and Jaeger deployments and are historical, not current topology.

```mermaid
flowchart LR
  Apps["11 services + 2 workers<br/>+ edge"] -->|OTLP| Col["OTel Collector<br/>(contrib)"]
  Pods["Other pods' stdout<br/>(Postgres, ClickHouse, OpenBao audit, …)"] --> Vec["Vector<br/>DaemonSet"]
  Vec -->|jsonline| VL
  Vec -->|"OTLP :4319<br/>otlp/vector → logs/vector"| Col
  Col -->|metrics| VM[("VictoriaMetrics")]
  Col -->|logs| VL[("VictoriaLogs")]
  Col -->|traces| VT[("VictoriaTraces")]
  Col -->|"logs + traces (RFC-0019)"| CH[("ClickHouse<br/>otel_logs / otel_traces")]
  CH --> Graf["Grafana<br/>clickhouse datasource"]
  CH -->|"analytics.*_live views<br/>analytics_reader · :9000"| Ana["analytics-service<br/>staff overview"]
  PeerDB["PeerDB CDC<br/>flow-worker"] -->|"analytics raw tables<br/>analytics_ingest · :9000"| CH
  PeerDB -->|"Avro staging"| S3[("RustFS<br/>analytics-service-cdc")]
  S3 -->|"read by s3()"| CH

  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
  classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
  class Apps,Pods,Ana service;
  class PeerDB worker;
  class Col,Vec collector;
  class VM,VL,VT,CH,S3 data;
```

**Logs-first analytics.** Traces are head-sampled at the edge (50% cluster baseline / 100% local), so
`otel_traces` counts undercount real traffic; `otel_logs` is **100% unsampled**
and is the counting workhorse. Traces are exemplars joined back on `trace_id`.

### Deployed schema (real DDL)

This DDL is **committed**, in `images/clickhouse-ddl/sql/` (duynhlab/images),
built into a digest-pinned image and mounted into the `clickhouse-schema` Job as
an image volume ([ADR-077](../../decisions/adr/ADR-077-image-volume-schema-delivery/)); a
schema change is a new digest, and the Job re-creates itself. It was captured with `SHOW CREATE TABLE` from a
cluster the exporter itself had built, so it matches what the exporter expects
to INSERT into. Note the replicated engine, the sort key, day-partitioning,
90-day TTL, per-column codecs, and skipping indexes:

```sql
CREATE TABLE IF NOT EXISTS otel.otel_traces
(
    `Timestamp` DateTime64(9) CODEC(Delta(8), ZSTD(1)),
    `TraceId` String CODEC(ZSTD(1)),
    `ServiceName` LowCardinality(String) CODEC(ZSTD(1)),
    `SpanName` LowCardinality(String) CODEC(ZSTD(1)),
    `Duration` UInt64 CODEC(ZSTD(1)),
    `StatusCode` LowCardinality(String) CODEC(ZSTD(1)),
    -- … ResourceAttributes / SpanAttributes maps, Events.*, Links.* …
    INDEX idx_trace_id TraceId TYPE bloom_filter(0.001) GRANULARITY 1,
    INDEX idx_duration Duration TYPE minmax GRANULARITY 1
)
ENGINE = ReplicatedMergeTree
PARTITION BY toDate(Timestamp)
ORDER BY (ServiceName, SpanName, toDateTime(Timestamp))
TTL toDateTime(Timestamp) + toIntervalDay(7) TO VOLUME 'cold', toDateTime(Timestamp) + toIntervalDay(90)
SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1, storage_policy = 'hot_cold';
```

- **`ORDER BY (ServiceName, SpanName, …)`**: the sparse index; filtering by
  `ServiceName` prunes granules (proven in the [Playground](playground.md)).
  Why that prefix, and how to read `EXPLAIN`: [schema-and-queries](schema-and-queries.md).
- **`PARTITION BY toDate(Timestamp)`** + **`ttl_only_drop_parts = 1`**: TTL drops
  whole day-partitions, so 90-day expiry is a cheap `DROP PARTITION`, not a rewrite.
- **`TTL … + 7 days TO VOLUME 'cold'`** + **`storage_policy = 'hot_cold'`**: a
  day's parts move to the RustFS cold tier once every row in them is a week old,
  and are dropped from there at 90 days. Mechanics: [Cold tier on RustFS](#cold-tier-on-rustfs).
- **`bloom_filter` on `TraceId`** + the `otel_traces_trace_id_ts` materialized view
  make single-trace lookups fast despite the service-first sort key:
  [materialized-views](materialized-views.md).
- **`ENGINE = ReplicatedMergeTree`** with no arguments: the server's
  `default_replica_path` (`/clickhouse/tables/{uuid}/{shard}`) and
  `default_replica_name` (`{replica}`) apply, so every `CREATE` mints a fresh
  Keeper znode and a drop-and-recreate can never collide with a stale replica
  path ([ADR-065](../../decisions/adr/ADR-065-clickhouse-replicated-topology/)).
- **No `ON CLUSTER`, on purpose.** The database is `ENGINE = Replicated`, so DDL
  run on one replica propagates through the database's own Keeper log. That is
  what makes the bootstrap immune to the failure that `ON CLUSTER` caused: a host
  joining the distributed-DDL queue late skips earlier entries forever. A replica
  added later initialises its own tables.
- **The database is created per replica** (`00-database.sql`, applied by the Job
  to each host in turn), which is the one statement that cannot be replicated by
  the thing it creates.

### Retention & compression

| Table | Retention | Compression measured on Kind, 2026-09-29, ClickHouse 26.7 |
|-------|-----------|-----------------------------------|
| `otel_traces` | 90d | **12.8×** (4.94 MiB → 395 KiB) |
| `otel_logs` | 90d | **17.6×** (115.66 MiB → 6.57 MiB) |

The query and its full output are in the [Playground](playground.md#parts-rows-and-compression).

Retention is **90 days** here vs **7 days** on VictoriaLogs/VictoriaTraces: the reason
ClickHouse exists on this platform.

#### Cold tier on RustFS

Since 2026-09-07 (owner decision, no RFC) `otel_logs` and `otel_traces` run a
two-volume storage policy: **hot** is the `default` disk (the PVC), **cold** is a
1Gi local cache in front of an `s3` disk on the in-cluster RustFS object store
(`http://rustfs-svc.rustfs.svc.cluster.local:9000/clickhouse-otel/{replica}/`,
plain HTTP, path style). The table TTL has two clauses: `+ 7 days TO VOLUME
'cold'`, `+ 90 days` delete. `otel_traces_trace_id_ts` stays hot: three narrow
columns and the random-access lookup every trace-by-id query starts with, so S3
would cost a RustFS round-trip per lookup for no space gain.

| Piece | Where | What it does |
|---|---|---|
| Disks `s3`, `s3_cache`; policy `hot_cold` | CHI `spec.configuration.files` `03-storage-rustfs.xml` | `move_factor 0` (only TTL moves: the hot disk is the quota-less node filesystem, so free-space-driven moves would fire at node <10 % and write to that same filesystem); `perform_ttl_move_on_insert false` (an INSERT never waits on RustFS); zero-copy replication explicitly off |
| Credentials | `clickhouse-rustfs-credentials` (ClusterExternalSecret from the OpenBAO RustFS keys) → container env `CLICKHOUSE_S3_*` → `from_env` in the XML | Never written into the manifest; not named `AWS_*` so the SDK's default chain cannot pick them up for unrelated `s3()` calls |
| Bucket | `clickhouse-otel`, created by the RustFS `mc` Job and 30-minute CronJob (two lists, `make validate` keeps them equal) | `clickhouse-local` `dependsOn: storage-local` because the `s3` disk runs an access check at server start |
| DDL | `images/clickhouse-ddl/sql/` (duynhlab/images) (tiered CREATEs, in the server's normalised form) | Fresh `make up` creates the tiered form directly; no migration path by decision. The schema Job refuses to start until every replica has the policy, and it verifies the tiered tables plus both S3 disks |

**How a part moves.** A background mover checks the move TTL per part, so a part crosses to
cold once *every* row in it is older than 7 days (with daily partitions that is
the day after its partition turns a week old), and each of the three replicas
uploads its own copy (no zero-copy). The object names are random; what ties them
to a table is the **metadata file** ClickHouse keeps on the PVC under
`/var/lib/clickhouse/disks/s3/`, one per column file, listing blob keys and sizes.

**What this buys on Kind, honestly: the production shape, not capacity.** The
`default` disk, the cache, the S3 metadata and RustFS's own PV are all hostPath
directories on the same node filesystem, and cold bytes exist three times. The
rehearsal (TTL moves, a second disk in every alert, an object store that can be
down) is the point.

**The engine deletes; the bucket never expires.** The RustFS bucket carries no
lifecycle rule and must never get one: an object removed behind ClickHouse's back
leaves a metadata file pointing at nothing, and the part it belongs to becomes
unreadable with no self-heal short of re-fetching from a peer. On a real object
store, a lifecycle rule may exist only as an orphan backstop set well after the
table TTL (the post that prompted this work says 30 vs 32 days), never as the
retention mechanism.

**When RustFS is down** (it is one pod): INSERTs land hot; queries pruned to the
last 7 days succeed; anything touching a cold partition fails with `S3_ERROR`
(alert `ClickHouseS3Errors`); moves, cold merges and cold-part TTL drops retry
with no loss; a ClickHouse pod that restarts during the outage stays down on the
disk access check until RustFS returns.

**Orphans.** Objects under a replica's `{replica}/` prefix are deleted by hand
only when that replica's PVC is being rebuilt from its peers, never otherwise.

```sql
-- where the parts are
SELECT table, disk_name, count() AS parts, formatReadableSize(sum(bytes_on_disk)) AS on_disk,
       min(min_date), max(max_date)
FROM system.parts WHERE database = 'otel' AND active
GROUP BY table, disk_name ORDER BY table, disk_name;

-- moves in flight, and parts that should have moved but did not (expect 0 rows)
SELECT * FROM system.moves;
SELECT table, partition FROM system.parts
WHERE database = 'otel' AND active AND disk_name = 'default' AND max_date < today() - 8;

-- local metadata -> S3 key mapping, and the cache fill against its 1Gi
SELECT * FROM system.remote_data_paths LIMIT 5;
SELECT cache_name, formatReadableSize(sum(size)) FROM system.filesystem_cache GROUP BY cache_name;
```

Rollback is data-safe but ordered: `MODIFY TTL` back to delete-only, then
`ALTER TABLE … MOVE PARTITION '<day>' TO VOLUME 'hot'` per cold partition, then
`MODIFY SETTING storage_policy = 'default'` (refused while parts sit on
`s3_cache`). Never remove `03-storage-rustfs.xml` while any part is cold.

#### The engine's own log tables

`otel.*` is only half the disk story. ClickHouse writes its own operational
history into `system.*` log tables, and the retention on them comes from three
different places, two of which this platform does not own.

| `system.*` table | Partition | TTL | Owner of the TTL |
|---|---|---|---|
| `query_log`, `part_log` | daily (`event_date`) | 30 d | Altinity operator, via `config.d/01-clickhouse-0{3,4}-*.xml` |
| `trace_log` | daily (`event_date`) | **7 d** | operator sets 30 d; **the platform overrides it**: `02-` loads after `01-`, see below |
| `processors_profile_log`, `aggregated_zookeeper_log`, `zookeeper_connection_log`, `blob_storage_log` | **daily** (`event_date`) | 30 d | upstream ships the TTL and a **monthly** partition; **the platform** re-partitions them by merging `partition_by` / `ttl` / `settings` into upstream's block (no `replace`, no `<engine>`, so the sorting key and intervals stay upstream's) |
| `metric_log`, `asynchronous_metric_log`, `text_log`, `error_log`, `background_schedule_pool_log`, `query_views_log` | **daily** | **7 d** | **the platform**: `configuration.files` on the `ClickHouseInstallation` |
| `opentelemetry_span_log` | **daily** (`finish_date`) | **7 d** | upstream ships it with no TTL; **the platform** merges `partition_by` / `ttl` / `settings` into upstream's block |
| `query_metric_log` | n/a | n/a | **removed** by the platform (`<query_metric_log remove="1"/>`, 2026-09-07): upstream ships it with no TTL, 1,391 columns, and nothing here reads it |

Every platform-managed engine string also carries `SETTINGS ttl_only_drop_parts = 1`
(2026-09-07). With a daily partition and a day-granular TTL every row in a part
expires at the same instant, so expiry is a whole-part drop instead of a rewrite
that reads the part to produce an empty one. `query_log` and `part_log` are the
exception: operator-owned, still at the default `0`, a follow-up once their
operator XML has been read off a pod. `text_log` runs at `level` **information**
since the same date: at `trace` it was the largest `system.*` table on
2026-09-07 (~60 k rows/hour, measured flat after the merge retry storm ended, so the storm was not
the cause). `metric_log` uses `schema_type` **`transposed_with_wide_view`**: one
row per metric instead of ~1,900 columns. On ClickHouse 26.7 this mode does not
expose the old wide columns through a compatibility view; that is safe here
because nothing on the platform queries `system.metric_log`. Merge memory scales
with column count, and before the change one merge peaked at 1.27 GiB. The
server caps itself at 0.9 of the container's memory limit: about 1.80 GiB with the
2 Gi limit in force since 2026-09-06.

Before the platform set a TTL, `metric_log`, `asynchronous_metric_log`,
`text_log`, `error_log` and `background_schedule_pool_log` had **no expiry at
all** and grew for the life of the cluster: ~59 % of all system-log bytes at 46
minutes uptime. `metric_log` was the one that mattered: roughly 1,900 columns and
one row per second whether or not anything was querying, a fixed cost that does
not scale down when idle. The platform now collects it every 15 seconds. `system.*` tables are ordinary local `MergeTree`, not replicated, so
that growth is **per replica**, on each node's own filesystem.

`query_thread_log` is absent by design: the same operator config removes it.

##### `trace_log`: the biggest table, and it is not query traffic

Measured on a 14-hour-old cluster (2026-09-06): **6.3 million rows, 145 MiB**, the
largest `system.*` table by a wide margin and still climbing at roughly 1.2 M
rows/hour. At the operator's 30-day TTL that projects to **7.3 GiB per replica**,
22 GiB across the three. `system.*` tables are local, not replicated, so each
node pays in full. Nothing would have stopped it: the PVCs are 10 Gi but
local-path enforces no quota, so `df` inside the pod reports the *node* filesystem
(299 GiB free here) and ClickHouse sizes itself against that.

The surprise is the source. `query_log` recorded **2–40 queries** in the same
hours, so this is not query profiling. In a 10-minute sample:

| `trace_type` | rows |
|---|---|
| `Memory` | 89,082 |
| `MemoryPeak` | 89,032 |
| `Real` | 9,675 |
| `CPU` | 388 |

**95 % is the memory profiler**, which samples a stack every
`memory_profiler_step` (4 MiB) of allocation by *any* thread, merges and inserts
included. An idle ClickHouse still allocates constantly, so the table grows
whether or not anyone queries it.

The platform therefore overrides the operator and sets `trace_log` to **7 days**
(≈1.7 GiB per replica). Disabling the profiler was the alternative and was
rejected: on that date the cluster ran a 1.12 GiB self-cap (a 1280 Mi limit) that
had already refused ad-hoc admin queries, so memory samples are worth keeping, though not for a month. The
override works because `config.d` loads lexicographically and the platform's file is
`02-system-log-retention.xml` against the operator's
`01-clickhouse-05-trace_log.xml`; everything but the TTL is copied verbatim,
including `ORDER BY event_time`. **The cost of that override:** a future operator
change to its own `trace_log` template is silently ignored here, so re-read that
file on operator bumps.

What those seven days of samples are good for (CPU and memory flame graphs of
one query or of the merges, built with `flameGraph()` and `flamegraph.pl` from
nothing but SQL) is in [Draw a ClickHouse flame graph](profiling-flame-graphs.md).

**Why the partition key moves with the TTL.** The platform-owned tables ship monthly
(`toYYYYMM`). A 7-day TTL on a monthly partition is the misaligned case in
[Partitions and TTL](fundamentals.md#the-alignment-rule): at the default
`ttl_only_drop_parts = 0` expiry deletes rows, which means rewriting
month-sized parts to trim 7-day-old data. Daily partitions make each expiry a
bounded one-day rewrite, and `ttl_only_drop_parts = 1` (set 2026-09-07) turns
that rewrite into a drop. The operator reached the same conclusion for its own
three tables.

**Note:** Count these yourself rather than trusting the table. ClickHouse creates a
system log table **lazily**, on its first write, so a freshly built cluster
shows fewer of them than one that has been running for days:
`query_views_log`, `asynchronous_insert_log` and `blob_storage_log` all arrive
later. What is stable is the shape: which tables the operator manages, which
upstream manages, and which the platform manages.

**That warning was right and still not enough** (2026-09-06). It said the late
arrivals carry "upstream defaults", which quietly assumes a default *exists*.
For `asynchronous_insert_log` (3 d) and `blob_storage_log` (30 d) it does. For
**`query_views_log` it does not**: upstream ships that one with no TTL at all,
and on this platform it is written by our own materialized views
(`otel.otel_traces_trace_id_ts_mv` and the ones in `pg_stat_ch`), one row per
view per insert batch, so without a TTL it grows with ingestion for the life of
the cluster. It is the sixth table in the platform-owned row above. The lesson generalises past ClickHouse: **an audit that
enumerates what exists cannot see what has not been created yet.** Enumerate
the declaration, not the instance.

```sql
-- (1) what EXISTS, with the real retention rather than a yes/no. Extract the
--     number: a presence check cannot tell 7 d from the operator's 30 d, and
--     reading "has TTL" as "ours" is how the sixth table stayed missing.
SELECT name, partition_key,
       extractAll(create_table_query, 'toIntervalDay\\((\\d+)\\)')[1] AS ttl_days,
       formatReadableSize(total_bytes) AS size
FROM system.tables
WHERE database = 'system' AND engine LIKE '%MergeTree'
ORDER BY total_bytes DESC;
```

```bash
# (2) what is DECLARED — the authoritative list, including tables not yet born.
#     Diff this against (1): anything declared, absent, and without a TTL in the
#     effective config is a table that will arrive unbounded.
kubectl exec -n monitoring chi-clickhouse-otel-0-0-0 -c clickhouse -- \
  sh -c "grep -oE '<[a-z_]+_log>' /etc/clickhouse-server/config.xml | tr -d '<>' | sort -u"
```

Measured 2026-09-06: **24 declared, 13 born.** Of the eleven not yet created,
`crash_log` is deliberately left alone (a crash record is the last thing to
expire), and the rest (`backup_log`, `session_log`, `opentelemetry_span_log`,
the lake-format logs, `instrumentation_trace_log`) belong to features this
platform does not use. `opentelemetry_span_log` appeared once analytics queries
began carrying trace context; found without a TTL on 2026-10-29, it now has a
7-day one, and `ClickHouseSystemTablesLarge` watches the whole `system`
database for the next such table. `query_metric_log` was in that list and then appeared on
the 2026-09-07 audit as the seventh table with no TTL. It is now removed from
the config outright. Revisit this list when one of them appears.

**Do not shorten that predicate.** Neither `'TTL'` nor `' TTL '` works:
`metric_log` has ~1,900 columns and one of their *comments* reads `"... TTL
remove requests successfully enqueued"`, so both forms report a TTL the table
does not have. Match the clause, or read what follows `ORDER BY`.

Two procedures for this configuration are under [Operations](#operations): writing its
XML, and dropping the `_N` leftovers after an engine change.

## Reading path

1. **Structured curriculum**: [ClickHouse internals](internals/README.md)
   progresses from architecture to scaling, with one read-only evidence lab per
   chapter and an explicit teach-back gate.
2. **Engine**: [fundamentals](fundamentals.md) (OLAP, columnar, MergeTree, 1×3 vs the VLDB paper)
3. **Junior skill**: [schema-and-queries](schema-and-queries.md) (`ORDER BY` → `EXPLAIN` granules → codecs last)
4. **Trace-id lookup**: [materialized-views](materialized-views.md) (incremental `TO`, not a Postgres index)
5. **Storage lifecycle**: [parts, merges, partitions, and TTL](parts-merges-and-ttl.md)
6. **On call**: [operations](operations.md) → [alert runbooks](../../runbooks/clickhouse/README.md)
7. **Profiler**: [profiling](profiling.md) (reading `system.trace_log`, CPU and memory flame graphs with `flameGraph()`)
8. **Flame graphs**: [profiling-flame-graphs](profiling-flame-graphs.md) (draw a CPU or memory flame graph with SQL and `flamegraph.pl`)
9. **This platform**: [Architecture](#architecture) → [How it works here](#how-it-works-in-this-platform) → [Grafana](grafana.md)
10. **Hands-on**: [Playground](playground.md)
11. **Lookup**: [Glossary](#glossary) · [FAQ](#faq)

Pair with the PostgreSQL [WAL and checkpoints chapter](../postgresql/internals/04-wal-and-checkpoints.md)
if you already know Postgres heap / WAL / B-tree.

## Operations

For symptom-first triage, bounded diagnostics, recovery checks, and alert
evidence levels, start with **[operations.md](operations.md)**. For the storage mechanics behind part
pressure, merge memory, cold-tier moves, and retention, read
**[parts-merges-and-ttl.md](parts-merges-and-ttl.md)**.

### Adding an index to a live table

The DDL image is fresh-only, so a new index in `10-otel_logs.sql` reaches a
fresh cluster only. A running cluster gets it by hand, once, from any replica.
The `Replicated` database propagates both statements to the others.

1. `ALTER TABLE otel.otel_logs ADD INDEX <name> <expr> TYPE … GRANULARITY 100000000`.
   This changes metadata only and returns at once. New parts get the index on
   insert.
2. `ALTER TABLE otel.otel_logs MATERIALIZE INDEX <name>`. This is one replicated
   mutation that builds the index for the parts that already exist. Watch
   `system.mutations` on every replica until `is_done = 1` and
   `parts_to_do = 0`.
3. Diff `SHOW CREATE TABLE otel.otel_logs` against the file. The only expected
   difference is the engine line, where the server fills in
   ReplicatedMergeTree's default arguments. This is why a new index goes
   **last** in the CREATE: `ADD INDEX` appends.

Rollback is `ALTER TABLE … DROP INDEX <name>`, which is instant.

`idx_log_attr_kv` was added this way on Kind on 2026-10-05 (clickhouse-ddl
1.1.0). The materialize finished in about 17s for 42 parts and 34M rows, the
index is 3.0 MiB, and memory stayed near 350 MiB per replica. On the deployed
26.11 it answers `LogAttributes['k'] = 'v'`, `IN` and `mapContainsKeyValue`.
`LIKE` and `mapContainsKey` use only the key index, and `!=` uses no index. Its gain shows when the value also appears
under other keys. Measured on Kind with the index ignored vs used:

| Predicate | Rows read without | Rows read with |
|---|---|---|
| `LogAttributes['refund.id'] = '3'` | 80,169 | 8,109 |
| `LogAttributes['payment.id'] = '1'` | 174,767 | 7,219 |
| `LogAttributes['outbox_id'] = '2'` | 166,575 | 7,219 |

When the key and value always occur together (`http.route` + `409`), the
existing pair already prunes to the same granules, and the new index adds
nothing.

### Writing this config: XML forbids `--` inside a comment

Learned by crash-looping the cluster on 2026-09-06. `spec.configuration.files`
carries raw XML inside a YAML string, and **nothing in the repo parsed it**:
kustomize, kubeconform and the CRD schema all see a string. ClickHouse is the
first reader, at startup, and it does not degrade: a malformed file is
`SAXParseException: Invalid token`, the server refuses to boot, and the operator
walks that into `CrashLoopBackOff` one replica at a time.

The trigger was an em-dash typed as `--` inside an `<!-- … -->` block, which XML
does not allow. `make validate` passed and the sync went out.

Two things came out of it. Keep explanatory prose in the **YAML** comments above
`files:`, where the existing block already lives, and leave the XML minimal. And
the validation script (`flux-validate.sh`) now parses every entry in `configuration.files`, so the
same mistake fails locally instead of on the cluster.

### After changing a system table's engine: drop the `_N` leftovers

Observed end to end on 2026-09-06, when `trace_log` and `query_views_log` were
added to the block that manages
[the engine's own log tables](#the-engines-own-log-tables). The rename is **per replica and per table, at that table's
first write after the config change**, so the two behaved completely differently
on the same cluster at the same moment:

| Replica | `trace_log` | `query_views_log` |
|---|---|---|
| 0 | renamed at once: `trace_log_0` (147.9 MiB, 30 d) beside a fresh 7 d table | not renamed yet |
| 1 | renamed: `trace_log_0` (140.3 MiB) | renamed: `query_views_log_0` (190 KiB) |
| 2 | renamed: `trace_log_0` (113.1 MiB) | not renamed yet |

`trace_log` flipped instantly on every replica because the memory profiler writes
to it constantly; `query_views_log` only flipped where a materialized-view insert
happened to land. **A cleanup pass straight after the apply will therefore miss
tables**, which is why this is a step to repeat rather than a one-shot.

**Note:** The suffix increments, and matching only `_0` hides the rest. That first
cleanup reported "401 MiB reclaimed, 0 leftovers remaining" and was wrong on the
second half: it selected `name LIKE '%_0'`, and so did the check that confirmed
it, so a query that could not see `_1` was used to prove `_1` did not exist. A
later config edit found **`trace_log_1` holding 153 MiB at the original 30-day
TTL** on one replica, plus `query_views_log_0`, `_1` and `_2`: three
generations of the same table. Across the three replicas **~430 MiB** was still
there. Every engine change mints another generation, so match the number, not
the digit zero: `match(name, '_log_[0-9]+$')`, as the query below does.

Changing the engine definition does **not** ALTER the table. ClickHouse renames
the old one to `<name>_N` and creates a fresh one. The renamed copy keeps its old
engine, including its old TTL, so it self-drains when the former table already
had retention. Dropping it is optional immediate reclamation. The exception is
an old `query_metric_log`: it had no TTL, and `remove="1"` prevents new writes
without deleting the table, so an upgraded cluster must drop that leftover
explicitly after review.

The rename is **lazy**: measured on 26.7.3.19, it happens at each table's first
write after the config change, not at startup. So this cannot be a single pass
straight after apply: re-run it until nothing is returned.

```sql
-- Run interactively on each replica with clickhouse-client --ask-password.
SELECT name, formatReadableSize(total_bytes), engine_full
FROM system.tables
WHERE database = 'system' AND match(name, '_log_[0-9]+$');
```

Drop what that lists (`DROP TABLE system.<name> SYNC` for **each** name it
returns, `_1` and `_2` included), then repeat after a few hours to catch the
tables that had not been written to yet. Verify with the same `match(...)`
pattern you dropped with; a narrower check will happily report success.

### Query examples

Run from Grafana Explore (datasource **ClickHouse**) or `clickhouse-client`:

```sql
-- Error rate by service, last 7 days (SQL the ops primaries can't express)
SELECT ServiceName,
       100.0 * countIf(StatusCode = 'Error') / count() AS err_pct
FROM otel.otel_traces
WHERE Timestamp > now() - INTERVAL 7 DAY
GROUP BY ServiceName ORDER BY err_pct DESC;

-- p95 latency by operation
SELECT ServiceName, SpanName, round(quantile(0.95)(Duration)/1e6, 2) AS p95_ms
FROM otel.otel_traces GROUP BY ServiceName, SpanName ORDER BY p95_ms DESC LIMIT 20;

-- Cross-signal: correlate logs to traces on trace_id (one store, one query)
SELECT t.ServiceName AS service,
       count(DISTINCT t.TraceId) AS traces,
       count(l.TraceId)          AS correlated_logs
FROM otel.otel_traces t
ANY LEFT JOIN otel.otel_logs l ON t.TraceId = l.TraceId
WHERE t.TraceId != '' GROUP BY service ORDER BY traces DESC;
```

### Data not appearing

1. **Drive traffic**, then wait **~30–45s** (OTLP export + batch lag).
2. Collector export errors: `otelcol_exporter_send_failed_*` for the `clickhouse`
   exporter, or `kubectl logs -n monitoring deploy/otel-collector-opentelemetry-collector | grep -i clickhouse`.
3. ClickHouse reachable? `SELECT 1` (see [Playground](playground.md)).
4. Tables exist? `SHOW TABLES FROM otel`. They are created by the `clickhouse-schema`
   Job, not by the exporter. If they are missing, read
   `kubectl -n monitoring logs job/clickhouse-schema`: a wrong password or an
   unreachable replica fails the Job loudly rather than leaving a partial schema.
5. VictoriaLogs/VictoriaTraces still receiving? They are independent sinks: ClickHouse being
   down must not affect them (`sending_queue` isolates backpressure).

## Grafana

Grafana turns the `otel` tables into an explorable logs/traces UI and a SQL
dashboard surface. The provisioned dashboards are documented in
[ClickHouse in Grafana](grafana.md): the standard suite (Overview → Logs →
Traces), the service deep dive, and the platform-wide *OTel logs+traces SQL*
board. The cluster and the local-stack do not carry the same set: on the cluster
the plugin's own boards stand in for our explorers and deep dive. The same page holds the datasource, the panel grammar and the query
performance rules.

## Metrics & alerting

**Deployed and audited.** The 2026-09-10 Kind audit observed all three server
scrapes, all four ClickHouse engine metric-producer paths, and all 22 rules then
deployed loaded with `health=ok`. The group has grown since: [Alerts](#alerts) has
the command that counts it. See the [dated evidence](repo:homelab/docs/audits/2026-09-10-clickhouse-kind.md). The
local-stack does not run the operator, so operator and replication rules are
cluster-only.

The dashboards in [ClickHouse in Grafana](grafana.md) watch the **data** (OTel rows over the SQL
datasource). This section is the **engine**: is the server up, is the disk
filling, are merges keeping pace with inserts. Before this landed the engine
view was blind: no scrape, no alert. A dead ClickHouse used to surface in the
worst possible way too: the collector's `create_schema` startup step blocked
every restart until the store returned. Since RFC-0028 it does not: the
collector owns no DDL, so a dead store costs the ClickHouse sink and nothing
else.

### Metric sources

| Endpoint | Producer | Families | Use |
|---|---|---|---|
| operator Service `:9999/metrics` (port `op-metrics`) | Altinity operator | `clickhouse_operator_chi_reconciles_*`, `clickhouse_operator_host_reconciles_*`, pod events | Control-plane health |
| operator Service `:8888/metrics` (port `ch-metrics`) | metrics-exporter sidecar | `chi_clickhouse_metric_*` (system.metrics), `chi_clickhouse_event_*` (system.events), `chi_clickhouse_async_metric_*`, disks, parts, `chi_clickhouse_system_errors_*` | Engine health per CHI |
| CHI pod `:9363/metrics` (`settings.prometheus/*`) | `clickhouse-server` itself | `ClickHouseMetrics_*`, `ClickHouseProfileEvents_*`, `ClickHouseAsyncMetrics_*`, `ClickHouseErrorMetric_*` | Per-replica granularity |

Both operator endpoints are scraped by the **chart's ServiceMonitor**
(`serviceMonitor.enabled` in the operator HelmRelease).

**The third source was enabled with replication** ([RFC-0028](../../decisions/rfc/RFC-0028/)),
and the reason is worth keeping: at 1×1 the exporter's endpoint carried every
engine signal the alerts needed and a per-pod scrape would only have duplicated
it. Three replicas change the question the metrics have to answer. The exporter
aggregates by CHI, so it cannot say *which* replica is sick, and
`ClickHouseMetrics_ReadonlyReplica` (a replica that lost its Keeper session and
silently stopped accepting writes while still serving reads) has no equivalent
in the exporter's view at all. It is scraped per pod by the PodMonitor
`clickhouse-server` (`job="clickhouse-server"`, label
`replica`); a PodMonitor rather than a ServiceMonitor because the
operator-generated Services carry only the native, HTTP and interserver ports.

### Alerts

Rules live in the ClickHouse alerts file (see [On this platform](#on-this-platform)),
catalogued in [alert-catalog § ClickHouse (OTel OLAP engine)](../../observability/alerting/alert-catalog.md#clickhouse-otel-olap-engine).
Do not preserve a hand-maintained count as architecture. The canonical command
is:

```bash
yq '.spec.groups[] | select(.name == "observability-clickhouse") | .rules | length' \
  kubernetes/infra/configs/observability/metrics/prometheusrules/observability/clickhouse-alerts.yaml
```

It returned **22** in the 2026-09-10 audit; VMAlert loaded the same 22 and every
`runbook_url` resolved.

The spine:

- The **reachability pair**: `ClickHouseReplicaUnreachable` (warning:
  one of three cannot be fetched, its peers still serve) escalating to
  `ClickHouseAllReplicasUnreachable` (critical: the store is down and the
  edge access log, which lives nowhere else, is being dropped).
- The **replication pair**: `ClickHouseZooKeeperExceptions` and
  `ClickHouseReadonlyReplica`, which catch
  the failure nothing else notices, because a replica that lost its quorum keeps
  answering reads while falling behind.
- The **disk pair** (<15% warn, <5%
  critical, now counting data stored three times, pinned to `disk="default"` since
  the cold tier gave the exporter `s3` / `s3_cache` series too).
- The **cold-tier
  signal** `ClickHouseS3Errors` (a replica failing S3 requests against RustFS:
  hot-window reads and INSERTs survive, cold reads and moves do not).
- The **insert-pressure ladder** (too-many-parts → delayed → rejected, with
  `ClickHouseTooManyPartsPerPartition` covering the dimension the guards actually
  enforce and `ClickHouseInsertsFailing` catching every other INSERT error).
- The consumer-side **ExporterUnhealthy** (the collector's
  `send_failed_*{exporter="clickhouse"}`: the collector can be up while its
  ClickHouse exporter backpressures).

The 2026-09-08 audit added a **replication trio** the group had no equivalent
for: `ClickHouseReplicationLag` (a replica five minutes behind serves stale
data to a third of Grafana queries with no error anywhere),
`ClickHouseKeeperSessionLost` (the gauge that drops the instant a Keeper session
goes, unlike the exceptions rate or the readonly end state) and
`ClickHouseReplicatedDataLoss` (critical at the first increment). It also added
`ClickHouseServerNotScraped`, the `absent()` guard on the `:9363` PodMonitor:
every rule built on a `ClickHouse*_` server metric goes silent without that scrape.

### Dashboard

`ClickHouse Server / Engine` (folder ClickHouse, VictoriaMetrics datasource,
not the SQL one): up/uptime, query and insert rates, the insert-pressure
ladder, parts and merges, disk and memory, a `system.errors` top-N table, and
the operator's reconcile counters.

### Runbook entry points

Use the [ClickHouse runbook index](../../runbooks/clickhouse/README.md) for the
one-file-per-alert inventory and evidence level. Start with
[ClickHouse operations](operations.md) when the symptom is not yet mapped to an
alert. The main paths are:

- Reachability and replication: degraded replica, full outage, Keeper quorum,
  read-only state, lag, and replicated data loss.
- Storage lifecycle: node filesystem pressure, RustFS/S3 errors, part debt,
  delayed or rejected inserts, merges, and TTL.
- Control and ingest: operator health, server scrape coverage, Collector queue,
  and exporter failures.

Schema disagreement is a manual workflow rather than a deployed alert. Compare
`SHOW CREATE TABLE` and `system.replicas` on all three replicas, then inspect the
`clickhouse-schema` Job. Re-running that Job changes cluster state: capture the
failed assertion, verify committed DDL, state the blast radius, and reconcile
only the `clickhouse-schema-local` wave. Never drop the `otel` database as first
response; the Collector runs `create_schema: false` and cannot rebuild it.

## Glossary

| Term | Meaning |
|------|---------|
| **Part** | Immutable insert batch on disk |
| **Merge** | Background job that combines parts |
| **Granule** | Default ~8192-row read block |
| **Sparse index** | Index of first-row keys per granule (from `ORDER BY`) |
| **Skipping index** | Extra prune aid (minmax / set / bloom) |
| **Materialized view** | Insert trigger with a `TO` table (in `otel`: the `trace_id` time range): [materialized-views.md](materialized-views.md) |
| **TTL** | Time-based expiry; here drops whole day-partitions |
| **CHI** | `ClickHouseInstallation`, the Altinity operator's CR |
| **Keeper** | ClickHouse Keeper quorum: replica metadata; lost session → replica read-only |
| **`TO` table** | Storage target of an incremental MV; `system.parts` is inspected here, not on the view |
| **Sparse primary index** | One mark per granule from `ORDER BY`. See [fundamentals](fundamentals.md) |

## FAQ

**Does this replace VictoriaLogs / VictoriaTraces?**
No. They remain the day-to-day ops primaries; ClickHouse is supplementary
long-retention SQL. All backends run in parallel by design.

**Does adding ClickHouse change any service code?**
No. `pkg/obsx` / `pkg/grpcx` are untouched; it is a Collector-exporter change.

**Do metrics go to ClickHouse?**
Never. Metrics stay on VictoriaMetrics; only the traces + logs pipelines fan out here.

**Why do trace counts look low?**
Traces are head-sampled at the edge (50% cluster baseline, 100% on Kind), so a trace count is a floor on real traffic rather than a total. The gap is about 2x in the cluster baseline, not the 10x it used to be. Use `otel_logs` (100%) for counting; treat
`otel_traces` as exemplars joined on `trace_id`.

**Can ClickHouse replace PostgreSQL?**
No. Postgres is the ACID source of truth; ClickHouse is analytics-only.

**How is the password managed?**
OpenBAO → `clickhouse-credentials` `ClusterExternalSecret` in-cluster; an inline
dev password in local-stack.

## On this platform

| Object | File |
|---|---|
| Altinity operator HelmRelease (`serviceMonitor.enabled`) | [`kubernetes/infra/controllers/clickhouse-operator/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/clickhouse-operator/helmrelease.yaml) |
| `ClickHouseInstallation` `clickhouse` and its `configuration.files` | [`kubernetes/infra/configs/clickhouse/`](repo:homelab/kubernetes/infra/configs/clickhouse/) |
| PodMonitor `clickhouse-server` | [`kubernetes/infra/configs/observability/metrics/podmonitors/clickhouse-server.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/podmonitors/clickhouse-server.yaml) |
| Alert rules, group `observability-clickhouse` | [`kubernetes/infra/configs/observability/metrics/prometheusrules/observability/clickhouse-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/observability/clickhouse-alerts.yaml) |
| Validation script that parses `configuration.files` | [`scripts/flux-validate.sh`](repo:homelab/scripts/flux-validate.sh) |
| Schema DDL for the `clickhouse-schema` Job | [`images/clickhouse-ddl/sql/` (duynhlab/images)](https://github.com/duynhlab/images/tree/main/images/clickhouse-ddl/sql/) |

### Deployment summary

| Aspect | Value |
|---|---|
| Status | **Deployed**: local-stack + cluster (RFC-0019 Phase B) |
| Role | **Supplementary** OLAP for logs+traces SQL. Runs **alongside** VictoriaLogs / VictoriaTraces (day-to-day ops primaries), which are **unchanged** |
| Engine | `clickhouse/clickhouse-server:26.11`, ReplicatedMergeTree, **1 shard × 3 replicas** on a 3-node ClickHouse Keeper quorum |
| Operator | Altinity `clickhouse-operator` `0.27.4` + a `ClickHouseInstallation` CR and a `ClickHouseKeeperInstallation` CR |
| Ingest | OTel Collector contrib `clickhouse` exporter: fan-out on the **traces + logs** pipelines (metrics stay on VictoriaMetrics, **never** here) |
| Tables | `otel.otel_logs`, `otel.otel_traces` (+ `otel_traces_trace_id_ts` MV), created by the **`clickhouse-schema` Job** from DDL committed in git; the exporter only INSERTs. A second database, `pg_stat_ch` (`events_raw`, two rollups and `errors_recent`), holds PostgreSQL per-execution events written by the CNPG clusters' pg_stat_ch extension as an INSERT-only user: [query-telemetry.md](../postgresql/monitoring/query-telemetry.md). A third, `analytics` (a Replicated database: raw tables written by PeerDB CDC + ten `*_live` serving views), is created by `clickhouse-schema` and filled by the `cdc-local` wave ([Commerce CDC](../postgresql/cdc/README.md)); the CHI declares `analytics_reader`, SELECT on those ten views only, for analytics-service: [Commerce analytics](#commerce-analytics) |
| Retention | `otel.*` and `pg_stat_ch.events_raw`: **TTL 90 days** (`ttl_only_drop_parts`) vs 7d on the ops primaries (the long-retention payoff); parts older than **7 days move to the RustFS cold tier** first ([details](#cold-tier-on-rustfs)). The `pg_stat_ch` rollups move after 30 days and also expire at 90; `errors_recent` expires at 30. The engine's own `system.*` log tables run [7–30 days from three different owners](#the-engines-own-log-tables) |
| Storage | hot: local PVC `standard` `10Gi` **per replica** (cluster) + small keeper PVCs; cold: RustFS bucket `clickhouse-otel/{replica}/` behind a 1Gi local cache (policy `hot_cold`); a named `clickhouse-data` volume and no tier (local-stack, which stays single-node) |
| Query | Grafana `grafana-clickhouse-datasource` **4.26.0** (`uid: clickhouse`, native `:9000`) + the provisioned dashboards in the **ClickHouse** folder ([which boards run where](grafana.md)) |
| App code | **Unchanged**: `pkg/obsx` / `pkg/grpcx` untouched; adding ClickHouse is a Collector-exporter change |

### How it works in this platform

| Aspect | Detail |
|--------|--------|
| **Engine** | `clickhouse/clickhouse-server:26.11`, ReplicatedMergeTree, 1 shard × 3 replicas ([ADR-065](../../decisions/adr/ADR-065-clickhouse-replicated-topology/)) |
| **Operator** | Altinity `altinity-clickhouse-operator` `0.27.4` (HelmRelease in the `controllers` wave, ns `monitoring`); CRDs health-checked before the CHI applies (`kubernetes/infra/controllers/clickhouse-operator/`) |
| **Instance** | `ClickHouseInstallation` `clickhouse` (cluster `otel`) → StatefulSets `chi-clickhouse-otel-0-{0,1,2}`, one per node (host anti-affinity); own Flux Kustomization `clickhouse-local` `dependsOn [controllers-local, secrets-local, clickhouse-keeper-local, storage-local]`, health-checking **all three** (`kubernetes/infra/configs/clickhouse/`) |
| **Coordination** | `ClickHouseKeeperInstallation` `keeper`, 3 replicas, referenced by name (`zookeeper.keeper.name`); holds the replication metadata. A replica that loses its Keeper session serves reads and refuses writes |
| **Storage** | PVC `standard` `10Gi` per replica (`volumeClaimTemplates`) + keeper data `2Gi` (no log PVC: the operator's keeper logs to console); S3 disk `s3` on RustFS + cache disk `s3_cache` + policy `hot_cold` from `03-storage-rustfs.xml` on the CHI, credentials via `from_env` from `clickhouse-rustfs-credentials`; local-stack uses a named `clickhouse-data` volume |
| **Credentials** | `default` user password from OpenBAO `secret/local/infra/clickhouse/admin` via the `clickhouse-credentials` `ClusterExternalSecret` → Secret in `monitoring` (selector label `platform.duynhlab/clickhouse`); local-stack uses an inline dev password |
| **Ingest** | Collector contrib `clickhouse` exporter on the `traces`, `logs/clickhouse` and `logs/vector` pipelines (the last fed only by Vector's pod logs on the `otlp/vector` receiver, `:4319`; rows carry `LogAttributes['log.source']='vector'`), **INSERT-only** (`create_schema: false`); `async_insert`, `sending_queue`, `retry_on_failure`; password via `${env:CLICKHOUSE_PASSWORD}` (`extraEnvs` secretKeyRef) |
| **Schema owner** | The `clickhouse-schema` **Job**, SQL in `images/clickhouse-ddl/sql/` (duynhlab/images), mounted as an image volume ([ADR-077](../../decisions/adr/ADR-077-image-volume-schema-delivery/)). It creates the `otel`, `pg_stat_ch` and `analytics` databases with `ENGINE = Replicated` on each replica, then the tables of the first two once; the database's Keeper log propagates them. TTL 90d and the 7-day `TO VOLUME 'cold'` move live in that DDL. Fresh-only: there is no migration path, a pre-tier cluster is rebuilt by `make up`; a new index on a live table is added by hand ([Adding an index to a live table](#adding-an-index-to-a-live-table)) |
| **Security** | `runAsNonRoot`, `runAsUser: 101`, `fsGroup: 101`, `allowPrivilegeEscalation: false`, drop `ALL` caps, `seccompProfile: RuntimeDefault`; `/ping` liveness+readiness; pinned image (PSS-baseline + no-latest) |
| **Access** | Grafana datasource `uid: clickhouse` (`clickhouse-clickhouse.monitoring.svc.cluster.local:9000`, native, password via `valuesFrom`); **not** on any public Ingress; the `default` password is the access control (no NetworkPolicy: `monitoring` has no default-deny and netpol is inert on kindnet; a `:9000`/`:8123` NetworkPolicy is a follow-up for an enforcing CNI) |
| **Startup ordering** | `clickhouse-keeper-local` → `clickhouse-local` → `clickhouse-schema-local` (the Job, `wait: true`) → `tracing-local`. The collector runs no DDL, so it must not start before the schema exists: it can no longer create what it is missing. In local-stack, which is single-node, the exporter still creates its own schema via `depends_on: service_healthy` |
| **Why the store's wave has no `wait`** | `wait` and `healthChecks` are mutually exclusive in Flux and `wait` wins. `configs/clickhouse` applies only custom resources, whose status kstatus cannot assess, so `wait: true` made that wave report Ready in **371ms with zero pods** and released downstream early. It gates on the three operator-created ClickHouse StatefulSets instead, and `clickhouse-keeper-local` gates on Keeper's three the same way. The schema wave is the opposite case: it applies a Job, which kstatus does assess, so it uses `wait: true` |
| **Why the Job, not the exporter** | Exporter-owned `ON CLUSTER` DDL cannot reach a replica that joins the distributed-DDL queue later, and `IF NOT EXISTS` blocks every repair. Measured twice: schema on 1 of 3, then 2 of 3 replicas after the ordering fix. The Job sidesteps the queue entirely: database per replica, tables once inside a `Replicated` database |
| **Dashboards** | The **ClickHouse** Grafana folder: see [ClickHouse in Grafana](grafana.md). local-stack uses the file provider; the cluster uses `GrafanaDashboard` CRs, fed by `configMapGenerator` for our own boards and by URL for the plugin's |
| **local-stack** | `clickhouse` compose service (`:8123` HTTP, `:9000` native), collector `clickhouse` exporter, Grafana plugin + provisioned datasource; e2e audit check **C5** (`SELECT count() FROM otel.otel_traces/otel_logs`) |

The Collector's other sinks are untouched: VictoriaLogs and VictoriaTraces
keep receiving, and the metrics pipeline never routes to ClickHouse.

### Commerce analytics

RFC-0019's optional batch "Phase A" sketch is superseded by
[RFC-0030](../../decisions/rfc/RFC-0030/README.md): commerce facts reach an
isolated `analytics` database, and `analytics-service` serves one staff-only
overview from it ([contract](../../services/api/analytics.md)). Postgres stays
authoritative.

Deployed today: the `analytics` database with PeerDB-shaped
`ReplacingMergeTree(_peerdb_version)` raw tables and ten `*_live` views read
with `FINAL`, and the `analytics_reader` user (native `:9000`, no TLS
listener) that analytics-service uses. Its password is the access control: the
NetworkPolicy in the `analytics` namespace limits who can call
analytics-service, and nothing fences ClickHouse's `:9000`. On
Kind the raw tables are written by PeerDB's three mirrors as `analytics_ingest`
(`ReplicatedReplacingMergeTree`) and the views are owned by the non-login
`analytics_view_owner` ([docs/databases/postgresql/cdc](../postgresql/cdc/README.md)); in
local-stack the `analytics-fixture` compose service seeds the same shape and
`analytics-heartbeat` refreshes the three source heartbeats every 30 s.

## Limits

| Item | Limit |
|---|---|
| Schema migration | None. The DDL image is fresh-only: a pre-tier cluster is rebuilt by `make up`, and a new index on a live table is added by hand |
| Network fence on `:9000`/`:8123` | No NetworkPolicy. The `default` password is the access control; a NetworkPolicy is a follow-up for an enforcing CNI |
| Cold tier on Kind | The production shape, not capacity: every disk is a hostPath directory on the same node filesystem, and cold bytes exist three times |
| `ttl_only_drop_parts` on `query_log` and `part_log` | Still at the default `0`: operator-owned, a follow-up once their operator XML has been read off a pod |
| Operator and replication alert rules | Cluster-only. The local-stack does not run the operator |
| Schema disagreement between replicas | A manual workflow rather than a deployed alert |

## Related

### On this site

- Learning: [fundamentals](fundamentals.md) · [schema and queries](schema-and-queries.md) · [materialized views](materialized-views.md)
- [ClickHouse internals curriculum](internals/README.md): explanation-first chapters grounded in read-only evidence from this deployment
- Other pages of this folder: [ClickHouse in Grafana](grafana.md) · [playground](playground.md) · [draw a flame graph](profiling-flame-graphs.md) · [analytics telemetry and operations](analytics/README.md) · [runtime audit evidence](repo:homelab/docs/audits/README.md)
- Design: [RFC-0019](../../decisions/rfc/RFC-0019/) · [ADR-023](../../decisions/adr/ADR-023-clickhouse-observability-olap/) · [RFC-0028](../../decisions/rfc/RFC-0028/) · [ADR-065](../../decisions/adr/ADR-065-clickhouse-replicated-topology/)
- Observability hub: [`docs/observability/README.md`](../../observability/README.md)

### External references

- [Architecture overview (VLDB 2024)](https://clickhouse.com/docs/concepts/core-concepts/academic-overview)
- [ClickHouse docs: MergeTree](https://clickhouse.com/docs/engines/table-engines/mergetree-family/mergetree)
- [Altinity clickhouse-operator](https://github.com/Altinity/clickhouse-operator)
- [OpenTelemetry Collector: ClickHouse exporter](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/exporter/clickhouseexporter)
- [Grafana ClickHouse datasource](https://grafana.com/docs/plugins/grafana-clickhouse-datasource/latest/) · [ClickHouse docs: Using Grafana](https://clickhouse.com/docs/observability/grafana)
