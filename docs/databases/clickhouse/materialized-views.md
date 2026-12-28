---
type: explanation
summary: "How the deployed trace-id materialized view keeps its lookup table current on insert, and how to inspect it."
verified: "2026-12-28 homelab@958176b6"
---

# Materialized views

On this platform a materialized view is an **insert trigger**: each new part
written to `otel_traces` runs the view's `SELECT` **on that part** and
appends the result to a **target table**. There is no nightly full refresh.
This page covers the trace-id view, the one view in the `otel` database, and how an SRE inspects it; the hands-on
copy is in the [Playground](playground.md#the-trace_id-materialized-view).

## Why it exists

### Trace lookup by ID

`otel_traces` is sorted `(ServiceName, SpanName, toDateTime(Timestamp))`. Grafana still needs
"open this `TraceId`". A second, small table sorted `(TraceId, Start)` holds
the min/max timestamp per id. The MV keeps that table current as spans
arrive.

Do not expect `EXPLAIN` on `otel_traces` to "see" the MV the way Postgres
uses an index. The MV is **another table**. You query it (or Grafana does),
then restrict `otel_traces` with the time window it returns.

## How it works

### Incremental `TO` (what we run)

Vendor docs call this a materialized view with an explicit **`TO`** table.
The view **owns no storage**: that is required inside a `ENGINE = Replicated`
database (an inner engine on the view itself is the shape we avoided).

From git (`40-otel_traces_trace_id_ts_mv.sql`, without the declared column list):

```sql
CREATE MATERIALIZED VIEW IF NOT EXISTS otel.otel_traces_trace_id_ts_mv
TO otel.otel_traces_trace_id_ts
AS SELECT
    TraceId,
    min(Timestamp) AS Start,
    max(Timestamp) AS End
FROM otel.otel_traces
WHERE TraceId != ''
GROUP BY TraceId;
```

On each insert into `otel_traces`, ClickHouse evaluates that aggregate
**against the new block**, not the whole history. Rows land in
`otel_traces_trace_id_ts` (`ORDER BY (TraceId, Start)`). `Start`/`End` on
the view are `DateTime64(9)` and the target columns are `DateTime`. The
DDL file comments that ClickHouse casts on insert; do not "fix" it.

**Refreshable** materialized views (periodic `SELECT` over the full source)
and **cascading** MVs (view on view) are ClickHouse features this cluster
does **not** use. Skip them until a design record says otherwise.

### Figure 5 is a different pattern

Vendor Figure 5 shows **aggregating** materialized views: `-State` /
`-Merge` combinators and AggregatingMergeTree merging partial aggregates.
That is a real observability **rollup** pattern (pre-aggregated metrics from
spans). It is **not** `otel_traces_trace_id_ts`, which stores min/max
timestamps per `TraceId` on an ordinary ReplicatedMergeTree. The platform does run
this pattern in the `pg_stat_ch` database: see
[On this platform](#on-this-platform).

[![Aggregating materialized view with State combinators: observability rollup pattern, not the deployed trace-id MV](image/ch-vldb-fig-05-aggregating-mv.png)](image/ch-vldb-fig-05-aggregating-mv.png)

Source: vendor Figure 5 of the architecture overview.

## How an SRE inspects it

The three checks run in this order.

### Confirm `TO`, not inner storage

```sql
SHOW CREATE TABLE otel.otel_traces_trace_id_ts_mv;
```

You should see `TO otel.otel_traces_trace_id_ts` and the `SELECT` above.
The full DDL is listed under [On this platform](#on-this-platform).

### Health lives on the **target** table

`system.parts` on the **view name** is the wrong place. Count parts, rows,
and compression on `otel_traces_trace_id_ts`:

```sql
SELECT table, count() AS parts, sum(rows) AS rows,
       formatReadableSize(sum(data_compressed_bytes)) AS comp,
       round(sum(data_uncompressed_bytes)/sum(data_compressed_bytes),1) AS ratio
FROM system.parts
WHERE database = 'otel' AND table = 'otel_traces_trace_id_ts' AND active
GROUP BY table;
```

If inserts into `otel_traces` succeed but this table stays empty, the MV was
created late or is missing. The DDL file's comment says lookups fail **with no
error**. Recreate order: traces table → target table → MV.

### Lookup, then EXPLAIN both tables

Typical path: filter `TraceId` on the small table, take `Start`/`End`, query
`otel_traces` in that window (Grafana's waterfall does this). Prove prune on
**both**:

```sql
EXPLAIN indexes = 1
SELECT Start, End FROM otel.otel_traces_trace_id_ts
WHERE TraceId = '00000000000000000000000000000000';  -- replace with a real id

EXPLAIN indexes = 1
SELECT count() FROM otel.otel_traces
WHERE TraceId = '00000000000000000000000000000000'
  AND Timestamp >= now() - INTERVAL 1 HOUR
  AND Timestamp <= now();
```

On the main table, `TraceId` rides the **bloom** skip index, not the
primary key. A tight time window still helps partitions (`toDate(Timestamp)`).
How to read `Granules: a/b`: [schema-and-queries](schema-and-queries.md).

Playground copy-paste: [the trace_id materialized view](playground.md#the-trace_id-materialized-view).

## On this platform

The MV of the `otel` database is `otel.otel_traces_trace_id_ts_mv`, which writes to
the table `otel.otel_traces_trace_id_ts`. Its job is to compact `TraceId → [Start, End]`
so a single-trace lookup can bound time on the large `otel_traces` table.
Refreshable MVs, cascading MV chains and AggregatingMergeTree `-State` rollups
as the trace-id index are not used.

Grafana Trace Explorer resolves a trace id to a time range via this table,
then loads the waterfall from `otel_traces`. That is documented in
[ClickHouse in Grafana](grafana.md#explore--tracelog-linking). The MV is
observability **lookup**, not a metrics rollup.

The `pg_stat_ch` database has three more views, all fed by inserts into
`pg_stat_ch.events_raw`
([query telemetry](../postgresql/monitoring/query-telemetry.md)):

| View | What it writes |
|---|---|
| `query_stats_5m_mv`, `db_app_user_1m_mv` | `-State` partial aggregates into AggregatingMergeTree rollups, the pattern of Figure 5 |
| `errors_recent_mv` | A filtered copy of the error events, with no aggregation |

| Object | File |
|---|---|
| Full DDL | [`images/clickhouse-ddl/sql/` (duynhlab/images)](https://github.com/duynhlab/images/tree/main/images/clickhouse-ddl/sql/) |

## Related

### On this site

- [Fundamentals](fundamentals.md): why the sparse index does not prune a bare `TraceId` filter.
- [Schema and queries](schema-and-queries.md): how to read `Granules: a/b`.
- [Hub](README.md)

### External references

- [Materialized views](https://clickhouse.com/docs/concepts/features/materialized-views) (incremental `TO`)
- [Architecture overview](https://clickhouse.com/docs/concepts/core-concepts/academic-overview): Figure 5 (aggregating contrast)
