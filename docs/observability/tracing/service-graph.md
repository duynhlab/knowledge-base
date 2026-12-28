---
type: explanation
summary: "Two telemetry sources reveal which services call each other and how those calls perform."
verified: "2026-12-28 homelab@958176b6"
---

# Service graph

Who calls whom on this platform, and how each of those calls is doing. The answer comes from two
sources, because no single one carries both halves. The backend itself is in [VictoriaTraces](victoriatraces.md), and how spans reach both stores is in [Tracing architecture](architecture.md).

## Why it exists

### Why there are two sources

Tempo produced a service map from per-edge **metrics**: a `service_graph`
processor paired client and server spans and emitted `callCount`, failure and
latency as Prometheus series. Retiring Tempo ([ADR-059](../../decisions/adr/ADR-059-retire-tempo/README.md))
retired that producer, and the replacement splits in two:

| Question | Answer comes from | What it cannot tell you |
|----------|-------------------|-------------------------|
| What is the shape of the system right now? | VictoriaTraces dependency API | Nothing about failure or latency: the API returns `callCount` only |
| How is one specific edge doing? | ClickHouse self-join | Nothing in PromQL: it is a query, not a series, so it cannot back an alert |

That split is the deliberate trade recorded in the ADR: no new component on the
collector's hot path, at the cost of per-edge alerting. If per-edge alerting ever
becomes a real requirement rather than a hypothetical, the ADR names the
`service_graph` connector as the thing to adopt.

## How it works

### Architecture

```mermaid
flowchart LR
  subgraph apps["Instrumented workloads"]
    SVC["Go services<br/>+ workers"]
    EG["Envoy Gateway<br/>edge spans"]
  end
  COL["OTel Collector"]
  VT[("VictoriaTraces")]
  CH[("ClickHouse<br/>otel.otel_traces")]
  GRAF["Grafana<br/>Service Graph board"]

  SVC -->|OTLP| COL
  EG -->|"OTLP gRPC"| COL
  COL --> VT
  COL --> CH
  VT -->|"/select/jaeger/api/dependencies<br/>Node Graph panel"| GRAF
  CH -->|"per-edge self-join<br/>Table panel"| GRAF

  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
  classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  class SVC service
  class EG edge
  class COL collector
  class VT,CH data
  class GRAF platform
```

### The topology half: VictoriaTraces dependency API

Grafana's Jaeger datasource type has a native **Dependency graph** query
(`queryType: dependencyGraph`); the Service Graph board's Node Graph panel uses
it against the `victoriatraces` datasource. Nothing else is configured: the
datasource already carries `nodeGraph.enabled: true`.

Three properties matter in practice:

- **It is derived, not stored.** VictoriaTraces recomputes edges from spans in a
  background task on a **1-minute** interval.
- **It is therefore not retroactive.** A freshly rebuilt cluster shows an empty
  graph until traffic flows: during the 2026-08-24 rebuild it returned **0
  edges for eleven minutes** because no traffic had flowed. An empty map is not
  evidence of a broken map.
- **It includes database edges.** `checkout -> checkout:postgresql` and the like
  appear as nodes, derived from client spans that carry `db.system.name`. The Redis
  client library still writes the older `db.system`, so its spans add no edge. This
  is why the API reported more edges (34) than the service→service SQL below (24)
  on 2026-08-25.

### The per-edge half: the ClickHouse self-join

An edge is a parent span and its child: the caller's `Client` span and the
callee's `Server` span, joined on `TraceId` plus `ParentSpanId → SpanId`.

```sql
SELECT
    caller.ServiceName                                                   AS client,
    callee.ServiceName                                                   AS server,
    count()                                                              AS callCount,
    countIf(caller.StatusCode = 'Error' OR callee.StatusCode = 'Error')  AS failed,
    round(quantile(0.95)(caller.Duration) / 1e6, 2)                      AS p95_ms
FROM otel.otel_traces AS caller
INNER JOIN otel.otel_traces AS callee
    ON  callee.TraceId      = caller.TraceId
    AND callee.ParentSpanId = caller.SpanId
WHERE caller.Timestamp >= now() - INTERVAL 24 HOUR
  AND callee.Timestamp >= now() - INTERVAL 24 HOUR
  AND caller.SpanKind = 'Client'
  AND callee.SpanKind = 'Server'
GROUP BY client, server
ORDER BY callCount DESC
```

In the dashboard panel the two `now() - INTERVAL 24 HOUR` bounds are
`$__fromTime` / `$__toTime`, so the table follows the time picker.

To see whether this self-join prunes granules (`EXPLAIN indexes = 1`), use
[schema-and-queries](../../databases/clickhouse/schema-and-queries.md).

Result on the Kind cluster, 2026-08-25, immediately after the K0–K6 gate:

```text
┌─client─────────────────┬─server──────────┬─callCount─┬─failed─┬─p95_ms─┐
│ platform.envoy-gateway │ product         │       513 │      0 │   1.74 │
│ platform.envoy-gateway │ keycloak        │       134 │      0 │ 134.64 │
│ order-worker           │ order-worker    │        36 │      0 │   0.25 │
│ platform.envoy-gateway │ cart            │        15 │      0 │ 323.15 │
│ checkout               │ checkout-worker │        12 │      0 │ 117.83 │
│ platform.envoy-gateway │ checkout        │        10 │      0 │  844.6 │
│ payment                │ mockpay         │         5 │      0 │ 165.46 │
└────────────────────────┴─────────────────┴───────────┴────────┴────────┘
```

(24 rows; the seven largest shown.)

#### Four things to know before trusting a number here

- **`failed` read 0 across every edge on 2026-08-25, and that was a measurement,
  not a bug.** It counts spans whose status is `Error`. Up to that day **zero**
  `Server`-kind spans had carried `StatusCode = 'Error'`; the only Error spans were
  `Client`-kind: the edge's egress to Grafana returning 401 during its own login
  flow, and one Valkey `evalsha` NOSCRIPT. The rule behind the column: an HTTP
  server span gets `Error` for a 5xx and stays `Unset` for a 4xx, and a gRPC server
  span gets `Error` for server-side codes such as `Internal`, `Unavailable` or
  `DeadlineExceeded`. So the column shows server failures and never client errors.
  For 4xx rates, read the SDK's own RED metrics, which carry the status code.
- **`p95_ms` is what the *caller waited for*.** It is taken from the caller's
  span, not the callee's. That distinction is visible on
  `checkout -> checkout-worker`: measured caller-side it is **118 ms** (the
  Temporal `StartWorkflow` call), and callee-side it would be **3434 ms** (the
  workflow's own execution). Neither is wrong; they answer different questions,
  and this table answers the caller's.
- **The self-edge is real.** `order-worker -> order-worker` is the worker
  invoking its own Temporal activities.
- **An uninstrumented callee has no edge.** The join needs a `Server` span, so a
  call to Grafana or Temporal UI is invisible here even though the gateway
  recorded the `Client` span.

## Operations

**Open it:** Grafana → *Microservices* → **Service Graph**.

**The map is empty.**

1. Confirm traffic exists at all. The Node Graph is derived from spans, so no
   spans means no map.
2. Wait one minute. The background task interval is 1 minute and it is not
   retroactive.
3. Query the API directly to separate a data problem from a panel problem:

   ```bash
   kubectl port-forward -n monitoring svc/grafana-service 3000:3000
   curl -s -u admin:<pw> \
     "http://localhost:3000/api/datasources/proxy/uid/victoriatraces/api/dependencies?endTs=$(date +%s000)&lookback=86400000" \
     | jq '.data | length'
   ```

   A number greater than zero here with an empty panel is a panel problem.

**The table is empty or slow.** Narrow the time range first. To run the query
outside Grafana:

```bash
kubectl port-forward -n monitoring svc/clickhouse-clickhouse 8123:8123
# credentials: secret/clickhouse-credentials in the monitoring namespace
curl -s "http://<user>:<pw>@localhost:8123/" --data-binary @query.sql
```

The cluster's ClickHouse user is **not** the local-stack one: compose uses
`default:otel`, the cluster reads `secret/clickhouse-credentials`.

## On this platform

The service graph is deployed. The dashboard is **Service Graph** (`uid: service-graph`), in the folder *Microservices*.
Its topology source is the VictoriaTraces dependency API, `/select/jaeger/api/dependencies`. Its per-edge RED source is the ClickHouse self-join over `otel.otel_traces`.
Measured: 34 dependency-API edges, 24 ClickHouse service→service edges (2026-08-25, Kind).

| Object | File |
|---|---|
| Dashboard manifest | [`kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-service-graph.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-service-graph.yaml) |
| Dashboard JSON | [`kubernetes/infra/configs/observability/grafana/dashboards/service-graph.json`](repo:homelab/kubernetes/infra/configs/observability/grafana/dashboards/service-graph.json) |

## Limits

| Item | Limit |
|---|---|
| Cost of the self-join | The join scans `otel.otel_traces` twice with no materialized columns or skip indexes for it. That is acceptable for an interactive deep dive over hours; it is *not* something to point a 30-second dashboard refresh at over 90 days. Keep the time picker tight. |

## Related

- [ADR-059: Retire Tempo](../../decisions/adr/ADR-059-retire-tempo/README.md): the decision, its trade, and when to re-open it
- [VictoriaTraces](victoriatraces.md): the backend and its Jaeger-API surface
- [Tracing architecture](architecture.md): how spans reach both stores
- [ClickHouse](../../databases/clickhouse/README.md): the OTel schema and retention ([schema-and-queries](../../databases/clickhouse/schema-and-queries.md))
- [Grafana](../grafana/README.md): datasources, dashboards and how they are provisioned
