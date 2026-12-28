---
type: explanation
summary: "Understand how application metrics travel over OTLP to VictoriaMetrics, what buckets, units and temporality decide, and how a metric leads to a trace."
verified: "2026-12-28 homelab@958176b6"
---

# Metrics pipeline

This page explains how the metrics of Go services and workers reach VictoriaMetrics over OTLP, and how to read them beside traces and logs. It is for anyone who adds or queries a metric. The [application metrics contract](metrics.md) lists instruments and labels.

## Why it exists

Microservices are request-driven, so they are measured with the **RED method**.
The design principle, shared by every large-scale platform (Uber M3, Grab,
Google SRE), is **one histogram = three signals**: a single
`http_server_request_duration_seconds` observation per request yields Rate,
Errors, and Duration, plus SLO compliance and Apdex, with no redundant counters.
East-west gRPC calls follow the identical model on the same OTLP export.

The instrument names and labels are OpenTelemetry semantic conventions
(`http.server.request.duration`, `http.request.method`, `http.route`,
`http.response.status_code`), translated to their PromQL form by vmagent's
`usePrometheusNaming` on ingest.

## How it works

### Instrumentation

Automatic HTTP/gRPC/runtime/DB instruments are installed through the shared
[application observability contract](./README.md). Service authors do
not reproduce RED/USE instruments or construct OTel providers/exporters.

### Histogram units and names

**The bucket insight.** Only **Histograms** have buckets. A Counter is a single
running number, so asking for its `le=…` buckets is meaningless. That is why a
counter-only metric shows *n/a* wherever a dashboard expects bucket boundaries.
Buckets are how a histogram turns many observations into a distribution: each
`_bucket{le=X}` counts observations ≤ X, and `histogram_quantile(0.95, …)`
interpolates the p95 from those cumulative counts.

**Why the unit decides the buckets.** The SDK's **default** histogram
boundaries are **millisecond-shaped** (`0, 5, 10, … 10000`), so a sub-second
observation lands entirely in the first bucket and every quantile collapses to
~0. `pkg/obsx` therefore installs one dispatcher **View**: the named HTTP/gRPC/DB
instruments get their reviewed sets, and **every other histogram declared with
unit `s`** falls back to the canonical 13-bucket set in [Histogram buckets](metrics.md#histogram-buckets) (`obsx` v0.42.0
onward). Declaring the unit is the whole job:

```go
meter.Float64Histogram("payment.provider.request.duration",
    metric.WithUnit("s")) // the obsx View supplies obsx.DurationBuckets
```

Some instruments declared before the View still pass
`metric.WithExplicitBucketBoundaries(obsx.DurationBuckets...)`. It is the same set,
so the hint is redundant, not wrong.

Money- and rating-scale histograms keep their own unit and pass explicit boundaries
(`order.value.minor` uses cent-scale buckets; `reviews.rating` uses `1,2,3,4,5`).

**Names on the wire.** OTel instrument names are dotted
(`payment.authorization.total`); vmagent's `usePrometheusNaming` renders them to
PromQL form on ingest: a Counter gains `_total` (if not already present), a
Histogram explodes into `_bucket`/`_sum`/`_count`, and a `WithUnit("s")`
histogram gets a `_seconds` infix. That is why the dashboards query
`payment_authorization_total` and `payment_provider_request_duration_seconds_bucket`.

### Bucket semantics

- A boundary array of N values defines **N+1 buckets**: each bucket is
  `(lower, upper]` (inclusive of its upper bound) plus an implicit overflow
  bucket `(max, +∞)` that catches everything above the last boundary.
- Every exported histogram point carries **Count**, **Sum**, and the
  per-bucket counts (optionally Min/Max). Percentiles are **computed by the
  backend** from bucket counts (`histogram_quantile()`), never by the SDK,
  which is why boundary placement decides quantile accuracy.
- The SDK keeps **one metric stream per unique attribute set**: every new
  label combination materializes a full set of bucket series. This is why ID
  labels are forbidden: one `user_id` label turns 38 histogram series (16
  duration + 11 per body-size histogram) into 38 series *per user*.

### Temporality

Every OTel metric stream has an **aggregation temporality**:

| Temporality | Each export contains | Fits |
|-------------|----------------------|------|
| **Cumulative** | The running total since process start | Prometheus-lineage backends (`rate()` computes the delta) |
| **Delta** | Only the change since the previous export | Backends that re-aggregate server-side |

The platform contract is **cumulative**: the Go SDK default, and what
VictoriaMetrics expects (RFC-0017 D-7). The collector's `delta_to_cumulative`
processor is purely defensive: a delta sample stored in VictoriaMetrics would
silently break `rate()`. Services never override temporality.

Deep dive (explicit vs exponential histograms, temporality mechanics):
[Histograms (platform)](../metrics/histograms.md).

### Resource attributes on ingest

vmagent's OTLP ingest runs with a **deliberately narrow** resource-attribute
allowlist (`promoteAllResourceAttributes: false`) so the SDK-default
`service.instance.id` / `process.pid` don't re-mint every series on each
restart:

```yaml
# kubernetes/infra/configs/observability/metrics/victoriametrics/vmagent.yaml
extraArgs:
  opentelemetry.usePrometheusNaming: "true"          # http.server.request.duration → http_server_request_duration_seconds_*
  opentelemetry.promoteAllResourceAttributes: "false"
  opentelemetry.promoteResourceAttributes: "service.name,service.version,k8s.namespace.name,k8s.pod.name,deployment.environment.name"
  opentelemetry.promoteScopeMetadata: "false"        # otel_scope_* labels have no consumer
inlineRelabelConfig:
  - { action: replace, source_labels: [service_name],                  regex: "(.+)",  target_label: app }
  - { action: replace, source_labels: [namespace, k8s_namespace_name], regex: ";(.+)", target_label: namespace }
```

Both rules fire only on OTLP-pushed series, because an empty source label never
matches, so scraped infra series keep their own `app`/`namespace`. The second rule
also needs `namespace` to be empty (`;(.+)`): the Temporal SDK stamps its own
`namespace` label, the Temporal namespace, and that value must survive. New services need **no** registration: they inherit the
pipeline the moment their SDK points at the collector.

```mermaid
flowchart TD
    SDK["OTel SDK (pkg/obsx)<br/>instrumented services and workers<br/>otelgin · otelgrpc · runtime.Start"] -->|"OTLP/HTTP :4318"| COL["otel-collector<br/>(memory_limiter → delta_to_cumulative → batch)"]
    COL -->|"otlphttp proto"| VMA["vmagent :8429 OTLP ingest<br/>usePrometheusNaming + resource-attr allowlist<br/>relabel service_name→app, k8s_namespace_name→namespace"]
    VMA -->|remote write| VMS[("VictoriaMetrics")]

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef log fill:#d3f9d8,color:#111,stroke:#2f9e44;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    class SDK service;
    class COL collector;
    class VMA,VMS metric;
```

**No app `/metrics` scrape exists anymore.** The scrape-era `ServiceMonitor`
(`app.kubernetes.io/component: api`) and the order-worker `PodMonitor` were
retired at the P3 cutover. vmagent scraping / ServiceMonitors remain **only
for infra exporters** (the CNPG postgres exporter, kube-state-metrics, cAdvisor,
collector self-telemetry). Those legitimately stay on pull. The RFC once
designed a `legacy-checkout` scrape fence; checkout-service had not been deployed at
that time, and ADR-016 dropped the fence at landing.

### Two RED sources, two jobs

The platform has two request-rate/error/duration sources. They measure the same
traffic from different places, so each has one job and they are never added
together:

| Source | Produced by | Read by | Why this one |
|---|---|---|---|
| **App metrics**: `http_server_request_duration_seconds_*`, `rpc_server_call_duration_seconds_*` | the SDK in each process (`httpmw.Tracing`, `grpcx`), exported over OTLP | Sloth SLOs for the Go services, the microservice alert and recording rules, the per-service boards | measured on 100% of requests, independent of trace sampling |
| **Span metrics**: `spanmetrics_calls_total`, `spanmetrics_duration_milliseconds_*` | the Collector's `span_metrics` connector, from sampled spans ([ADR-057](../../decisions/adr/ADR-057-span-metrics-in-collector/)) | the **RED Span Metrics** board (gate rows K5.5 and C19 only prove the leg exists) | covers identities outside the Go SDK (the edge, Keycloak) on one board, and keeps both methods (`http_method` for the edge, `http_request_method` for services) |

**Nothing alerts on span metrics.** They follow the sampling rate, and a second
alert source on the same traffic would double-page. Use the app metrics for "is
it broken" and span metrics for the edge-to-service view across every identity.

### Correlation: metrics ↔ traces ↔ logs

Exemplars are not available on this platform (see [Limits](#limits)).
Correlation is instead done through the shared `trace_id`:

1. A latency or error spike shows on a RED panel (`http_server_request_duration_seconds`).
2. Pivot to **VictoriaLogs** for the same `app`/`namespace`/time window; every
   log line carries a `trace_id` field (populated because tracing middleware
   runs before logging; see [application observability](./README.md)). This is what P4 fixed: `trace_id` is now a
   first-class, queryable log field.
3. Follow that `trace_id` into **VictoriaTraces** for the full distributed trace;
   it links back to logs via `tracesToLogsV2`. Past the 7-day ops window, the same
   `trace_id` joins `otel_logs` ↔ `otel_traces` in **ClickHouse** in one query.

So the loop is metric → logs (by label + time) → `trace_id` → trace, rather than
metric → exemplar → trace.

## On this platform

Applications export by OTLP push via `obsx.SetupObservability`, with no app `/metrics` scrape. The core histogram `http_server_request_duration_seconds` is the RED source for SLOs, alerts and the per-service boards; span metrics feed one extra board ([Two RED sources, two jobs](#two-red-sources-two-jobs)).

| Object | File |
|---|---|
| vmagent | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmagent.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmagent.yaml) |

**As-built (RFC-0031).** The RFC is `Implemented` 2026-09-25 and deployed fleet-wide
2026-09-24; [ADR-073](../../decisions/adr/ADR-073-application-metrics-contract/) records the
instruments, buckets and budget. Everything on this page is as-built.

**A histogram declared with UCUM unit `s` receives the fleet bucket set from the
shared View** (`obsx` v0.42.0 onward; every service pins `obsx` v0.49.0). The SDK
default is millisecond-shaped and collapses sub-second quantiles to zero, so the
unit, not a list of thirteen numbers at each call site, is what makes a new
instrument correct. The `forbidigo` rule once planned is withdrawn: a regex over
service source cannot see an instrument a library builds, and the View covers the
Temporal SDK and gRPC latencies it never would.

## Limits

| Item | Limit |
|---|---|
| Exemplars | **Exemplars are not available on this platform (RFC-0014 D-14).** The platform does **not** promise them. VictoriaMetrics does not support exemplars and stores none (upstream won't-fix), and they were already dead end-to-end under the previous pipeline. There is **no** "click the exemplar dot → jump to the trace" path, and the histogram is recorded without `ObserveWithExemplar`. |

## Related

- [Application metrics](metrics.md): instruments, labels, cardinality rules and the instrument selection rule
- [Application metrics (platform view)](../metrics/metrics-apps.md): alerts, dashboards, troubleshooting
- [Application observability](./README.md)
- Design records: [RFC-0014](../../decisions/rfc/RFC-0014/), [RFC-0017](../../decisions/rfc/RFC-0017/), [RFC-0013](../../decisions/rfc/RFC-0013/), [ADR-016](../../decisions/adr/ADR-016-otel-metrics-cutover/)
- [RFC-0031](../../decisions/rfc/RFC-0031/) (accepted 2026-09-17, deployed 2026-09-24, `Implemented` 2026-09-25)
- [ADR-073](../../decisions/adr/ADR-073-application-metrics-contract/): instruments, buckets, budget
