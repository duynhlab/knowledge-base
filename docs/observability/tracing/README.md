---
type: explanation
summary: "Trace data follows requests across service boundaries to help locate failures and delays."
verified: ""
---

# Distributed tracing

Distributed tracing tracks requests as they flow through multiple microservices to understand performance bottlenecks, debug errors, and visualize service dependencies. This guide keeps the **platform view**: backends, Grafana queries, and on-call troubleshooting. For service authors, sampling env vars, span helpers, propagation rules, and production do/don't guidance are canonical in [**Application tracing**](../instrumentation/tracing.md).

## Why it exists

Key capabilities:

- Track request journeys across every Go service and worker
- Identify slow services and bottlenecks
- Debug cross-service errors with full context
- Correlate traces with logs (via trace_id)
- Head sampling decided at the edge (50% cluster baseline, 100% local), configurable

### Real-world use cases

#### Debugging cross-service issues

**Problem**: User reports "checkout is slow" but the request crosses several services and workers.

**Without tracing**: Check logs from every service and worker manually, then guess which hop is slow.

**With Tracing**:

- See the entire request flow: `Edge → Checkout → Order → Shipping`
- Identify bottleneck: **Shipping service took 2000ms** (everything else < 100ms)
- Jump to Shipping logs using `trace_id` to see exact error

#### Performance optimization

**Scenario**: Dashboard shows `/order/v1/private/orders` P95 latency = 800ms (SLO target: 500ms).

**With Tracing**:

- Find slowest spans: Database query (600ms), External API call (150ms)
- Add database index → latency drops to 300ms
- Verify improvement with trace comparison

#### Error budget investigation

**Alert**: `order` service SLO burn rate critical (1.5% error rate, budget: 1%).

**With Tracing**:

- Filter traces with `http.response.status_code=500`
- See error pattern: `Order → Shipping → TIMEOUT`
- Root cause: Shipping service timeout (30s → need circuit breaker)

#### Service dependency mapping

**Question**: "If I update `shipping` service, which services will be affected?"

**With Tracing (Service Graph)**:

- Visualize dependencies: `Order → Shipping`, `order-worker → Notification`, `Product → Review` (gRPC east-west)
- Plan deployment order: update `Shipping` before `Order`
- Monitor impact with trace sampling

The deployed surface is the **Service Graph** board: topology from the
VictoriaTraces dependency API, per-edge failure and latency from a ClickHouse
self-join. See [service-graph.md](service-graph.md).

## How it works

### Architecture

```mermaid
flowchart LR
    A[User Request] -->|1. HTTP Request| K[Envoy Gateway edge<br/>root span + traceparent]
    K -->|2. W3C traceparent header| C[Order Service]
    C -->|3. traceparent via gRPC metadata| D[Shipping Service]

    K -->|Spans OTLP/gRPC :4317| O[OTel Collector]
    C -->|Spans OTLP| O
    D -->|Spans OTLP| O

    O --> V["VictoriaTraces · 7d"]
    O --> CH[("ClickHouse otel_traces · 90d")]

    V -->|"Jaeger query API"| F[Grafana]
    CH -->|"SQL"| F

    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    class A,K edge;
    class C,D service;
    class O collector;
    class V trace;
    class CH data;
    class F platform;
```

### Trace flow

1. **Request arrives** at the **edge** (Envoy Gateway), which creates the **root span** with `trace_id` and propagates the W3C `traceparent`: native tracing (`EnvoyProxy.spec.telemetry.tracing`), no plugin required
2. **W3C Trace Context** header (`traceparent`) propagated to the services and downstream
3. Each service creates **child spans** for its operations (the edge propagates a W3C `traceparent` natively on every proxied request: see [edge→service linkage](architecture.md#edge--service-linkage))
4. **Head sampling at the edge**: the root decides by ratio (`samplingRate: 50` in the cluster CR, **planned**: overridden everywhere it runs; `100` in local-stack and on Kind). Each service wraps its ratio in `ParentBased` (`ParentBased(TraceIDRatioBased(rate))`), so downstream hops honour the root's `sampled` flag. A service's own ratio only applies when it is itself the root (see the [sampling note](architecture.md#edge--service-linkage))
5. Spans exported via OTLP HTTP (batch export every 5s) to the **OTel Collector**, which fans out to **two** sinks: **VictoriaTraces** (7d) and **ClickHouse** `otel_traces` (90d)
6. **Grafana** queries VictoriaTraces through the **Jaeger datasource type**, and ClickHouse with SQL

### Two sinks, two windows

Read the collector's `service.pipelines` for the
authoritative list: it is the only place the real answer lives.

| Sink | Store | Retention | Role |
|---|---|---|---|
| **VictoriaTraces** `v0.13.0` | PVC 10Gi | 7d | The fast path: open one trace mid-investigation. Queried via the Jaeger API (`/select/jaeger`), and partly via TraceQL at `/select/tempo`. The latter is upstream-**experimental**, see [victoriatraces.md](victoriatraces.md) |
| **ClickHouse** | `otel_traces` | **90d** | Long-retention SQL and a `trace_id` JOIN against `otel_logs` ([ADR-023](../../decisions/adr/ADR-023-clickhouse-observability-olap/), [clickhouse](../../databases/clickhouse/README.md)) |

It used to be five. Tempo ran twice and Jaeger kept traces in a memory ring, and three of
the five answered the same question over the same window, so [RFC-0027](../../decisions/rfc/RFC-0027/README.md)
retired both. The service map that Tempo's generator used to feed now comes from
VictoriaTraces' own dependency endpoint; what the duplication taught is in
[ADR-059](../../decisions/adr/ADR-059-retire-tempo/). See [architecture.md](architecture.md) and the
[backend comparison](backends-comparison.md).

### Automatic features

| Feature | What It Does | Benefit |
|---------|--------------|---------|
| **Head sampling at the edge** | Cluster baseline traces 50% of requests; Kind traces 100% | One number governs every trace that starts at the edge |
| **Request Filtering** | Skip health, readiness, `/metrics` and gRPC health/reflection calls | Probes create no spans |
| **Service Identity** | `OTEL_SERVICE_NAME` env injected by the app ResourceSets | Stable `service.name`, no per-service config |
| **Graceful Shutdown** | Flush pending spans on SIGTERM | A service rollout keeps the spans still queued in the SDK, if the Collector is reachable. A Collector restart still drops its in-memory queues |
| **Error Recording** | Automatically mark error spans | Easy error filtering in Grafana |

### Accessing traces

**Grafana Explore:**

```bash
kubectl port-forward -n monitoring svc/grafana-service 3000:3000
# Open http://localhost:3000 → Explore → VictoriaTraces datasource (type: jaeger)
```

**Search options** (the Jaeger query form):

- By service: pick it in **Service Name**, for example `product`
- By trace ID: paste the `trace_id` from a log line into the **TraceID** query
- By attribute: `http.response.status_code=500` in **Tags**
- By duration: **Min Duration** `500ms`

TraceQL works only through the **VictoriaTraces (Tempo API)** datasource, for example `{resource.service.name="product" && duration > 500ms}`. That API is experimental and partial: an unsupported query can return an empty result instead of an error.

## Configuration, usage, and best practices

See [**Application tracing**](../instrumentation/tracing.md) for:

- ResourceSet / env configuration (`OTEL_SAMPLE_RATE`, `TRACING_ENABLED`, …)
- Usage patterns (when to trace, helper functions)
- Best practices (sampling, error recording, log correlation)

## Troubleshooting

### Problem: No traces appearing in Grafana

**Possible Causes:**

1. **Sampling too low** → For a request that enters through the edge, the edge rate decides. Read the live value (Kind patches it to 100):

   ```bash
   kubectl get envoyproxy -n envoy-gateway -o yaml | grep samplingRate
   ```

   `OTEL_SAMPLE_RATE` on a service matters only for traces that start in that service, such as background work. Change either value in git: Flux reverts a manual `kubectl set env`.

2. **Trace store not running**:

   ```bash
   kubectl get pods -n monitoring -l app.kubernetes.io/name=vtsingle
   kubectl logs -n monitoring -l app.kubernetes.io/name=vtsingle
   ```

3. **Service not sending traces**. Check the collector received them at all, since it is
   the single fan-out point:

   ```bash
   kubectl logs -n monitoring -l app.kubernetes.io/name=opentelemetry-collector | grep -i error
   kubectl logs -n checkout -l app.kubernetes.io/name=checkout | grep -i 'traces export'
   ```

### Problem: Trace volume too low

**Expected:** for traffic through the edge, `trace_count ≈ request_count * samplingRate / 100`. An inbound `traceparent` that is already sampled is always kept.

**Check:**

1. **Verify the sampling rates**, the edge first, then the ratio for traces that start in a service:

   ```bash
   kubectl get envoyproxy -n envoy-gateway -o yaml | grep samplingRate
   kubectl get deployment checkout -n checkout -o yaml | grep -A 1 OTEL_SAMPLE_RATE
   ```

2. **Check request filtering** (health checks automatically skipped)

3. **Monitor span ingestion**. Read it at the collector rather than at a store, so the
   query survives a backend change:

   ```promql
   rate(otelcol_receiver_accepted_spans[5m])
   rate(otelcol_exporter_sent_spans[5m])
   ```

### Problem: High memory usage

**Solutions:**

1. **Reduce sampling**: lower `samplingRate` in the `EnvoyProxy` CR. `OTEL_SAMPLE_RATE` only reduces traces that start in the service
2. **Verify no tracing in loops**: look for `obsx.StartSpan` calls inside a `for` body in the service repository
3. **Check the batch settings**: the Go SDK exports every 5s by default and queues at most 2048 spans

### Problem: Missing traces during pod restarts

**Solution:** Graceful shutdown is already configured (automatic span flushing). If spans are still missing:

1. **Check shutdown logs**:

   ```bash
   kubectl logs -n product <pod> --previous | grep -i shutdown
   ```

2. **Check the flush budget**: the telemetry flush has its own 5s limit in each service (`otelShutdownTimeout` in `cmd/main.go`). `SHUTDOWN_TIMEOUT` (default 10s) covers the HTTP server only.

### Debugging commands

```bash
# View traces in Grafana
kubectl port-forward -n monitoring svc/grafana-service 3000:3000

# Check the trace store directly (Jaeger-compatible API)
kubectl port-forward -n monitoring svc/vtsingle-victoria-traces 10428:10428
curl -s http://localhost:10428/select/jaeger/api/services

# View service logs with trace IDs
kubectl logs -n checkout -l app.kubernetes.io/name=checkout | jq -R 'fromjson? | .trace_id'

# Check sampling config
kubectl describe deployment checkout -n checkout | grep OTEL_SAMPLE_RATE
```

## Reference

### Key concepts

| Term | Definition |
|------|------------|
| **Trace** | Complete journey of a request across services |
| **Span** | Single operation within a trace (e.g., HTTP request, DB query) |
| **Trace ID** | Unique identifier for entire trace (128-bit) |
| **Span ID** | Unique identifier for single span (64-bit) |
| **W3C Trace Context** | Standard header format: `traceparent: 00-<trace-id>-<span-id>-<flags>` |
| **Sampling** | Percentage of requests to trace, decided at the edge for edge traffic (50% = 1 in 2 requests in the cluster baseline; 100% on Kind) |

### Semantic conventions (OpenTelemetry)

**HTTP Attributes:**

```go
attribute.String("http.request.method", "POST")
attribute.String("http.route", "/order/v1/private/orders")
attribute.Int("http.response.status_code", 200)
```

**Database Attributes:**

```go
attribute.String("db.system.name", "postgresql")
attribute.String("db.operation.name", "SELECT")
attribute.String("db.collection.name", "users")
```

Two producers still write older names: the edge sends `http.method`, and the Redis client library sends `db.system`.

### Performance characteristics

| Metric | Value | Notes |
|--------|-------|-------|
| Sampling overhead | < 1% CPU | An undated figure for 10% sampling; not re-measured since the baseline moved to 50% |
| Memory overhead | < 50MB | Per service. An estimate with no recorded measurement |
| Export latency | < 100ms P99 | To VictoriaTraces. An estimate with no recorded measurement |
| Trace volume reduction | 50% | vs 100% sampling, at the 50% edge baseline |

## On this platform

Technologies:

- **OpenTelemetry**: Industry-standard tracing instrumentation
- **VictoriaTraces**: the fast trace path (`v0.13.0`, VM-operator-managed, VictoriaLogs engine). PVC-backed, **7-day** retention, queried through the Jaeger API and, experimentally, TraceQL; see [victoriatraces.md](victoriatraces.md)
- **ClickHouse**: `otel_traces`, **90-day** SQL tier with a `trace_id` JOIN against `otel_logs` ([ADR-023](../../decisions/adr/ADR-023-clickhouse-observability-olap/)); see [clickhouse](../../databases/clickhouse/README.md), [schema-and-queries](../../databases/clickhouse/schema-and-queries.md), [materialized-views](../../databases/clickhouse/materialized-views.md)
- **W3C Trace Context**: Standard for trace propagation between services
- **Retired**: Tempo and Jaeger were removed under [RFC-0027](../../decisions/rfc/RFC-0027/README.md) ([ADR-058](../../decisions/adr/ADR-058-retire-jaeger/), [ADR-059](../../decisions/adr/ADR-059-retire-tempo/)). Their manifests stay in the tree as `*.yaml.bak`, and the two decision records hold what running them taught
- **Span metrics**: RED series are derived by the collector's `span_metrics` **connector**, not by a trace backend ([ADR-057](../../decisions/adr/ADR-057-span-metrics-in-collector/)), so they no longer depend on which store survives

The files that define these objects are listed in [Distributed tracing architecture](architecture.md#on-this-platform) and [VictoriaTraces](victoriatraces.md#on-this-platform).

## Related

### On this site

- [Distributed tracing architecture](architecture.md): the two-sink fan-out, the collector and the SDK-based instrumentation.
- [VictoriaTraces](victoriatraces.md): the fast trace path.
- [Tracing backends compared](backends-comparison.md): the comparison behind the storage choice.
- [Service graph](service-graph.md): the Service Graph board and its two sources.
- [Application tracing](../instrumentation/tracing.md): sampling env vars, span helpers and propagation rules for service authors.

### External references

- [OpenTelemetry Go SDK](https://opentelemetry.io/docs/instrumentation/go/)
- [W3C Trace Context Spec](https://www.w3.org/TR/trace-context/)
- [OpenTelemetry Semantic Conventions](https://opentelemetry.io/docs/specs/semconv/)
