---
type: tutorial
summary: "Walk the live MergeTree engine by hand: parts, merges, granule pruning, partitions with TTL, and the trace-id materialized view."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Explore MergeTree by hand

This playground walks the **live** engine with queries on parts, merges,
granule pruning, partitions and the trace-id materialized view. It is for anyone
learning how the `otel` tables behave. It leaves out the mechanism behind each
result: see [fundamentals](fundamentals.md) and
[parts, merges, partitions, and TTL](parts-merges-and-ttl.md).

## Before you start

Explore the **live** engine on the Kind cluster or on local-stack. local-stack
answers the same queries with one replica and smaller numbers.

The output below was captured on **2026-09-29 on the
Kind cluster** (ClickHouse `26.7.16.2`, three replicas, replica `-0-0-0`), about an
hour after a fresh bring-up and half an hour after Vector began sending every pod
log here too ([vector.md](../../observability/logging/vector.md)). Numbers will differ on your
run; the shapes and ratios are the point.

The platform now runs ClickHouse 26.11. The queries of the pruning, part, partition
and view steps were run again on 2026-12-29 on 26.11.33.32 in a local container, with
the same DDL on plain `MergeTree` and generated rows. One result differs, the pruning of `otel_logs`, and
[that step](#see-the-sparse-index-prune-granules) shows both versions.

**Note:** Safe to experiment, with one difference between the two stacks.
local-stack is disposable: create, insert, `OPTIMIZE` and `DROP` freely, and reset
it with `docker compose down -v`, which also deletes the `clickhouse-data` volume.
On the cluster the `otel` database is `ENGINE = Replicated`, so a `CREATE TABLE`
there is replicated to all three hosts. Experiment in a scratch database of
your own (`CREATE DATABASE scratch` on one replica is local to it) and drop it
afterwards. Do not run `OPTIMIZE` on the cluster's `otel` tables: it spends
merge I/O the scheduler would pace and erases the part evidence you came to see
([safe practice lab](parts-merges-and-ttl.md#safe-practice-lab)).

## Steps

### Connect

```bash
# local-stack — HTTP (:8123) or interactive client (:9000)
curl -s 'http://localhost:8123/' -u default:otel --data-binary 'SELECT version()'
docker compose exec clickhouse clickhouse-client --password otel

# cluster — exec into one of the three operator-managed pods.
# Pod name is chi-<chi>-<cluster>-<shard>-<replica>-<ordinal>, so the replicas
# are ...-0-0-0, ...-0-1-0 and ...-0-2-0. Which one you land on matters for any
# system.* question: system.parts, system.replicas and system.replication_queue
# are per-replica views, and the round-robin Service will not tell you who
# answered. Loop over the pods when comparing them.
CH_USER="$(kubectl -n monitoring get secret clickhouse-credentials \
  -o jsonpath='{.data.username}' | base64 -d)"
kubectl exec -it -n monitoring chi-clickhouse-otel-0-0-0 -c clickhouse -- \
  clickhouse-client --user="$CH_USER" --ask-password

# all three, e.g. to confirm a table really has three live replicas
for p in $(kubectl -n monitoring get po -l clickhouse.altinity.com/chi=clickhouse -o name); do
  echo "== $p"
  kubectl -n monitoring exec -it "${p#pod/}" -c clickhouse -- \
    clickhouse-client --user="$CH_USER" --ask-password --query \
    "SELECT table, is_readonly, total_replicas, active_replicas, absolute_delay
     FROM system.replicas WHERE database='otel' FORMAT PrettyCompact"
done
```

### Parts, rows, and compression

```sql
SELECT table, count() AS parts, sum(rows) AS rows,
       formatReadableSize(sum(data_compressed_bytes))   AS comp,
       formatReadableSize(sum(data_uncompressed_bytes)) AS uncomp,
       round(sum(data_uncompressed_bytes)/sum(data_compressed_bytes),1) AS ratio
FROM system.parts WHERE database='otel' AND active GROUP BY table ORDER BY table;
```

```text
┌─table───────────────────┬─parts─┬───rows─┬─comp───────┬─uncomp─────┬─ratio─┐
│ otel_logs               │     6 │ 201201 │ 6.57 MiB   │ 115.66 MiB │  17.6 │
│ otel_traces             │     5 │   8010 │ 395.24 KiB │ 4.94 MiB   │  12.8 │
│ otel_traces_trace_id_ts │     2 │   2930 │ 54.61 KiB  │ 137.34 KiB │   2.5 │
└─────────────────────────┴───────┴────────┴────────────┴────────────┴───────┘
```

Each INSERT batch from the Collector becomes a **part**; background **merges**
combine them. Columnar storage plus per-column codecs gives **17.6×** on logs,
which are repetitive text (the same services, levels, keys); traces compress
less and the MV target, a narrow table of unique ids, hardly at all.

### Watch merges happen

```sql
SELECT event_type, count() FROM system.part_log
WHERE database='otel' AND event_time > now() - 3600
GROUP BY event_type ORDER BY 2 DESC;
```

```text
┌─event_type──────┬─count()─┐
│ RemovePart      │     832 │
│ DownloadPart    │     755 │
│ MergeParts      │     252 │
│ MergePartsStart │     252 │
│ NewPart         │     136 │
└─────────────────┴─────────┘
```

- `NewPart` is an INSERT that landed **on this replica**. `DownloadPart` is a part
  another replica created and this one **fetched** through Keeper. That row only
  exists on a replicated table, and it outnumbers `NewPart` on any replica the
  collector's long-lived connections do not land on: each signal's INSERTs stay
  on one replica ([chapter 08](internals/08-ingestion-pipeline.md)).
- `RemovePart` counts source parts deleted after a merge had replaced them.

Force a merge and read the part names. This is **local-stack only**. On the cluster,
do not force it: watch natural merges instead, as
[internals chapter 04](internals/04-parts-and-merges.md) does with two snapshots
([why](parts-merges-and-ttl.md#safe-practice-lab)). The output below was captured
on Kind on 2026-09-29, before that rule was made consistent across these pages.

```sql
SELECT count() FROM system.parts WHERE database='otel' AND table='otel_logs' AND active;  -- 3
OPTIMIZE TABLE otel.otel_logs FINAL;
SELECT partition, name, rows, level FROM system.parts
WHERE database='otel' AND table='otel_logs' AND active ORDER BY name;
```

```text
┌─partition──┬─name───────────────┬───rows─┬─level─┐
│ 2026-09-29 │ 20260929_0_456_17  │ 202237 │    17 │
│ 2026-09-29 │ 20260929_457_457_0 │    555 │     0 │
└────────────┴────────────────────┴────────┴───────┘
```

A part name is `<partition>_<min block>_<max block>_<level>`. `0_456_17` holds
blocks 0–456; level 17 is the depth of the merge chain behind it, not a count
of merges (one merge takes the highest input level plus one:
[chapter 04](internals/04-parts-and-merges.md)). `457_457_0` is a **brand-new** insert
that arrived while `OPTIMIZE` ran: `FINAL` merges what exists, and ingest never
stops.

### See the sparse index prune granules

**Traces**, whose sort key starts with `ServiceName`:

```sql
EXPLAIN indexes = 1
SELECT count() FROM otel.otel_traces WHERE ServiceName = 'platform.envoy-gateway';
```

```text
PrimaryKey
  Keys: ServiceName
  Condition: (ServiceName in ['platform.envoy-gateway', 'platform.envoy-gateway'])
  Parts: 1/5
  Granules: 1/5
  Search Algorithm: binary search
```

Four of five parts are skipped outright and one granule is read.
`platform.envoy-gateway` is the edge's `service.name` on the cluster. Envoy
Gateway derives it as `<gateway>.<namespace>`, so local-stack, where the gateway
runs in `envoy-gateway-system`, writes `platform.envoy-gateway-system` instead.

**Logs** sort by `(toStartOfFiveMinutes(Timestamp), ServiceName, Timestamp)`,
which makes time the first cut. Both columns below come from one merged part of 27
granules and a five-minute window. The rows are not the same, so compare the
lines of one column with each other, not the two columns:

| `WHERE` | 26.7, Kind, 2026-09-29 | 26.11, local container, 2026-12-29 | Search |
|---|---|---|---|
| `Timestamp >= '…02:30' AND Timestamp < '…02:35'` | **17/27** | **5/27** | generic exclusion |
| the same + `ServiceName = 'clickhouse'` | 13/27 | 3/27 | generic exclusion |
| `toStartOfFiveMinutes(Timestamp)` bounds + the `Timestamp` range | **5/27** | **3/27** | generic exclusion |
| the same + `ServiceName = 'clickhouse'` | **4/27** | 2/27 | generic exclusion |
| `toStartOfFiveMinutes(Timestamp) = '…02:00'` (equality on the key) | 1/27 | 4/27 | binary search |

On 26.7 a bare `Timestamp` range barely used the key's first column, so the window
had to be repeated on the **key expression**. On 26.11 the server derives the bounds
itself: the `PrimaryKey` block of a bare range lists
`toStartOfFiveMinutes(Timestamp)` among its keys. The repeated bounds then only cut
the bucket at the edge of the window. They return the same rows:

```sql
WHERE toStartOfFiveMinutes(Timestamp) >= toStartOfFiveMinutes(toDateTime('2026-09-29 02:30:00'))
  AND toStartOfFiveMinutes(Timestamp) <  toDateTime('2026-09-29 02:35:00')
  AND Timestamp >= '2026-09-29 02:30:00' AND Timestamp < '2026-09-29 02:35:00'
```

How to read `Granules: a/b`: [schema-and-queries](schema-and-queries.md).

### Inspect partitions & TTL

```sql
SELECT table, partition, count() AS parts, sum(rows) AS rows,
       min(min_time) AS oldest, max(max_time) AS newest, any(disk_name) AS disk
FROM system.parts WHERE database='otel' AND active
GROUP BY table, partition ORDER BY table;
```

```text
┌─table───────────────────┬─partition──┬─parts─┬───rows─┬──────────────oldest─┬──────────────newest─┬─disk────┐
│ otel_logs               │ 2026-09-29 │     6 │ 206872 │ 2026-09-29 01:48:51 │ 2026-09-29 02:46:58 │ default │
│ otel_traces             │ 2026-09-29 │     5 │   8011 │ 2026-09-29 01:48:11 │ 2026-09-29 02:46:34 │ default │
│ otel_traces_trace_id_ts │ 2026-09-29 │     3 │   2931 │ 2026-09-29 01:48:11 │ 2026-09-29 02:46:34 │ default │
└─────────────────────────┴────────────┴───────┴────────┴─────────────────────┴─────────────────────┴─────────┘
```

One partition per day (`PARTITION BY toDate(Timestamp)`). Everything is still on
the `default` (hot) disk: parts move to `cold` (RustFS) once every row is 7 days
old, and TTL drops whole partitions at 90 days (`ttl_only_drop_parts = 1`), which
is cheap because nothing is rewritten.

### The trace_id materialized view

```sql
SELECT name, engine FROM system.tables WHERE database='otel' ORDER BY name;
```

```text
┌─name───────────────────────┬─engine──────────────┐
│ otel_logs                  │ ReplicatedMergeTree │
│ otel_traces                │ ReplicatedMergeTree │
│ otel_traces_trace_id_ts    │ ReplicatedMergeTree │
│ otel_traces_trace_id_ts_mv │ MaterializedView    │
└────────────────────────────┴─────────────────────┘
```

The MV is `SELECT TraceId, min(Timestamp) AS Start, max(Timestamp) AS End FROM
otel.otel_traces WHERE TraceId != '' GROUP BY TraceId`. It writes a compact
TraceId → time-range table, so a single-trace lookup does not scan the
service-sorted main table.

## Check your work

Inspect `system.parts` on the **target** `otel_traces_trace_id_ts`, then
`EXPLAIN` both tables: [materialized-views](materialized-views.md).

## Next steps

- [Schema and queries](schema-and-queries.md): how to read `Granules: a/b`.
- [Materialized views](materialized-views.md): `EXPLAIN` on the view's target and on the main table.
