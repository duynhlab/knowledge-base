---
type: explanation
summary: "Explains how Grafana reads the ClickHouse OTel tables: the datasource, the panel grammar and the provisioned dashboards."
verified: ""
---

# ClickHouse in Grafana

Grafana turns the `otel` tables into an explorable logs/traces UI and a SQL
dashboard surface. This page explains the datasource, the panel grammar and the
provisioned dashboards, for anyone who reads or builds a ClickHouse panel. It
leaves out the engine dashboard and the alerts: see
[Metrics & alerting](README.md#metrics--alerting).

## How it works

Two ideas carry everything below:

1. **The plugin maps columns, it does not ingest**: Grafana only ever runs
   `SELECT`s; the OTel mapping tells it which columns mean *time*, *severity*,
   *body*, *trace id*, *duration*.
2. **The table's `ORDER BY` decides what is cheap**: service-first filters fly;
   bare trace-id lookups ride the `bloom_filter` index + the
   `otel_traces_trace_id_ts` MV (see [Deployed schema](README.md#deployed-schema-real-ddl)).

### The datasource, as deployed

Plugin `grafana-clickhouse-datasource` **4.26.0** (pinned in the cluster
`GF_INSTALL_PLUGINS` and the local-stack compose). Both environments provision
the same shape (cluster: `datasource-clickhouse.yaml`,
password from the ESO-managed `clickhouse-credentials` Secret; local-stack:
`clickhouse.yaml`; both files are listed in [On this platform](#on-this-platform)):

```yaml
jsonData:
  host: clickhouse-clickhouse.monitoring.svc.cluster.local   # local: clickhouse
  port: 9000
  protocol: native
  defaultDatabase: otel
  username: default
  logs:    { defaultDatabase: otel, defaultTable: otel_logs,   otelEnabled: true }
  traces:  { defaultDatabase: otel, defaultTable: otel_traces, otelEnabled: true }
```

`otelEnabled: true` unlocks the Logs/Traces query builders, the Explore views,
and trace↔log navigation. Without it the datasource is a plain SQL connection.

### OTel schema versions

The DDL is owned by the `clickhouse-schema` Job. Its `otel_logs` shape is the one
the exporter introduced in **0.151.0**, when the `TimestampTime` helper column
left the table:

| Schema | Exporter | `otel_logs` shape |
|--------|----------|-------------------|
| 1.2.9 | contrib < 0.151.0 | has `TimestampTime` |
| **1.3.0** | contrib ≥ 0.151.0 | no `TimestampTime`: what both environments write (contrib `0.167.0`) |

Plugin ≥ 4.20.0 **auto-detects the logs schema from the table's columns** when
the version selector is on auto (latest); our provisioning deliberately does not
pin a version. After any collector bump, `DESCRIBE otel.otel_logs` tells you
which shape a table has: `CREATE TABLE IF NOT EXISTS` is create-if-absent, so an old table
keeps its old shape until dropped.

### Explore & trace↔log linking

- **Logs** query type generates the column mapping (`Timestamp AS timestamp,
  Body AS body, SeverityText AS level … ORDER BY Timestamp DESC LIMIT 1000`);
  our tables use the default OTel column names, so no custom mapping is needed.
  Builder filters become `WHERE` clauses: `ServiceName` is the cheap one
  (first `ORDER BY` key).
- **Traces** query type maps `TraceId`/`ServiceName`/`SpanName`/`Timestamp`/
  `Duration`; the waterfall detail view resolves a trace id to its time range
  via `otel_traces_trace_id_ts`, sidestepping the service-first sort key.
  `Duration` is nanoseconds: raw SQL panels divide by `1e6` for ms.
- **Linking**, both directions, rides the shared `TraceId` column: log line →
  "View trace"; span → logs filtered `WHERE TraceId = '<id>'`. One store, one
  key: no derived-fields bridge, which is exactly what the VictoriaLogs↔VictoriaTraces
  pair lacks (see [logging](../../observability/logging/README.md)).

## Dashboard grammar (raw SQL panels)

Time series: return a datetime aliased `time` plus numerics. Multi-line: field
order matters (time, then the string group, then the value):

```sql
SELECT $__timeInterval(Timestamp) AS time, ServiceName, count() AS spans
FROM otel.otel_traces
WHERE $__timeFilter(Timestamp)
GROUP BY time, ServiceName ORDER BY time
```

| Macro | Expands to |
|-------|------------|
| `$__timeFilter(col)` | `col >= <from> AND col <= <to>` (dashboard time picker) |
| `$__timeInterval(col)` | `toStartOfInterval(col, INTERVAL <auto> second)` (adaptive bucketing) |
| `$__fromTime` / `$__toTime` | picker edges as `DateTime` scalars, for subqueries/denominators |
| `$__conditionalAll(expr, $var)` | `expr` when the variable has a selection, `1=1` on *All* or an empty textbox |

Recipes live in the shipped dashboards. Copy from there instead of reinventing:
error-rate % (`countIf(StatusCode = 'Error') / count()`), latency quantiles
(`quantile(0.95)(Duration)/1e6`), the trace↔log correlation JOIN.

## The standard dashboard suite

Three dashboards (Overview → Logs → Traces), one navigation story. Each answers
exactly one question. Our Overview runs in both environments. Our two explorers
run only in local-stack; on the cluster the
[plugin's own boards](#plugin-bundled-dashboards-fetched-by-url-on-the-cluster)
replace them:

| Tier | Dashboard (uid) | Question it answers |
|------|-----------------|---------------------|
| 1 | **OTel — Overview** (`clickhouse-otel-overview`) | *Which service is in trouble?* (the triage landing page) |
| 2 | **OTel — Logs Explorer** (`clickhouse-logs-explorer`) | *What errors are happening?* |
| 3 | **OTel — Trace Explorer** (`clickhouse-traces-explorer`) | *Where did the request go and which span broke?* |

Overview's "who is in trouble" tables link a service into the Logs Explorer or
the [service deep dive](#the-service-deep-dive-dashboard); every `TraceId` cell
in the suite links into the Trace Explorer, which loads an **in-dashboard trace
waterfall** (`format: 3`, Jaeger-style aliases, window via the MV) with a
**"Logs for this trace"** panel underneath: logs↔traces on one screen.

Design decisions, all verified against live data:

- **Trace-level semantics**: per-trace panels group by `TraceId`; a trace is
  *failed* if ANY span has `StatusCode = 'Error'`; the root span is
  `ParentSpanId = ''` (exactly one per trace). The *Trace status* filter applies
  to that classification (never to member spans), and the volume-row stats
  ignore it by design (they ARE the status summary).
- **Native panels**: logs panels are `format: 2` (SQL aliases
  `timestamp`/`body`/`level`); the waterfall is `format: 3`; multi-line
  timeseries are `format: 0`. Only `format` is load-bearing.
- **Variables**: `$severity` is lowercase (`error,warn,info,notice,debug`: what
  the services actually emit); `$environment` reads
  `deployment.environment.name` (`local` locally, `production` in-cluster) and
  binds to member spans (the edge's own spans carry `deployment.environment.name: local`
  locally via a `customTags` literal, but the cluster CR tags pod identity
  instead and has no `deployment.environment.name`); textbox vars run through
  `$__conditionalAll`.
- **Duration heatmap**: raw `(time, duration_ms)` rows, panel-side bucketing,
  log₂ y-scale, `$sample_mod` constant (1 = no sampling; raise ~500 at volume).
  The boards do not read the span `Events.*` columns: error text comes from `StatusMessage`.

## The service deep-dive dashboard

*ClickHouse — Service Deep Dive* (`clickhouse-service-deepdive`, local-stack only) applies the
same machinery to **one service at a time**; the platform-wide view, in both environments, stays in
*ClickHouse — OTel logs+traces SQL* (`clickhouse-otel-sql`). Seven rows:

| Row | Panels |
|-----|--------|
| Overview | req/s, error %, p95 (server spans), error-log count, distinct operations |
| Traffic & latency | rate by operation, p50/p95/p99, error % trend, log volume by severity |
| HTTP endpoints | route × method table (calls, 5xx, p95) + status classes; attributes `http.request.method` / `http.route` / `http.response.status_code` |
| gRPC methods | `rpc.method` split into Service/Method (calls, errors, p95) |
| Dependencies | who calls the service (client spans matching `<service>.v1.%`) · what it calls (gRPC callees + `postgresql`/`redis` client spans) |
| Slow & failing | slowest + error spans, TraceId → Explore data links |
| Logs | severity-filtered logs, top error messages, error-traces↔logs JOIN |

Two verified facts every new panel must respect: enum spellings are the short
ones (`StatusCode` `Ok`/`Error`/`Unset`, `SpanKind` `Server`/`Client`/`Internal`;
Go-SDK success spans are `Unset`, so error-rate is `countIf(Error)/count()`),
and proto packages are named after the owning service, so "who calls product" is
just client spans where `rpc.method LIKE 'product.v1.%'`.

## Plugin-bundled dashboards (fetched by URL on the cluster)

The datasource ships reference dashboards (datasource config page →
**Dashboards** tab). On the **cluster**, six of them are delivered by the
grafana-operator straight from the plugin repository: each `GrafanaDashboard`
in `grafana-dashboard-clickhouse-upstream.yaml`
sets `spec.url` to `src/dashboards/<board>.json` at the **same tag as the
plugin pin** (`v4.26.0`), with `contentCacheDuration: 24h`. The OTel boards map
their `DS_GRAFANA_CLICKHOUSE_DATASOURCE` input to the `ClickHouse` datasource.
Renovate bumps the plugin pin and the URL tag in one PR. The boards keep the
plugin's own uids, so a UI import of the same board is overwritten on the next
sync. Do not import them from the UI there.

| Dashboard (uid) | Group | What it is |
|---|---|---|
| ClickHouse - Query Analysis (`w5Q2Otank`) | **Server admin** | Query performance over `system.query_log` |
| ClickHouse - Data Analysis (`-B3tt7a7z`) | Server admin | Table/parts/disk usage, compression |
| ClickHouse - Cluster Analysis (`_hAsuzBnz`) | Server admin | Replication/distributed health across the three replicas |
| OpenTelemetry Logs Explorer (`otel-logs-explorer`) | **OTel** | Logs by service/level with free-text search; replaces our own explorer on the cluster |
| OpenTelemetry Traces Explorer (`otel-traces-explorer`) | OTel | Trace search, duration and error panels |
| OpenTelemetry Service Dashboard (`otel-service-dashboard`) | OTel | Per-service RED, operations, errors and correlated logs |

**local-stack** does not provision them: it runs our own six boards (the three of
the suite, the deep dive, the SQL board and the engine board), and the plugin
ones are a UI import there. What the cluster delivery does not cover is
in [Limits](#limits).

## Query performance rules

1. **Filter `ServiceName` first**: first `ORDER BY` key; granule pruning does
   the work (proven in the [Playground](playground.md)).
2. **Always `$__timeFilter`**: day partitions make the picker a partition prune.
3. **`ORDER BY Timestamp DESC LIMIT n`** on log queries, never unbounded.
4. **Bare `TraceId` lookups** are for Explore/the trace panel, not per-refresh
   dashboard panels.
5. **Don't `SELECT *`**: name the `Map` keys you need
   (`ResourceAttributes['k8s.pod.name']`).

Integration checks: plugin version via `GET /api/plugins/grafana-clickhouse-datasource`
(→ `4.26.0`); datasource health via *Save & test* or `SELECT 1` in Explore; data
not appearing → [Data not appearing](README.md#data-not-appearing).

## On this platform

| Object | File |
|---|---|
| Cluster datasource | [`kubernetes/infra/configs/observability/grafana/datasource-clickhouse.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-clickhouse.yaml) |
| local-stack datasource | [`local-stack/observability/grafana/provisioning/datasources/clickhouse.yaml`](repo:homelab/local-stack/observability/grafana/provisioning/datasources/clickhouse.yaml) |
| Plugin-bundled `GrafanaDashboard` objects | [`kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-clickhouse-upstream.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-clickhouse-upstream.yaml) |

## Limits

These limits apply to the cluster.

| Item | Limit |
|---|---|
| Unpatched, by choice (2026-10-01) | The URL serves upstream as-is, so the `toStartOfFiveMinutes(Timestamp)` sort-key bound that our own boards add to the `otel_logs` queries is missing: the Logs Explorer and the Service Dashboard's logs panel read every granule of the time range (423/423 instead of 6/423 measured on 26.7). Accepted for now; the fix belongs upstream, or the two boards go back to a patched in-repo copy if they get slow. |
| Links from our Overview | They point at our own explorers and deep dive, which only local-stack provisions, so they find no board on the cluster. Open the plugin's boards instead. |
| Runtime dependency | The operator fetches from `raw.githubusercontent.com` at most once a day per board. If GitHub is unreachable the last fetched content stays. |
| Not delivered | `system-dashboards.json` (no uid, broken as shipped; our `clickhouse-server-engine` covers it) and `otel-logs-explorer-json.json` (for the exporter's JSON schema, which this platform does not use). |

## Related

### On this site

- [ClickHouse](README.md): the store, its schema and its engine metrics.
- [Playground](playground.md): the granule pruning that the performance rules rely on.
- [Logging](../../observability/logging/README.md): the VictoriaLogs side of the comparison.

### External references

- [Grafana ClickHouse datasource](https://grafana.com/docs/plugins/grafana-clickhouse-datasource/latest/)
- [ClickHouse docs: Using Grafana](https://clickhouse.com/docs/observability/grafana)
