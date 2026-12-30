---
type: reference
summary: "Look up the tracing contract for Go services and workers: sampling, request filtering, propagation, baggage, span naming and span helpers."
verified: "2026-12-30 homelab@95b11f43"
---

# Application tracing

This page is the distributed tracing contract for every Go service and worker in the platform service catalog: sampling, span helpers, propagation, and best practices. The collector and the trace stores are in [Tracing (platform)](../tracing/README.md). The rules that all signals share are in [Application observability](./README.md).

## Contract summary

| Item | Contract |
|------|----------|
| **SDK** | `obsx.SetupObservability()`, one call in `main()` |
| **Propagation** | W3C Trace Context (`traceparent`), native at the edge and in every service |
| **Sampling** | `ParentBased(TraceIDRatioBased)`: root decides, downstream honours |
| **Platform backends** | The collector fans every span to **two** sinks: VictoriaTraces (7d) and ClickHouse `otel_traces` (90d). Tempo and Jaeger retired, [RFC-0027](../../decisions/rfc/RFC-0027/README.md) |
| **Design record** | [RFC-0014](../../decisions/rfc/RFC-0014/) · [RFC-0031](../../decisions/rfc/RFC-0031/) (`Implemented` 2026-09-25) → [ADR-075](../../decisions/adr/ADR-075-application-tracing-contract/) (sampling, spans, baggage) |

The RFC-0031 tracing contract:

- **Sampling** is `ParentBased(TraceIDRatioBased)` with the **edge as root**. The applied
  rates are the base `EnvoyProxy` manifest `samplingRate: 50` (inherited by a future
  production cluster), the Kind overlay 100, local-stack 100, and the services'
  `OTEL_SAMPLE_RATE` `0.1` (cluster) / `1.0` (local-stack), which only governs traces a
  service starts itself.
- **Span kinds**, in `pkg/obsx` (every service pins v0.49.0): `obsx.StartSpan` opens `INTERNAL`
  spans by default (`SERVER` belongs to `httpmw`/`grpcx`, `CLIENT` to the instrumented
  adapters, `PRODUCER`/`CONSUMER` to the Temporal integration).
- **Errors and outcomes**, in `pkg/obsx` since v0.43.0: `obsx.RecordError` sets
  Error status, the semconv `error.type` and an `exception` event whose message is
  bounded to 256 bytes. `obsx.RecordOutcome` stamps a bounded business outcome and
  leaves the status unset.
- **Propagation**: `pkg/obsx` installs the W3C propagator whether or not tracing is enabled (since v0.41.0).
- **Application baggage is default-deny**: no service sets any, the one
  approved key is `k6.test_run_id` (sent by the k6 suites), and a new key needs
  review.
- **Review rules**: span naming (two-part operation classes, no identifier),
  package-path scope and "no span events in a loop" are review rules. The fleet lint
  policy does not check them.

## Configuration

Tracing env vars are injected by app ResourceSets (`kubernetes/apps/domains/*-rs.yaml`, workers):

```yaml
env:
  - name: OTEL_COLLECTOR_ENDPOINT
    value: otel-collector-opentelemetry-collector.monitoring.svc.cluster.local:4318
  - name: OTEL_SAMPLE_RATE
    value: "0.1"
  - name: OTEL_SERVICE_NAME
    value: << inputs.name >>
  - name: TRACING_ENABLED
    value: "true"
```

### Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `OTEL_COLLECTOR_ENDPOINT` | `otel-collector-opentelemetry-collector.monitoring.svc.cluster.local:4318` | OTel Collector OTLP HTTP endpoint |
| `OTEL_SAMPLE_RATE` | `0.1` (10%) | Trace sampling rate (0.0–1.0), wrapped in `ParentBased` |
| `TRACING_ENABLED` | `true` | Per-service traces kill switch |
| `DEPLOYMENT_ENVIRONMENT` | `production` in the manifests | Environment label (`deployment.environment.name`); **does not** auto-adjust sampling |

Full env table: [Application observability § Environment variables](./README.md#environment-variables).

### Sampling

Configured inside `obsx.SetupObservability` as `ParentBased(TraceIDRatioBased(rate))`:

- **Production (base manifest):** **50%** head sampling at the edge. The edge is the root, so that is what governs any request it proxies. No cluster runs this value today: the Kind overlay sets 100%. Services keep `OTEL_SAMPLE_RATE=0.1`, which applies only to traces a service starts itself. Roughly **half** the storage of full sampling.
- **Local-stack:** `OTEL_SAMPLE_RATE=1.0` for complete demo traces.
- **No environment auto-mapping:** set `OTEL_SAMPLE_RATE` explicitly per environment.

| Environment | Recommended rate | Use case |
|-------------|------------------|----------|
| Production (edge, baseline) | 50% | Half the volume of full sampling, and the edge decides for the whole trace |
| Staging (no such cluster today) | 50% | Same coverage as production |
| Kind / local-stack | 100% | Full debugging visibility |

A service **always honours** a remote parent's decision: a sampled parent means the span is recorded (`AlwaysOn`), an unsampled one means it is not (`AlwaysOff`). Platform sampling narrative: [OpenTelemetry (platform) § Sampling](../opentelemetry/README.md#sampling).

### Request filtering (automatic)

These routes are **never traced**:

| Route | Matches a route today | Reason |
|-------|----------------------|--------|
| `/health`, `/ready` | Yes: the only probe routes any service registers | High frequency, low value |
| `/healthz`, `/readyz`, `/livez` | No: no service registers them | Legacy probe names kept in the list |
| `/metrics` | No: retired for apps | Legacy scrape path |
| `/favicon.ico` | No | Browser noise |

The list is `httpmw.DefaultSkipRoutes` in `pkg/httpmw`: **one** map read by both
`httpmw.Tracing` and `httpmw.Logging`, so the trace and access-log skip lists
cannot drift apart. Matching is **exact** against the Gin route pattern
(`c.FullPath()`) via `otelgin.WithGinFilter`, and the filter runs before the span
starts, so a skipped route emits neither spans nor `http.server.*` metrics. A
unit test in `pkg/httpmw` pins that pair. A service adds its own entries with
`httpmw.Tracing(serviceName, "/extra")`, passing Gin route patterns, not request
paths.

Exact matching has one deliberate consequence: a request that matches no route
has an empty `FullPath`, so the five entries above that no service registers are
now **traced as 404s** rather than vanishing: a probe aimed at a path this
service never registered should be visible. The prefix match this replaced also
swallowed anything merely *starting* with a listed value (a route named
`/healthy-users` was untraceable); that is gone.

This is the running behaviour: every service with a public HTTP API mounts
`httpmw.Tracing` (`httpmw` v0.5.0) and the per-service copies are gone.
inventory-service mounts `httpmw.Logging` and `httpmw.Recovery` on its HTTP
listener but not `httpmw.Tracing`, so its Backoffice HTTP requests produce no
HTTP server span; its gRPC surface is traced through `pkg/grpcx`.

gRPC health and reflection RPCs are filtered by `pkg/grpcx`.

### Service identity

`service.name` comes from **`OTEL_SERVICE_NAME`**, injected by every app ResourceSet. It is authoritative. Namespace and instance id ride via `OTEL_RESOURCE_ATTRIBUTES` (Downward API). The HTTP middleware takes that same name as an explicit argument (`httpmw.Tracing(serviceName)`) rather than package state written by a startup setter.

### Propagation

Services accept and propagate W3C Trace Context (`traceparent`). `pkg/obsx`
installs the propagator even when `TRACING_ENABLED=false`, so a service with
tracing off still forwards the trace it received. This was verified on Kind on
2026-09-24 with tracing switched off in product-service: the trace kept the edge, inventory and review
spans, and product's log records carried the trace id (details in
[Application observability § Trace-ID propagation](./README.md#trace-id-propagation)). The edge speaks
W3C natively: Envoy starts a span for every request it accepts and sends
`traceparent` upstream, so a browser request that carries no trace header still
arrives at the service already joined to the edge trace. The edge is therefore
the root sampling authority: its `samplingRate` decides, and because Envoy's
sampler is ParentBased, an inbound sampled decision is always honoured.
Configured in the `EnvoyProxy` resource (`telemetry.tracing`) in
`kubernetes/infra/configs/envoy-gateway/envoyproxy.yaml` for the cluster and
`local-stack/gateway/eg/envoyproxy.yaml` locally. gRPC metadata carries the same
context via `pkg/grpcx`.

### Baggage

Baggage is request-scoped key-value context that rides the W3C **`baggage`**
header next to `traceparent`. `pkg/obsx` installs the composite propagator
(`TraceContext` + `Baggage`), so any baggage set on the context **propagates
automatically** on every instrumented HTTP/gRPC call: no custom headers, no
parameter drilling through intermediate services.

Rules when a use case is approved:

- Baggage is **immutable**: each set returns a new context; use *that*
  context for downstream calls or the value never leaves the process.
- Backends **do not store baggage**. To analyze it later, copy the value onto
  a span attribute or log field at the service that consumes it.
- Unlike span attributes (retrospective), baggage is readable **at runtime**
  by downstream services. The legitimate use case is steering behavior
  (feature flags, A/B variant) without a shared metadata store.
- **Security:** the propagator attaches baggage to every instrumented outbound
  call. Never put PII, tokens, or secrets in it. Call external providers through
  `httpmw.Transport`, which drops it; a client built any other way must strip
  the keys itself.

The platform default remains **no application baggage**: new baggage keys
require review because they propagate across every downstream hop and add
per-request header cost.

Approved keys:

| Key | Sent by | Consumed by | Record |
|---|---|---|---|
| `k6.test_run_id` | the k6 suites (`scripts/k6/lib/http.js`), one value per `make` run | `httpmw.Tracing` and `grpcx.NewServer` copy it into the `k6_test_run_id` profile label when `PROFILING_K6_RUN_LABEL=true` (local-stack, Kind); not copied to spans or logs | [ADR-074](../../decisions/adr/ADR-074-continuous-profiling-contract/) (2026-12-15 amendment) |

`httpmw.Transport`, the client for third-party providers, drops **every**
baggage member before the request leaves the platform (since `httpmw` v0.5.0), so no
key reaches the `mockpay` provider whatever a caller set.

## Automatic instrumentation

These spans are automatic. Do not duplicate them with manual spans:

- HTTP server span from `otelgin` (via `httpmw.Tracing`);
- gRPC server/client spans from `otelgrpc` (via `pkg/grpcx`);
- DB spans from shared DB instrumentation (`otelpgx`);
- supported external-client spans.

Automatic capture includes service identity, route template or RPC method,
HTTP/gRPC status, duration, and W3C propagation fields per semconv. **Spans**
carry only what `otelgin`/`otelgrpc` emit per semconv. The access record written
beside them is narrower still: `http.request.method`, `http.route`,
`http.response.status_code` and `error.type` for HTTP, `rpc.system.name`,
`rpc.method`, `rpc.response.status_code` and `error.type` for gRPC. It has no raw path,
query, client address, User-Agent, peer or duration (see
[Application logging § Access-log policy](./logs.md#access-log-policy)). Adding IP or
User-Agent to spans is not part of the contract and requires privacy/retention
review.

## Manual instrumentation

HTTP server, gRPC client/server, and supported database spans are automatic.
Do not add a second generic span around an already-instrumented request or RPC.

The granularity ladder, in order of preference:

1. **Attributes on the existing span**: business context the auto span is
   missing (`obsx.AddSpanAttributes`).
2. **A span event**: a milestone *inside* one operation ("provider
   contacted", "response received") that needs a timestamp but not its own
   duration.
3. **A child span**: only when the operation deserves its own duration and
   error status: a multi-step domain use case, provider interaction,
   compensation, reconciliation, or expensive transformation.

A span per function call is the canonical anti-pattern. It is expensive to
produce, and it buries the request story under noise.

### Span naming

| Prefer | Avoid |
|--------|-------|
| `checkout.confirm` | `confirm-checkout-123` |
| `inventory.reserve` | `reserve-SKU-991` |
| `payment.capture` | `capture-payment-44` |
| `order.compensate` | `rollback-order-42` |

Span names are stable operation classes. Business identifiers are
high-cardinality attributes and are added only when operationally justified.

### Helper functions

The helpers are in `pkg/obsx`. They touch only the OTel API, so a
gRPC-only service uses them without a web framework:

```go
// The instrumentation scope is the PACKAGE PATH of the code creating the span,
// never the service name — deployment identity already rides as service.name.
const tracerScope = "github.com/duynhlab/<svc>-service/internal/logic/v1"

// safeErr is a reviewed error class with no provider/driver payload.
// Bounding text is not sanitization; never pass arbitrary raw errors here.
obsx.RecordError(ctx, safeErr)

// Record an expected business rejection: outcome attribute, status left unset
obsx.RecordOutcome(ctx, "stock_unavailable")

// Add business context (high-cardinality IDs — use sparingly)
obsx.AddSpanAttributes(ctx,
    attribute.String("order.id", orderID),
)

// Mark important events
obsx.AddSpanEvent(ctx, "payment.authorized")

// Create child spans for meaningful operations
ctx, span := obsx.StartSpan(ctx, tracerScope, "inventory.reserve")
defer span.End()

span.SetAttributes(
    attribute.String("inventory.outcome", outcome),
)
```

`obsx.Tracer(scope)` returns the tracer directly when a caller needs it,
`obsx.SetSpanStatus(ctx, code, description)` sets status without an error, and
`obsx.ErrorType(err)` is the `error.type` value `RecordError` uses: the Go type
of the first cause past `fmt.Errorf`/`errors.Join` wrappers, short package path,
no `*`. Every
helper is a no-op when the span is not recording, so an unsampled request costs
nothing and callers do not guard at each site.

**When to use:**

- Multi-step domain operations not visible through auto-instrumentation
- Provider interactions, compensation, or reconciliation boundaries
- Recording unexpected failures with `RecordError`
- High-cardinality business identifiers when operationally justified (see [cross-signal data policy](./README.md#cross-signal-data-and-privacy-policy))

**When not to use:**

- Don't trace in tight loops
- Don't add a second generic HTTP/RPC request span
- Don't add sensitive data (passwords, credit cards, tokens)

Layer responsibilities: [Application observability § Observability responsibilities by layer](./README.md#observability-responsibilities-by-layer).

### Errors

The shared helper currently truncates error text but does not redact arbitrary
exception messages or status descriptions. Sanitize/classify at the boundary
before recording, and test the exported value. See [audit F02](repo:homelab/docs/audits/2026-10-23-telemetry-implementation.md#f02--p1-exception-values-bypass-the-log-redaction-boundary).

- Record unexpected failures on the span where they become meaningful.
- Set Error status for failed operations (`obsx.RecordError`), not for an
  expected business rejection: that gets `obsx.RecordOutcome` and a green span.
- Add retry and compensation milestones as stable span events.
- Do not record secrets, raw payloads, or sensitive provider responses.

Expected business outcomes such as `NOT_FOUND`, `PRICE_CHANGED`,
`STOCK_UNAVAILABLE`, `PAYMENT_DECLINED`, or `INVALID_TRANSITION` may be normal
domain outcomes depending on the owning contract. They are not automatically
infrastructure errors. Error logging ownership:
[Application observability § Error ownership](./README.md#error-ownership).

### Span events

Good events use stable names:

```text
payment.authorized
inventory.reserved
order.pivot_reached
compensation.started
compensation.completed
```

Events must use stable names. IDs and error details are attributes, subject to
the [cross-signal data policy](./README.md#cross-signal-data-and-privacy-policy).
Do not emit events in a loop: spans are not built for hundreds of events;
per-item detail belongs in correlated logs (or span links for cross-trace
fan-out).

## Worker and Temporal behavior

- Activities may create spans using activity context.
- Temporal workflow code must remain deterministic: no arbitrary OTel export or
  network I/O from workflow code.
- Workflow logging uses Temporal-aware, replay-safe logging.
- Workflow/run/order IDs are high-cardinality attributes, not metric labels.
- Trace continuity through Temporal must come from the supported integration,
  not custom headers stored ad hoc in workflow input.

Full worker rules: [Application observability § Worker and Temporal instrumentation](./README.md#worker-and-temporal-instrumentation).

## Best practices

### Production recommendations

| Practice | Why | Implementation |
|----------|-----|----------------|
| Sample at the edge, honour the parent | The edge starts the root span, so its `samplingRate` governs the whole trace; a service's own rate applies only to traces it starts itself | Base manifest `samplingRate: 50` (inherited by a future production cluster; the Kind overlay applies 100), services `OTEL_SAMPLE_RATE=0.1` |
| Auto-filter health checks | Probe traffic says nothing about the domain | `httpmw.DefaultSkipRoutes` |
| Distinguish business vs infra errors | Avoid alert noise | See [Errors](#errors) |
| Graceful shutdown | Zero lost spans on rollout | Bounded `obs.Shutdown()` on exit |
| Correlate with logs | Jump trace ↔ logs via `trace_id` | Tracing before logging middleware |

### Do's

1. Use manual spans for meaningful domain operations only
2. Add business IDs as attributes when operationally justified, never in span names
3. Use child spans for distinct operations (provider calls, compensation)
4. Monitor trace volume in Grafana when changing sampling

### Don'ts

1. Don't trace in loops (span explosion)
2. Don't add sensitive data (passwords, tokens, PII)
3. Don't sample 100% in production without cause
4. Don't mark every expected business rejection as infrastructure failure

## Correlation with logs

Structured logs carry `trace_id` and `span_id` whenever the context passed to
the `slogx` facade holds a valid span: the facade reads them from the context,
so business code never binds them (logging middleware runs after tracing):

```json
{
  "level": "error",
  "message": "Payment failed",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "span_id": "00f067aa0ba902b7",
  "error.type": "provider.TimeoutError",
  "exception.message": "timeout"
}
```

Grafana Explore → **VictoriaTraces** → search by Trace ID. There are two query
paths: VictoriaTraces for the first 7 days, and ClickHouse for 90, where the span
can be joined to `otel_logs` on `trace_id`. Details:
[Application logging](./logs.md), [Tracing (platform)](../tracing/README.md).

VictoriaMetrics stores no exemplars, so there is no metric → trace jump. Span →
profile is one click: every service puts `pyroscope.profile.id` on the root
server span (except order, order-worker, checkout or checkout-worker), and the
VictoriaTraces (Tempo API) datasource turns it into **Profiles for this span**. See
[Profiling (platform) § Trace correlation](../profiling/README.md#trace-correlation-platform).

## Where it lives

| Object | File |
|--------|------|
| App ResourceSets that inject the tracing variables (`*-rs.yaml`) | [`kubernetes/apps/domains/`](repo:homelab/kubernetes/apps/domains/) |
| `EnvoyProxy` (`telemetry.tracing`), cluster | [`kubernetes/infra/configs/envoy-gateway/envoyproxy.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/envoyproxy.yaml) |
| `EnvoyProxy` (`telemetry.tracing`), local-stack | [`local-stack/gateway/eg/envoyproxy.yaml`](repo:homelab/local-stack/gateway/eg/envoyproxy.yaml) |
| k6 library that sends `k6.test_run_id` | [`scripts/k6/lib/http.js`](repo:homelab/scripts/k6/lib/http.js) |

## Limits

| Item | Limit |
|------|-------|
| Metric to trace | VictoriaMetrics stores no exemplars, so there is no metric → trace jump. |
| inventory-service HTTP | It does not mount `httpmw.Tracing`, so its Backoffice HTTP requests produce no HTTP server span. |
| Error text on spans | The shared helper currently truncates it but does not redact arbitrary exception messages or status descriptions. |
| Review rules | The fleet lint policy does not check span naming, package-path scope or "no span events in a loop". |

## Related

- [Application observability](./README.md): the contract that all signals share.
- [Application logging](./logs.md): the log records that carry `trace_id` and `span_id`.
- [Tracing (platform)](../tracing/README.md): the collector and the trace stores.
- [Tracing architecture (platform)](../tracing/architecture.md): how spans reach the two sinks.
- [RFC-0014](../../decisions/rfc/RFC-0014/): a design record of this contract, with RFC-0031 and ADR-075.
