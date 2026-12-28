---
type: explanation
summary: "The tracing design explains how request spans reach two storage paths."
verified: ""
---

# Distributed tracing architecture

This document explains the distributed tracing architecture used on the platform, including the two-sink trace fan-out (VictoriaTraces + ClickHouse), the OpenTelemetry
Collector fan-out pattern, and the SDK-based instrumentation approach. The store itself is in [VictoriaTraces](./victoriatraces.md), and the choice of backend is in the [backend comparison](./backends-comparison.md).

## How it works

### High-level flow

```mermaid
flowchart TB
    Client{{"Browser / API client"}}
    Edge["Envoy Gateway edge<br/>root span + W3C traceparent"]

    subgraph workloads["Instrumented workloads"]
        Services["Go services<br/>otelgin + otelgrpc"]
        Workers["order-worker<br/>checkout-worker"]
    end
    Temporal["Temporal Server<br/>workflow + task queues"]


    subgraph collectorNode["OpenTelemetry Collector fan-out"]
        Receiver[/"OTLP receiver<br/>HTTP :4318 · gRPC :4317"/]
        Processors[/"memory_limiter<br/>transform/privacy<br/>batch"/]
        SpanMetrics[/"span_metrics connector<br/>spans in → metrics out"/]
        Receiver --> Processors
        Processors --> SpanMetrics
    end

    subgraph backends["Trace backends"]
        VT[("VictoriaTraces<br/>VTSingle · 7d · fast path")]
        CH[("ClickHouse<br/>otel_traces · 90d OLAP")]
    end
    VMA[/"vmagent :8429"/]
    VM[("VictoriaMetrics<br/>spanmetrics_* series")]

    Grafana{{"Grafana"}}

    Client -->|"HTTP"| Edge
    Edge -->|"HTTP + traceparent"| Services
    Services -->|"gRPC + traceparent"| Services
    Services -->|"start workflow"| Temporal
    Temporal -->|"task queue"| Workers
    Edge -->|"OTLP/gRPC :4317 edge spans"| Receiver
    Services & Workers -->|"OTLP application spans"| Receiver
    Processors -->|"OTLP/HTTP :10428"| VT
    Processors -->|"native TCP :9000"| CH
    SpanMetrics -->|"remote_write"| VMA --> VM
    VT --> Grafana
    CH --> Grafana
    VM --> Grafana

    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    class Client,Edge edge;
    class Services service;
    class Workers worker;
    class Receiver,Processors,SpanMetrics,VMA collector;
    class VT trace;
    class CH data;
    class VM metric;
    class Temporal,Grafana platform;
```

The trace **begins at the edge**: Envoy Gateway's native tracing opens the root
request span and propagates the W3C `traceparent` so each service span is a
child of the edge span (previously traces started at the service: a blind first
hop). See [Edge → service linkage](#edge--service-linkage) for the propagation
behavior that makes this reliable.

### Component details

**0. Envoy Gateway (edge)**

- **Technology**: `EnvoyProxy.spec.telemetry.tracing`: native Envoy tracing, no plugin
- **Enabled by**: the `platform` GatewayClass's `parametersRef`. The cluster `EnvoyProxy` CR sets `samplingRate: 50`, **planned**: every environment that runs this CR overrides it, so the baseline has never been the live value. The local-stack overlay patches `samplingRate: 100` (verified in local-stack)
- **Export**: OTLP **gRPC** to the collector on `:4317`. The tracing provider speaks gRPC only, unlike the app SDKs which export over OTLP HTTP `:4318`; `service.name` is derived as `<gateway>.<namespace>` (`platform.envoy-gateway` in the cluster, `platform.envoy-gateway-system` in local-stack)
- **Role**: opens the **root request span** for every proxied call and propagates the W3C `traceparent` downstream, so the trace starts at the edge instead of the first service. Envoy's sampler is `ParentBased`, so an inbound sampled `traceparent` is always honored regardless of `samplingRate`
- **Logs**: since [ADR-060](../../decisions/adr/ADR-060-envoy-access-log-transport/) the edge has **two** access-log sinks: `File` to stdout (so `kubectl logs` works) and `OpenTelemetry` to the collector on `:4317`, which stores them in ClickHouse only ([ADR-061](../../decisions/adr/ADR-061-edge-log-routing/)). The `platform.duynhlab.dev/otlp-logs=true` label on the Envoy pods keeps Vector's general pod source off them; a dedicated Vector source ships the proxy's *runtime* logs to VictoriaLogs (see [../logging/README.md](../logging/README.md))
- **Config**: the cluster `EnvoyProxy` CR; the local-stack overlay is its local mirror (files in [On this platform](#on-this-platform))

**1. Microservices (SDK Approach)**

- **Technology**: Go OpenTelemetry SDK
- **Export Protocol**: OTLP HTTP
- **Endpoint**: `otel-collector-opentelemetry-collector.monitoring.svc.cluster.local:4318`
- **Sampling**: `ParentBased(TraceIDRatioBased)`, ratio 10% in the cluster manifests, Kind included; local-stack sets `OTEL_SAMPLE_RATE=1.0`. The ratio applies only to a trace that starts in the service
- **Implementation**: `pkg/obsx.SetupObservability()`: one call in each service's `main()` wires the `TracerProvider` + W3C propagator; `otelgin`/`otelgrpc` create the spans (no per-repo `middleware/tracing.go`)

**2. OpenTelemetry Collector**

- **Deployment**: Kubernetes Deployment, 1 replica
- **Function**: Fan-out layer: a `traces` pipeline distributing to **two** sinks (plus the `span_metrics` connector), and logs pipelines that send application logs to **two** stores (VictoriaLogs *and* ClickHouse `otel_logs`). The edge's access log arrives on the same receiver, but a filter keeps it out of VictoriaLogs ([ADR-061](../../decisions/adr/ADR-061-edge-log-routing/))
- **Configuration**: the collector manifest (file in [On this platform](#on-this-platform))
- **Ports**: 4317 (gRPC), 4318 (HTTP), 4319 (Vector-only HTTP), 8888 (metrics)

**3. VictoriaTraces (fast path)**: `VTSingle` CR, VictoriaMetrics Operator

- **Purpose**: the interactive trace store: open a trace, follow a request
- **Storage**: local PVC, **7-day** retention; **no object-storage dependency**
- **Query**: Grafana, through the **Jaeger datasource type** pointed at
  `/select/jaeger`. The Jaeger *deployment* is gone, its *query API* is what
  VictoriaTraces speaks. Also queryable with LogsQL, and a Tempo-compatible API
  exists at `/select/tempo` (upstream **experimental**); a second datasource uses it
  for the [trace-to-profile link](../profiling/README.md#trace-correlation-platform)
- **Service graph**: `-servicegraph.enableTask=true` turns on the background task
  behind `/select/jaeger/api/dependencies`. It runs on a 1-minute interval with a
  1-minute lookbehind and is **not retroactive**: enabling it does not build a
  graph for spans already stored ([ADR-059](../../decisions/adr/ADR-059-retire-tempo/))
- **Config**: the `VTSingle` CR (file in [On this platform](#on-this-platform))

**4. ClickHouse (analytics tier)**: `otel_traces` table

- **Purpose**: SQL over spans, and the long-retention copy
- **Storage**: **90 days**, the longest of any store on the platform
- **Query**: Grafana ClickHouse datasource; the only place a `trace_id` JOIN
  across `otel_logs` ↔ `otel_traces` is possible in a single query
- **Config**: the collector's `clickhouse` exporter (see below);
  [ADR-023](../../decisions/adr/ADR-023-clickhouse-observability-olap/),
  [clickhouse](../../databases/clickhouse/README.md)

### Edge → service linkage

For the edge's root span and the downstream service span to land in the **same
trace**, the edge must propagate a W3C `traceparent` onto the upstream request
that the service then extracts. Envoy Gateway's tracing does this **natively**.
There is no propagation config to set or plugin to enable: every proxied
request carries `traceparent` upstream, whether or not the inbound request had
one.

```mermaid
flowchart LR
    E["Envoy Gateway edge span<br/>propagates traceparent → upstream"] -->|"service extracts (W3C propagator)"| L["service span = child<br/>(one trace)"]
    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    class E edge;
    class L service;
```

**Verified:** the local-stack gate (Envoy Gateway standalone, `samplingRate: 100`)
checks that proxied requests link edge→service. Service-to-service hops (the order
saga over gRPC) already link, confirming the service-side W3C propagator works:
no service change was needed.

**Note:** Cluster sampling: the edge samples head-based at `samplingRate: 50`
as the trace root. That value is **planned**, in the sense that every environment which runs
this CR overrides it, so the baseline has never been the live value: Kind
patches it to `100` for deterministic gate evidence, and `clusters/production/`
is still a stub. It was 10 until 2026-08-31, a figure RFC-0024 had copied from
Kong rather than chosen. Each service wraps its ratio in
**`ParentBased`** (`ParentBased(TraceIDRatioBased(rate))`, set inside
`obsx.SetupObservability`), and so does the edge's own sampler. Both honour
whichever `traceparent.sampled` flag reaches them: a sampled remote parent →
keep, an unsampled one → drop. A service's own ratio therefore only applies
when it is itself the root of a trace. This makes the *sampling decision* complete (every hop downstream follows the
edge regardless of any per-service rate drift) on top of the edge's native
`traceparent` propagation. A missing export or an uninstrumented hop can still
leave a hole in a stored trace.

### Trace lifecycle

0. **Request hits the edge**: Envoy Gateway's tracing opens the **root span** and propagates `traceparent` upstream
1. **Request arrives** at the microservice carrying that `traceparent`
2. **SDK creates span** via Gin middleware (child of the edge span)
3. **Span attributes** added (service name, HTTP method, path)
4. **Span ends** and queued for export
5. **Batch export** every 5 seconds (or when batch full)
6. **OTLP HTTP** sent to OTel Collector
7. **Collector processes** (memory limit, privacy deny list, batch)
8. **Fan-out** to VictoriaTraces (OTLP HTTP) and ClickHouse (`otel_traces`), two sinks, while the `span_metrics` connector derives RED metrics from the same spans
9. **Backends store** traces
10. **Query** in Grafana: VictoriaTraces via the Jaeger datasource type, ClickHouse via SQL

### Sampling strategy

**Current:** `ParentBased(TraceIDRatioBased(OTEL_SAMPLE_RATE))`: the root decides
by ratio, downstream honours the parent.

- **Edge traffic**: the edge is the root, so its `samplingRate` decides. The ratio of a
  service has no effect on these traces.
- **Traces that start in a service** (background work): `OTEL_SAMPLE_RATE=0.1` in the
  cluster manifests, Kind included (10%, also the `obsx` default when unset), and `1.0`
  in `local-stack`. There is no automatic ENV-based adjustment; the ratio is exactly
  `OTEL_SAMPLE_RATE`.

**Rationale:**

- Reduces storage and processing overhead
- Still captures representative sample
- `ParentBased` gives every service the same decision for one trace

**Future Improvements:**

- Adaptive sampling based on error rate
- Head-based sampling in collector (probabilistic, on top of the edge decision)
- Tail-based sampling for errors

## Why two backends?

The OTel Collector fans out to **two** trace sinks. They are not redundant: each
answers a question the other answers badly.

### Use cases

1. **VictoriaTraces: the fast path**
   - Day-to-day work: find a trace, open it, walk the spans
   - Local PVC, 7-day retention, **no object storage**. It is managed by the *same*
     VictoriaMetrics Operator as metrics (`VMSingle`) and logs (`VLSingle`), so
     one operator owns all three signals
   - Serves the Jaeger query API, which is how Grafana reaches it
   - Details: [victoriatraces.md](victoriatraces.md),
     [backend comparison](backends-comparison.md)

2. **ClickHouse: the analytics tier**
   - `otel_traces`, **90 days** vs 7 on the fast path
   - Aggregate questions a trace UI cannot answer: *which endpoint regressed
     this week*, *how many traces touched this customer*
   - The only place a `trace_id` JOIN across `otel_logs` ↔ `otel_traces` is
     possible in one query ([ADR-023](../../decisions/adr/ADR-023-clickhouse-observability-olap/),
     [clickhouse](../../databases/clickhouse/README.md))

## SDK vs sidecar: why SDK?

### Current approach: OpenTelemetry SDK

**Implementation:** services never build the exporter, `TracerProvider`, or
propagator by hand. The shared **`pkg/obsx.SetupObservability()`** wires all of
that once (one call in `main()`); span instrumentation comes from the
`otelgin` (HTTP) and `otelgrpc` (east-west) contrib middlewares. See the
[OpenTelemetry policy page](../opentelemetry/README.md).

```go
// main() — one wiring point per service (pkg/obsx)
obs, err := obsx.SetupObservability(ctx, obsx.ConfigFromEnv())
if err != nil { /* fail startup */ }
defer obs.Shutdown(shutdownCtx)
```

Inside `SetupObservability`, `obsx` builds the OTLP trace exporter
(`otlptracehttp`), batches it into an `sdktrace.TracerProvider`, sets the W3C
`traceparent` propagator, and installs the sampler
`ParentBased(TraceIDRatioBased(rate))`, so downstream hops honour the root
(edge) decision and a service's own ratio only applies when it is itself the
root of a trace.

**Advantages:**

- **Full Control**: Custom instrumentation, sampling, attributes
- **Resource Efficient**: No sidecar container overhead
- **Language Optimized**: Go-specific optimizations
- **Simple Deployment**: No additional containers per pod
- **Learning Value**: Better understanding of OpenTelemetry internals

**Disadvantages:**

- **Code Changes**: Requires instrumentation in code
- **Language Specific**: Need SDK for each language
- **Application Overhead**: Export processing in app process

## Configuration

### Microservices configuration

All microservices use consistent configuration through the domain ResourceSets (shortened):

```yaml
# kubernetes/apps/domains/*-rs.yaml (env section, per service)
env:
  - name: OTEL_COLLECTOR_ENDPOINT
    value: << index inputs "otel_endpoint" | default "otel-collector-opentelemetry-collector.monitoring.svc.cluster.local:4318" >>
  - name: OTEL_SAMPLE_RATE
    value: "0.1"  # 10%, only for traces that start in this service
  - name: OTEL_SERVICE_NAME
    value: << inputs.name >>  # authoritative service.name
  - name: TRACING_ENABLED
    value: << index inputs "tracing_enabled" | default "true" | quote >>
```

**Key Points:**

- All services point to OTel Collector (not directly to backends)
- Single endpoint simplifies configuration
- Easy to change backends without app changes

### OpenTelemetry Collector configuration

The deployed pipelines of the collector:

| Pipeline | Processors | Exporters |
|----------|------------|-----------|
| `traces` | `memory_limiter` → `transform/privacy` → `batch` | VictoriaTraces (OTLP HTTP `:10428`) · ClickHouse `otel_traces` · **`span_metrics` connector** |
| `logs` | `memory_limiter` → `filter/drop_edge_logs` → `transform/privacy` → `k8sattributes` → `resource/cluster` → `batch` | VictoriaLogs (OTLP HTTP `:9428`) |
| `logs/clickhouse` | `memory_limiter` → `transform/privacy` → `k8sattributes` → `resource/cluster` → `batch` | **ClickHouse** `otel_logs`, edge access log included |
| `logs/vector` | `memory_limiter` → `transform/privacy` → `resource/cluster` → `batch` | **ClickHouse** `otel_logs`: receives Vector's pod logs on `:4319` |
| `metrics` | `memory_limiter` → `delta_to_cumulative` → `batch` | vmagent OTLP ingest `:8429` |
| `metrics/spanmetrics` | `memory_limiter` → `batch` | vmagent `:8429` through `prometheus_remote_write`: receives from the `span_metrics` connector ([ADR-057](../../decisions/adr/ADR-057-span-metrics-in-collector/)) |

Full walkthrough (component model, processor ordering, exporter durability,
the ClickHouse startup coupling, and the troubleshooting runbook):
[OpenTelemetry Collector](../opentelemetry/collector.md).

**Benefits:**

- Single configuration point
- Easy to add/remove backends
- Consistent processing (batching, memory limiting)

## Deployment methods: Helm vs Operator

The tracing stack answers this question **twice**, differently, and on purpose.

| Component | How it is deployed | Why |
|-----------|--------------------|-----|
| OTel Collector | **Helm chart** (`HelmRelease`) | The config *is* the deliverable: one YAML block of receivers/processors/exporters. A CRD would add a layer without removing one |
| VictoriaTraces | **CR** (`VTSingle`, VictoriaMetrics Operator) | The operator is already on the cluster for `VMSingle` + `VLSingle`; adding traces means one more CR, not one more controller |

Both are reconciled by Flux through the `tracing-local` Kustomization
(path `./controllers/tracing`, `dependsOn: [secrets-local, clickhouse-schema-local]`).
The collector runs `create_schema: false` since RFC-0028, so it waits on the
`clickhouse-schema` Job rather than on the store; `storage-local` was dropped in
August with Tempo's RustFS buckets.

## On this platform

| Object | File |
|---|---|
| Edge tracing: the cluster `EnvoyProxy` CR (`samplingRate: 50`) | [`kubernetes/infra/configs/envoy-gateway/envoyproxy.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/envoyproxy.yaml) |
| Edge tracing: the local-stack overlay and local mirror (`samplingRate: 100`) | [`local-stack/gateway/eg/envoyproxy.yaml`](repo:homelab/local-stack/gateway/eg/envoyproxy.yaml) |
| OpenTelemetry Collector manifests | [`kubernetes/infra/controllers/tracing/otel-collector/otel-collector.yaml`](repo:homelab/kubernetes/infra/controllers/tracing/otel-collector/otel-collector.yaml) |
| VictoriaTraces manifest (`VTSingle`) | [`kubernetes/infra/configs/observability/tracing/victoriatraces/vtsingle.yaml`](repo:homelab/kubernetes/infra/configs/observability/tracing/victoriatraces/vtsingle.yaml) |

## Limits

### Current limitations

| Item | Limit |
|---|---|
| **Single-node store (VictoriaTraces only)** | VictoriaTraces is one `VTSingle` on a PVC and is not replicated, so a lost volume is lost traces there. Acceptable by design because it holds 7-day diagnostic data, not a system of record. **ClickHouse is no longer in this bucket**: it runs 1 shard × 3 replicas on a ClickHouse Keeper quorum, so losing a volume is a failover ([ADR-065](../../decisions/adr/ADR-065-clickhouse-replicated-topology/)); that mattered most because the edge access log lives only there ([ADR-061](../../decisions/adr/ADR-061-edge-log-routing/)). |
| **Collector HA** | Single replica (no redundancy); in-memory exporter queues drop on restart |
| **Security** | No TLS between components |
| **Service graph is not retroactive** | It is built by a background task from spans arriving *after* it was enabled ([ADR-059](../../decisions/adr/ADR-059-retire-tempo/)) |

### Recommended improvements

**1. Durability for the fast path:** VictoriaTraces has no object-storage tier:
VictoriaLogs-style S3 support is on the upstream roadmap only. Today the
durability answer is ClickHouse's 90-day copy of the same spans, not a second
trace store. Revisit if/when upstream ships object storage.

**2. High Availability:** raise `replicaCount` behind the existing Service.
Head sampling means no trace-ID-aware routing is required, but the stateful
components (`delta_to_cumulative`, `span_metrics`) need a review first. See
[Collector § Deployment patterns](../opentelemetry/collector.md#deployment-patterns-and-which-one-this-platform-runs).

**3. Monitoring (in place):** collector self-metrics on `:8888` are scraped and
alerted ([`OtelMetricsPipelineExportFailures`](../../runbooks/services/OtelMetricsPipelineExportFailures.md),
[`OtelCollectorDown`](../../runbooks/observability/OtelCollectorDown.md)), and the
collector has its own dashboard (`otel-collector-health`).

**4. Security:**

- Enable TLS between collector and backends
- Network policies for pod communication
- Authentication for query endpoints

## Alternatives

### How it got here

Tempo (both installs) and Jaeger were retired by
[RFC-0027](../../decisions/rfc/RFC-0027/README.md): [ADR-058](../../decisions/adr/ADR-058-retire-jaeger/)
and [ADR-059](../../decisions/adr/ADR-059-retire-tempo/). The two decision records hold
the history; the backends' own pages were removed.

The fan-out was **five** sinks until 2026-08: Tempo raw, Tempo chart
([ADR-040](../../decisions/adr/ADR-040-tempo-community-helm-chart/), a phase-1
parallel run that never reached phase 2), Jaeger, VictoriaTraces and ClickHouse.
Three of them earned their keep only as *learning* installs, and two of the three
cost more than they returned: Tempo needed two RustFS buckets for spans VictoriaTraces
already held, Jaeger's in-memory store lost every trace on restart.
[RFC-0027](../../decisions/rfc/RFC-0027/README.md) retired all three, keeping the
one capability Tempo actually owned (the service graph) by turning on
VictoriaTraces' own service-graph task. See
[ADR-058](../../decisions/adr/ADR-058-retire-jaeger/) and
[ADR-059](../../decisions/adr/ADR-059-retire-tempo/).

### Alternative: sidecar collector

**How it works:**

- OTel Collector runs as sidecar container in same pod
- Applications send traces to localhost collector
- Collector handles export to backends

**When to use:**

- Polyglot environments (Java, Python, Node.js, Go)
- Zero-code instrumentation needed
- Large-scale production (100+ services)
- Centralized collector management

**Why we don't use it:**

- All application services are Go (homogeneous stack)
- Need custom instrumentation
- Resource efficiency is important
- Learning/POC environment

### Why not the OpenTelemetry Operator

It would buy **auto-instrumentation** (zero-code injection via annotations) and
multi-collector management across namespaces. Neither is a problem we have: every
service already calls `pkg/obsx.SetupObservability()`, so instrumentation is
explicit and version-pinned in `go.mod` rather than injected at admission time,
and there is exactly one collector. The operator also requires cert-manager for
its webhooks, which is a dependency edge for no gain here.

Worth revisiting if the platform ever needs to instrument a service **it does not
own the source of**: that is the case auto-instrumentation exists for.

## Related

### On this site

- [APM Overview](./README.md)
- [VictoriaTraces](./victoriatraces.md) · [backend comparison](./backends-comparison.md)

### External references

- [OpenTelemetry Documentation](https://opentelemetry.io/docs/)
- [Jaeger Documentation](https://www.jaegertracing.io/docs/): for the **query API**, which VictoriaTraces serves
- [VictoriaTraces Documentation](https://docs.victoriametrics.com/victoriatraces/)
- [CNCF Observability Best Practices](https://www.cncf.io/blog/)
- [OpenTelemetry Operator](https://opentelemetry.io/docs/platforms/kubernetes/operator/)
