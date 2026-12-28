---
type: reference
summary: "The streams, severity fields, filters, pipes and ready-made LogsQL queries for the platform's logs in VictoriaLogs."
verified: "2026-12-28 homelab@958176b6"
---

# LogsQL guide

This page shows how to query VictoriaLogs correctly here: which **stream** to address (the two ingest paths create different stream fields, the #1 cause of "zero results"), which **severity field** each path carries (the #2 cause), the filter syntax, and the pipes that turn raw lines into answers. LogsQL runs in **Grafana → Explore → VictoriaLogs** or directly against `/select/logsql/query` on `:9428`. The streams model and the ingest contracts are in [VictoriaLogs](victorialogs.md).

## Conventions

| Item | Rule |
|---|---|
| **Datasource** | VictoriaLogs (`uid: victorialogs`), backend [`VLSingle :9428`](victorialogs.md) |
| **Golden rule** | Address logs by stream first (`_stream:{...}`), then filter fields |
| **Trap #1** | App services stream on `"service.name"`; Vector-shipped pods stream on `service`: not interchangeable |
| **Trap #2** | App records carry `severity_text` (OTLP model); only Vector-path records carry `level` |

**Note:** Both the cluster and local-stack run VictoriaLogs
`v1.56.0`, which accepts *bare filter pipes* (`| host:*foo*`). This guide
still writes the explicit `filter` keyword because it reads unambiguously
and survives older versions ([component inventory](../README.md#component-inventory)).

The queries were executed against the live cluster on 2026-08-25. The services
moved to `slogx` after that run, so the severity values here follow the code and
not that run.

## The mental model: streams, then fields

Every record has three special fields, `_time` (timestamp), `_msg` (the
message) and `_stream` (its stream identity), plus its regular fields. A query is
built in that order:

```logsql
_stream:{namespace="product"}   level:error   _time:15m
└─ which streams to read        └─ field filter └─ how far back
```

Filters on the same line are implicitly `AND`ed. The `_stream` filter is the
cheap one (it skips whole streams without reading them), so lead with it
whenever you know the workload. High-cardinality values such as `trace_id`
are deliberately **not** stream fields ([why](victorialogs.md#the-streams-model));
they are regular fields you filter directly: `trace_id:abc123`. The exception is
`query_id`, which is a stream field on the PostgreSQL plans stream only.

## Know your streams

The two ingest paths declare different stream fields, so **the same service
concept is addressed differently depending on who shipped the log**, and the
record's *shape* differs too:

| You want logs from… | Path | Query by | Severity field |
|---|---|---|---|
| A Go service (`product`, `cart`, `checkout`, …) or worker (`order-worker`, `checkout-worker`) | OTLP (otelslog → Collector) | `_stream:{"service.name"="checkout"}` | `severity_text` (`ERROR`, `WARN`, `INFO`, `DEBUG`) |
| The Envoy edge: **runtime lines** (access logs are ClickHouse-only, [ADR-061](../../decisions/adr/ADR-061-edge-log-routing/)) | Vector (dedicated source) | `_stream:{pod_name=~"envoy-envoy-gateway.*"}` | None: the lines are plain text, so filter `_msg` ([recipe](#edge-adr-061-access-logs-in-clickhouse-runtime-lines-here)) |
| A database, the frontend, a system pod | Vector | `_stream:{namespace="product"}` or `_stream:{service="frontend"}` (`service` = the pod's `app.kubernetes.io/name` label, else its `app` label, else the pod name) | `level` (lifted from the JSON message when present) |
| PostgreSQL `auto_explain` plans | Vector (PG pipeline) | `_stream:{cluster_name="product-db"}`. Fields: `cluster_name`, `namespace`, `database`, `query_id` | None: these are plans, not messages |

The names in `"service.name"` are the pods' `OTEL_SERVICE_NAME`: the bare
service name (`product`, not `product-service`). A dotted field name must be
quoted inside the stream filter.

**App records follow the OTel LogRecord model**
([Application logging § OTel log data model](../instrumentation/logs.md#otel-log-data-model)):
the log message becomes `_msg`, the level becomes `severity_text` /
`severity_number`, and every structured field becomes an attribute, alongside
resource attributes like `k8s.pod.name`, `service.instance.id`,
`code.function.name`. There is **no `level` field on this path**;
`level:error` silently matches nothing. The severity text is in capitals and
word filters are case-sensitive, so `severity_text:error` matches nothing too.

## Filters

### Time (`_time`)

```logsql
_time:5m                                # last 5 minutes
_time:1h                                # last hour
_time:[2026-08-24, 2026-08-25)          # absolute range (half-open)
_time:5m error                          # combined: implicit AND
```

### Words, phrases, prefixes (against `_msg`)

```logsql
error                                   # word filter (tokenized — the safe default)
"connection refused"                    # phrase filter
err*                                    # prefix filter
*ampl*                                  # substring — case-sensitive!
_msg:i(error)                           # case-insensitive word
_msg:~"connection.*refused"             # regex (RE2) — the heaviest filter, scope it
```

### Field filters

```logsql
level:error                             # word match in a field (Vector path)
severity_text:ERROR                     # the same thing on the app path, in capitals
level:in(error, warn)                   # value-set match
level:="error"                          # exact value
query_text:="select"*                   # exact prefix
trace_id:abc123def456                   # high-cardinality regular field — no _stream needed
trace_id:*                              # field is present and non-empty
duration_ms:>100                        # numeric range (also range(100, Inf), range[a, b])
severity_number:17                      # numbers are matched as values too
```

### Boolean logic

```logsql
_stream:{namespace="product"} (level:error OR level:warn)
_stream:{namespace="product"} -level:info        # NOT via leading minus
_stream:{namespace=~"platform|product"}          # regex inside the stream filter
```

## Pipes

Pipes post-process the filtered records: the LogsQL analogue of SQL's
`GROUP BY` / `ORDER BY` / `LIMIT`.

| Pipe | What it does | Example |
|---|---|---|
| `stats by (f) …` | aggregate per group | `\| stats by (namespace) count() as n` |
| `sort by (f desc)` | order | `\| sort by (n desc)` |
| `limit N` | cap results | `\| limit 10` |
| `top N (f)` | shortcut: most frequent values | `\| top 5 (service)` |
| `first N by (f)` | first/latest records | `\| first 10 by (_time desc)` |
| `uniq by (f) with hits` | distinct values + counts | `\| uniq by (severity_text) with hits` |
| `fields a, b` | project columns | `\| fields _time, namespace, _msg` |
| `unpack_json` | lift JSON in `_msg` to fields | `\| unpack_json \| filter logger:=pgaudit` |
| `extract "…<f>…"` | parse fields out of text | `\| extract "duration: <dur> ms"` |
| `math expr as f` | compute derived fields | `\| math duration / 1000 as duration_s` |
| `stream_context` | surrounding lines of a match | `\| stream_context before 10 after 100` |

Stats functions that matter here: `count()`, `count_uniq(f)`, `sum(f)`,
`avg(f)`, `min(f)` / `max(f)`, and `quantile(0.95, f)`. Several go in one pipe:

```logsql
_time:5m | stats
  quantile(0.5, duration) p50,
  quantile(0.95, duration) p95,
  max(duration) max_ms
```

## Recipes

Each recipe was executed against this cluster on 2026-08-25, with the severity
values of that time.

### Cross-cutting

**Everything for one request**, from a span's `trace_id`, across services:

```logsql
trace_id:abc123def456
```

**How many app records carry trace correlation right now:**

```logsql
_stream:{"service.name"!=""} trace_id:* _time:6h | stats count() as with_trace
```

**Noisiest streams** (ingest volume: run this before blaming retention):

```logsql
_time:1h | top 5 (_stream)
```

**Context around a crash**: the lines before/after a match, per stream
(stacktraces, panics, OOM).

```logsql
_time:1h "Retention policy enforcement failed" | stream_context before 5 after 20
```

**Latest N errors, newest first:**

```logsql
_time:1h level:error | first 10 by (_time desc)
```

### App services (OTLP path: `severity_text`, not `level`)

**One service's errors:**

```logsql
_stream:{"service.name"="checkout"} severity_text:ERROR _time:15m
```

**Error leaderboard across the fleet** (on 2026-08-25
`order-worker` led it):

```logsql
_stream:{"service.name"!=""} severity_text:ERROR _time:6h
  | stats by ("service.name") count() as errors | sort by (errors desc)
```

**What severities a service actually emits** (most app records are
`INFO`):

```logsql
_stream:{"service.name"!=""} _time:6h | uniq by (severity_text) with hits
```

**Volume per service** (who talks the most on the OTLP path):

```logsql
_time:6h | stats by ("service.name") count() as n | sort by (n desc) | limit 10
```

### Edge (ADR-061: access logs in ClickHouse, runtime lines here)

Since [ADR-061](../../decisions/adr/ADR-061-edge-log-routing/) the edge's
**access logs are not in VictoriaLogs**. They are ClickHouse-only, where the
questions they answer live (SQL aggregations + `JOIN otel_traces ON TraceId`;
[hub § edge](README.md#edge-logs-adr-061-access--clickhouse-runtime--victorialogs);
[schema-and-queries](../../databases/clickhouse/schema-and-queries.md)).
One representative SQL (Grafana → ClickHouse datasource / otel-logs-explorer):

```sql
SELECT LogAttributes['status'] AS status, count() AS hits
FROM otel.otel_logs
WHERE ServiceName = 'platform.envoy-gateway' AND Timestamp > now() - INTERVAL 1 HOUR
GROUP BY status ORDER BY hits DESC
```

What VictoriaLogs **does** hold for the edge (both on the Vector path):

**Proxy runtime lines**: Envoy process warnings/errors (startup, config
rejects, upstream trouble), collected since ADR-061; `service` is `envoy` on
every proxy pod, so address one pod by `pod_name`:

```logsql
_stream:{pod_name=~"envoy-envoy-gateway.*"} _time:1h

# warnings and worse only
_stream:{pod_name=~"envoy-envoy-gateway.*"} _msg:~"\[(warning|error|critical)\]" _time:6h
```

**Controller (control-plane) lines**: the EG operator pod.

```logsql
_stream:{namespace="envoy-gateway", container_name="envoy-gateway"} _time:1h
```

### Infra / Vector path (`level` works here)

**Errors and warnings by namespace:**

```logsql
_time:1h level:in(error, warn)
  | stats by (namespace) count() as n | sort by (n desc)
```

**One pod's stderr-ish lines:**

```logsql
_stream:{pod_name="platform-db-1"} level:error _time:1h
```

### PostgreSQL plans (from the [Vector PG pipeline](vector.md#postgresql-pipeline))

The investigation that strings these recipes together (metrics find the
queryid, this stream shows the plan it ran at the time) is the
[plan-regression runbook](../../runbooks/postgresql/plan-regression-investigation.md).

**Slow plans with the columns that matter:**

```logsql
_stream:{cluster_name="product-db"} duration_ms:>100 _time:1h
  | fields _time, database, query_id, duration_ms, query_text
```

**Every execution of one query** (`query_id` is a stream field: this is the
whole point of the stream design):

```logsql
_stream:{query_id="-5191732810777595558"}
```

**Plan-volume health check** (count, distinct queries, slowest, average):

```logsql
_stream:{cluster_name!=""} _time:24h
  | stats count() as plans, count_uniq(query_id) as uniq_queries,
          max(duration_ms) as slowest_ms, avg(duration_ms) as avg_ms
```

**The failure sink must be empty**: records here mean a
[format contract](vector.md#the-two-format-contracts) broke.

```logsql
_stream:{"kubernetes.container_name"="postgres"} _time:1h
```

### pgaudit (rides the infra stream as raw CNPG JSON)

pgaudit rows are **not** unpacked into fields by Vector: the whole CNPG JSON
envelope is the `_msg`, with `"logger":"pgaudit"` a key *inside* it. So
`logger:pgaudit` (a field filter) matches nothing; filter the text, then
`unpack_json` when you need the structure:

```logsql
# fast scan: word filter on the raw text
_stream:{namespace="platform"} "pgaudit" _time:1h

# structured: unpack, then filter and project the audit fields
_stream:{namespace="platform"} "pgaudit" _time:30m
  | unpack_json | filter logger:=pgaudit
  | fields _time, record.audit.command, record.audit.statement
```

(From the 2026-08-25 run: the unpacked records carry `record.audit.command` = `DELETE` /
`INSERT` / DDL and the full statement text.)

### Direct API (no Grafana)

```bash
kubectl port-forward -n monitoring svc/vlsingle-victoria-logs 9428:9428
curl -G 'http://localhost:9428/select/logsql/query' \
  --data-urlencode 'query=_stream:{"service.name"="checkout"} severity_text:ERROR _time:15m' \
  --data-urlencode 'limit=20'
```

## Gotchas

1. **Wrong stream field = silent zero results.** `_stream:{service="checkout"}`
   matches nothing: app services live under `"service.name"` (they are
   excluded from Vector, which is what populates `service`). The reverse holds
   for Vector-shipped pods.
2. **Wrong severity field = silent zero results.** App records (OTLP) carry
   `severity_text`, in capitals; only Vector-path records carry `level`. Filtering
   `level:error` on an app stream returns nothing, and vice versa.
3. **Only stream fields belong inside `_stream:{...}`.** A regular field there
   (e.g. `_stream:{level="error"}`) matches nothing. Filter it outside:
   `_stream:{...} level:error`.
4. **Edge access logs are not in this store at all** ([ADR-061](../../decisions/adr/ADR-061-edge-log-routing/)):
   `_stream:{"service.name"="platform.envoy-gateway"}` returns nothing new;
   query ClickHouse for request records. VictoriaLogs holds only the edge's
   *runtime* and controller lines.
5. **pgaudit's `logger` is inside the JSON text, not a field.** Use a word
   filter (`"pgaudit"`) or `unpack_json`: see the recipe above.
6. **Substring filters are case-sensitive** (`*Error*` ≠ `*error*`); word
   filters tokenize and are the safer default, and `i(...)` gives you
   case-insensitive matching when you need it.
7. **Empty panel ≠ broken pipeline.** Retention is 7d and quiet windows are
   real: widen the time range before debugging
   ([checklist](victorialogs.md#troubleshooting-logs-ingested-but-blank-in-grafana)).
8. **Trace links work both ways.** Expand a record that has a `trace_id` and use
   its **View trace** link; **Logs for this trace** goes the other way
   ([details](victorialogs.md#grafana-datasource--trace-correlation)).

## Limits

| Item | Limit |
|---|---|
| **Retention** | 7 days. For older data, SQL on ClickHouse [`otel_logs`](../../databases/clickhouse/README.md) (90d); how to prune granules: [schema-and-queries](../../databases/clickhouse/schema-and-queries.md) |

## Related

### On this site

- [VictoriaLogs store](victorialogs.md): streams model, ingest contracts.
- [Vector pipeline](vector.md): what populates the infra streams.
- [Application logging](../instrumentation/logs.md): the OTel LogRecord model behind the app-path fields.
- [Logging hub](README.md) · [PromQL guide](../metrics/promql-guide.md): the metrics-side counterpart.

### External references

- [LogsQL reference](https://docs.victoriametrics.com/victorialogs/logsql/) ·
  [LogsQL examples](https://docs.victoriametrics.com/victorialogs/logsql-examples/) ·
  [SQL → LogsQL mapping](https://docs.victoriametrics.com/victorialogs/sql-to-logsql/)
