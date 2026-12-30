---
type: how-to
summary: "Turn the samples in `system.trace_log` into a CPU or memory flame graph with SQL and `flamegraph.pl`."
verified: "2026-12-30 homelab@95b11f43"
---

# Draw a ClickHouse flame graph

This page turns the samples that ClickHouse already keeps in
`system.trace_log` into a CPU or memory flame graph with nothing but SQL and
`flamegraph.pl`. It is for anyone who investigates one query or the memory of
one replica. What the table contains, what the settings cost and how the
platform deploys the profiler are in [Profiling ClickHouse](profiling.md),
with three consequences for these procedures under
[Platform behaviour](profiling.md#platform-behaviour).

## Before you start

- A shell with `clickhouse-client` reachable: the
  [secure client pattern](operations.md#secure-client-pattern) with
  `kubectl exec` into one replica, or a `port-forward` of `svc/clickhouse-clickhouse`
  to `8123`/`9000` and the password prompted, never pasted into a command line.
- `flamegraph.pl` from the FlameGraph repository on the same machine. It is a
  single Perl script; `git clone https://github.com/brendangregg/FlameGraph` is
  the whole install.
- Nothing on the cluster changes. Every setting below is a per-query
  `SETTINGS` clause or a per-session `SET`.

## Steps

### CPU flame graph of one query

1. Run the query you want to understand with a fixed `query_id` and a denser
   sampling rate. The ClickHouse docs recommend 100 Hz for a single query; the
   default 1 Hz is tuned for fleet-wide always-on sampling.

   ```sql
   -- replace the SELECT with the panel query you are investigating
   SELECT ServiceName, count()
   FROM otel.otel_traces
   WHERE Timestamp > now() - INTERVAL 1 DAY
   GROUP BY ServiceName
   SETTINGS query_profiler_cpu_time_period_ns = 10000000,
            query_profiler_real_time_period_ns = 10000000;
   ```

   Pass `--query_id=probe-1` to `clickhouse-client`, or read the generated id
   back from `system.query_log`. Then force the buffered samples to disk:

   ```sql
   SYSTEM FLUSH LOGS;
   ```

2. Fold the stacks and render. The `arrayReverse` puts the root at the bottom;
   the date filter keeps the scan to the partitions of today and yesterday.

   ```bash
   clickhouse-client --user="$CH_USER" --ask-password -q "
     SELECT arrayJoin(flameGraph(arrayReverse(symbols)))
     FROM system.trace_log
     WHERE trace_type = 'CPU'
       AND query_id = 'probe-1'
       AND event_date >= today() - 1
     FORMAT TSVRaw
     SETTINGS allow_introspection_functions = 1" \
     | ./FlameGraph/flamegraph.pl --title 'probe-1 CPU' > probe-1-cpu.svg
   ```

   `FORMAT TSVRaw` matters: plain `TSV` escapes the `'` in C++ names such as
   `'lambda'`, which splits one frame into two labels.

   Swap `'CPU'` for `'Real'` to include time spent waiting: a graph that is
   wide in `Real` and narrow in `CPU` is a query bound by IO, locks, or the
   cold tier, not by computation.

3. Read the SVG in a browser. Width is sample count. The widest towers under
   `DB::executeQuery` name the pipeline step; a tower rooted in
   `MergeTreeReadPool` or `S3` frames points at reading, one under
   `Aggregator` at the `GROUP BY`.

A query that already ran, for example a slow Grafana panel reported an hour
ago, has samples at 1 Hz. Skip step 1, take its `query_id` from
`system.query_log` ([query pipeline chapter](internals/02-query-pipeline.md)),
and run step 2 with a time range around `event_time`. Five seconds of query
gives five samples per thread; coarse, but enough to see which stage dominated.

## Memory flame graph: who allocated during merges and inserts

The `Memory` rows need no setup; they are already there for every thread. The
bar width is bytes because `size` is passed as the second argument.

```bash
clickhouse-client --user="$CH_USER" --ask-password -q "
  SELECT arrayJoin(flameGraph(arrayReverse(symbols), size))
  FROM system.trace_log
  WHERE trace_type = 'Memory'
    AND event_time > now() - INTERVAL 2 MINUTE
  FORMAT TSVRaw
  SETTINGS allow_introspection_functions = 1" \
  | ./FlameGraph/flamegraph.pl --countname=bytes --colors=mem \
      --title 'allocations, last 2 min, this replica' > mem-2min.svg
```

Widen the window only after the two-minute graph renders comfortably. To look
at one query instead of the whole server, add `AND query_id = '…'`; to see
only allocations that were never freed, re-run the query with
`memory_profiler_sample_probability = 1` and use the three-argument form
`flameGraph(arrayReverse(symbols), size, ptr)` on the `MemorySample` rows, as
the ClickHouse sampling-profiler guide describes. That mode writes one row per
allocation and deallocation, so keep it to a single short query.

## Fallback when `symbols` is empty

If the `symbols` column comes back as empty arrays, symbolization is off on
that server (it is on here: verified 2026-10-29). The raw addresses in `trace`
can still be resolved on the fly with `addressToSymbol()` and `demangle()`,
under the same session-only setting:

```sql
SET allow_introspection_functions = 1;
SELECT arrayJoin(flameGraph(arrayReverse(arrayMap(x -> demangle(addressToSymbol(x)), trace))))
FROM system.trace_log
WHERE trace_type = 'CPU' AND query_id = 'probe-1' AND event_date >= today() - 1;
```

Do not put `allow_introspection_functions` into the `default` profile, even
though every procedure here needs it: that profile is shared by the Collector
and Grafana, and the introspection functions are deliberately gated. If the column is empty on this cluster the right fix is
an explicit `<symbolize>true</symbolize>` in the `trace_log` override, as a
focused manifest change.

## Verify

Read-only checks, in the order a fresh reader would want them. Record the
output in [audits](repo:homelab/docs/audits/README.md) with the date and ClickHouse version, the
way the internals chapters do.

```sql
-- 1. the profiler settings actually in force
SELECT name, value, changed FROM system.settings
WHERE match(name, 'profiler|introspection|untracked') ORDER BY name;
SELECT name, value FROM system.server_settings WHERE name LIKE '%profiler%';

-- 2. symbolization is on: symbols must not be empty
SELECT trace_type, length(symbols), symbols[1:3]
FROM system.trace_log
WHERE event_date = today() AND trace_type = 'CPU' LIMIT 3;

-- 3. the trace_type mix, to compare with the 2026-09-06 measurement
SELECT trace_type, count() FROM system.trace_log
WHERE event_time > now() - INTERVAL 10 MINUTE GROUP BY trace_type;

-- 4. flameGraph works on the symbols column
SELECT length(flameGraph(arrayReverse(symbols))) FROM system.trace_log
WHERE event_time > now() - INTERVAL 2 MINUTE AND trace_type = 'Memory'
SETTINGS allow_introspection_functions = 1;
```

```bash
# 5. the per-replica reminder, made visible: one exec per pod, since
#    clusterAllReplicas() fails authentication as `default`
for r in 0 1 2; do
  kubectl -n monitoring exec -it chi-clickhouse-otel-0-$r-0 -c clickhouse -- \
    clickhouse-client --user="$CH_USER" --ask-password -q \
    "SELECT hostName(), count() FROM system.trace_log WHERE event_date = today()"
done
```

**Recorded run: Kind, 2026-10-29, ClickHouse 26.10.3.7, replica
`chi-clickhouse-otel-0-0-0`.** The query side was run; `flamegraph.pl` was not.

| Check | Result |
|---|---|
| 1. Settings | Upstream defaults, none changed: `query_profiler_cpu/real_time_period_ns` 1 000 000 000, `memory_profiler_step` 4 194 304, `memory_profiler_sample_probability` 0, `allow_introspection_functions` 0. Server: `global_profiler_*` 10 s, `max_server_memory_usage` 1 931 787 878 |
| 2. Symbolization | `symbols` populated (25 frames on a `Memory` row, leaf `MemoryTracker::commitAllocation`) |
| 3. Mix, 10 min | `Real` 15 803, `Memory` 14 128, `MemoryPeak` 14 101, `CPU` 428. Memory rows are 64 % now, `Real` rows most of the rest |
| 4. `flameGraph()` | Fails with code 446 without the setting; 132 folded stacks with it |
| 5. Per replica | 839 645 / 994 173 / 771 319 rows today on replicas 0/1/2. `clusterAllReplicas` fails with `AUTHENTICATION_FAILED` |
| CPU procedure | A 375 ms query at 100 Hz left 9 `CPU` and 57 `Real` samples; 9 folded stacks |
| Memory procedure | 171 folded stacks for 2 minutes, all in valid `stack count` form |

The SVG step, the `addressToSymbol()` fallback and the `MemorySample` variant were
not part of this run. Render the folded text with `flamegraph.pl` on a workstation. The ClickHouse behaviour itself rests on the
upstream docs listed in
[Profiling ClickHouse](profiling.md#external-references).

## Related

- [Profiling ClickHouse](profiling.md) explains what the profiler records,
  what the knobs cost and the optional tooling that reads the same table.
- [Slow query or memory failure → flame graph](../../runbooks/clickhouse/slow-query-flame-graph.md)
  is the on-call workflow built on this guide: find the `query_id`, export,
  draw, and map the widest bar to a fix.
- [Query pipeline](internals/02-query-pipeline.md) owns `system.query_log` and
  how to find a `query_id`.
- [ClickHouse operations](operations.md) owns the secure client pattern and
  the day-2 triage order.
