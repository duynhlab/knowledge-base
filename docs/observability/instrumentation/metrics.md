---
type: reference
summary: "Go instrumentation rules cover request rates, errors, duration, gRPC, runtime, database clients and business metrics."
verified: "2026-12-28 homelab@958176b6"
---

# Application metrics

This is the RED, gRPC, runtime, database client and business metric authoring contract for every Go service and worker in the platform service catalog. It covers instrument names, labels, cardinality rules and OTel Meter API conventions. The [metrics pipeline](metrics-pipeline.md) covers export, ingest and correlation.

## Metric families at a glance

Three families, two very different origins. **RED** and **USE** are
**auto-instrumented** (no per-service code, identical across the fleet) and
answer *"is the service fast and healthy?"*. **Business** metrics are
**hand-declared** in a service's own code and answer *"is the domain
behaving?"*. Auto-instrumentation cannot know them. RED/USE are not something
a service author writes; a service only adds Business instruments.

| Family | Method | Metric families | Type | Service scope | Source (who emits) |
|--------|--------|-----------------|------|---------------|--------------------|
| **Request** | RED | `http_server_request_duration_seconds`, `http_server_{request,response}_body_size_bytes` | Histogram | instrumented API services | `otelgin` (auto) |
| **East-west** | RED | `rpc_{server,client}_call_duration_seconds` | Histogram | services making/serving gRPC | `otelgrpc` via `pkg/grpcx` (auto) |
| **Runtime** | USE | `go_goroutine_count`, `go_memory_*_bytes` | Gauge | instrumented services and workers | `runtime.Start` (auto) |
| **Container** | USE | `container_memory_working_set_bytes`, `container_cpu_*` | Gauge | every pod | cAdvisor (auto, cluster) |
| **Business** | domain | per-service `<svc>_*` (see [§ Business metrics](#business-metrics-custom)) | Counter, Histogram, Observable Gauge | per RFC-0017 service catalog | **hand-declared** in service code |

Business metrics are a **domain metric family**, not RED or USE. Those two are
already covered by the auto layer above, so never hand-write them. Since
**RFC-0017** every service in the catalog declares its own domain instruments;
the [Business KPIs dashboard](../metrics/metrics-apps.md#dashboard) is built entirely from them.

## HTTP server metrics (auto-instrumented)

These are **not custom**: three HTTP metrics are emitted by `otelgin` itself
(the same instrumentation the tracing middleware wraps), feeding the global
MeterProvider that `pkg/obsx` installs. `obsx` sets the providers; it does not
install the `otelgin` middleware: `httpmw.Tracing` (shared `pkg/httpmw`) does.
The per-service `<svc>-service/middleware/` copies are gone: every service
with a public HTTP API mounts `httpmw.Tracing` (inventory's operator-only backoffice router
mounts `httpmw.Logging` and `httpmw.Recovery` but not `Tracing`, so it emits no
`http.server.*` metrics; its RED comes from gRPC). All
three also carry the OTLP resource-attribute labels (`app`, `namespace`,
`k8s_pod_name`, …); only the per-request semconv labels are listed below.

| Metric | Type | App labels | Purpose |
|--------|------|------------|---------|
| `http_server_request_duration_seconds` | Histogram | `http_request_method`, `http_route`, `http_response_status_code` | RED core: Rate (`_count`), Errors (`_count`+status), Duration (`_bucket`) |
| `http_server_request_body_size_bytes` | Histogram | `http_request_method`, `http_route`, `http_response_status_code` | Request body size; RX bytes/s via `_sum` |
| `http_server_response_body_size_bytes` | Histogram | `http_request_method`, `http_route`, `http_response_status_code` | Response body size; TX bytes/s via `_sum` |

### One histogram → three signals

`http_server_request_duration_seconds` is the source for HTTP RED alerts, SLOs and boards. An
OTLP-exported histogram carries `_bucket`, `_count`, and `_sum` sub-metrics
after Prometheus naming, so one observation per request covers everything:

```mermaid
flowchart LR
    H["http_server_request_duration_seconds<br/>(histogram)"] --> B["_bucket{le=…}"]
    H --> C["_count"]
    C --> Rate["Rate<br/>rate(_count[5m])"]
    C --> Errors["Errors<br/>rate(_count{http_response_status_code=~'5..'}[5m])"]
    B --> Duration["Duration<br/>histogram_quantile(0.95, _bucket)"]
    B --> Apdex["Apdex<br/>_bucket{le=0.5} + _bucket{le=2}"]
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class H,B,C metric;
    class Rate,Errors,Duration,Apdex platform;
```

| RED signal | PromQL | Sub-metric |
|-----------|--------|------------|
| **Rate** | `rate(http_server_request_duration_seconds_count{app!=""}[5m])` | `_count` |
| **Errors** | `rate(http_server_request_duration_seconds_count{app!="", http_response_status_code=~"5.."}[5m])` | `_count` + status |
| **Duration** (P95) | `histogram_quantile(0.95, rate(http_server_request_duration_seconds_bucket{app!=""}[5m]))` | `_bucket` |
| Error rate % | `(errors / rate) * 100` | `_count` ratio |
| Apdex | `(satisfied + 0.5 * tolerating) / total` | `_bucket{le="0.5"}`, `_bucket{le="2"}` |

### Histogram buckets

`http_server_request_duration_seconds` buckets are **SLO-tuned** with extra
precision around the 500 ms latency threshold:
`0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1, 2, 5, 10`.

This is the **canonical fleet bucket set**, pinned by an explicit SDK
**View** in `pkg/obsx` (RFC-0014 D-7), because the semconv *advised* bucket
boundaries lack `le=2` (Apdex *tolerating*) and the 0.2/0.3 SLO precision
points. Every service must use exactly these values; divergent buckets break
cross-service `histogram_quantile()` comparisons and blunt SLO precision
([RFC-0013](../../decisions/rfc/RFC-0013/README.md),
[RFC-0014](../../decisions/rfc/RFC-0014/README.md)).

| Bucket (s) | Purpose |
|------------|---------|
| 0.005, 0.01, 0.025 | Fast responses (cache hits, health checks) |
| 0.05, 0.1 | Typical DB queries |
| **0.2, 0.3** | Precision zone before the SLO threshold |
| **0.5** | SLO latency threshold; Apdex *satisfying* boundary |
| **0.75** | Precision zone after the SLO threshold |
| 1 | Slow responses |
| **2** | Apdex *tolerating* boundary |
| 5, 10 | Timeouts, degraded responses |

`http_server_request_body_size_bytes` / `http_server_response_body_size_bytes`
use a byte-bucket View (`256, 1024, 4096, 16384, 65536, 262144, 1048576,
4194304`: powers of four from 256 B to 4 MiB; semconv gives no size-bucket
advice) and measure the HTTP body only (not TCP/IP, headers, or TLS overhead).

## Labels & provenance

Application code sets **only the semconv per-request attributes**
(`http.request.method`, `http.route`, `http.response.status_code`); the SDK's
`Resource` carries identity (`service.name`, `k8s.namespace.name`,
`k8s.pod.name`, …). vmagent promotes a fixed allowlist of resource attributes to
labels on ingest and relabels the two the whole platform groups by (see
[Resource attributes on ingest](metrics-pipeline.md#resource-attributes-on-ingest)).

| Label | Source | Example | Added by |
|-------|--------|---------|----------|
| `http_request_method` | HTTP request | `GET` | Application (otelgin) |
| `http_route` | Route pattern | `/product/v1/public/products/:id` | Application (otelgin) |
| `http_response_status_code` | Status code | `200` | Application (otelgin) |
| `app` | `service.name` resource attr | `product` | **vmagent relabel** |
| `namespace` | `k8s.namespace.name` resource attr | `product` | **vmagent relabel** |
| `k8s_pod_name` | `k8s.pod.name` resource attr | `product-7d4c…` | **vmagent** (promoted) |
| `service_version` | `service.version` resource attr | `sha-abcc8bf` | **vmagent** (promoted) |
| `deployment_environment_name` | `deployment.environment.name` resource attr | `production` | **vmagent** (promoted) |

Every application series carries the same identity labels. This was measured on Kind
2026-09-24 on all 13 identities (10 services, order-worker, checkout-worker, mockpay)
with `app`, `namespace`, `service_version` and `deployment_environment_name` non-empty.
No application series carries an identifier label (`user_id`, order/cart/payment
ids, `request_id`, `trace_id`).

## App-side cardinality control

The rules below keep series count bounded and predictable:

**Route normalization**: `otelgin` sets `http_route` from the **matched route
pattern**, not the raw URL, so IDs don't explode cardinality:

| Approach | Example | Cardinality |
|----------|---------|-------------|
| Raw URL | `/product/v1/public/products/123`, `/456`, … | **Unbounded** |
| Route pattern (`http.route`) | `/product/v1/public/products/:id` | **Bounded** (one value per registered route) |

Measured on 2026-07-06 (nine services, one replica each, live traffic, about 20
routes per service): **49–720 series per service, Σ 2,777**. Histogram label sets
materialize lazily, so on that snapshot the worst case was ~2,100 series/replica
(~48 route×status combos × 38 histogram series + runtime). The fleet has grown
since, and there is no newer measurement; the full model and at-scale projection live in the
[streaming-aggregation playbook](../metrics/streaming-aggregation.md#the-cardinality-math).

**Forbidden as label values** (unbounded or request-scoped: these belong in
logs/traces, never metrics): `user_id`, `request_id`, `trace_id`, `session_id`,
`email`, IP addresses, raw URL paths, order/cart/payment IDs, pod UID, image
SHA.

**No-drift rule**: the observability wiring lives in the shared `pkg/obsx`
`SetupObservability` (instrument names, buckets, Views, resource attributes),
so every service and worker instruments identically by construction. A
service pinning a different `pkg/obsx` version or overriding a View is a defect
even if it "works" (see RFC-0013 D3, RFC-0014 D-7).

**Infrastructure-endpoint filtering**: routine probes are excluded from HTTP RED
instrumentation, so RED metrics reflect real user traffic with lower cardinality
and accurate latency percentiles. The list is `httpmw.DefaultSkipRoutes` in
`pkg/httpmw`: one map read by both `httpmw.Tracing` and `httpmw.Logging`, so
the metric and access-log skip lists cannot drift apart. Matching is **exact**
against the Gin route pattern (`c.FullPath()`) via `otelgin.WithGinFilter`, and
the filter runs before `otelgin` records, so a skipped route emits neither spans
nor `http.server.*` metrics. Services register only `/health` and `/ready`, so a
request aimed at a path no service registered (`/metrics`, `/healthz`,
`/readyz`, `/livez`, `/favicon.ico`) matches no route and is now measured as a
404 instead of vanishing: a misconfigured probe should be visible.
Process/runtime metrics remain available and act as heartbeat signals.

## Go runtime metrics

Emitted by the OpenTelemetry Go runtime instrumentation (`runtime.Start`,
started by `pkg/obsx`; no per-handler code). They carry only the resource-attr
labels and are exported every ~15 s. They are traffic-independent, which is why they
double as the availability heartbeat (see [Availability](../metrics/metrics-apps.md#availability-the-heartbeat-not-up)).

| Metric | Type | Purpose |
|--------|------|---------|
| `go_goroutine_count` | Gauge | Active goroutines; steady increase ⇒ goroutine leak. Also the liveness heartbeat |
| `go_memory_used_bytes` | Gauge | Runtime memory in use (carries a `go_memory_type` label = `stack`/`other`); steady post-GC growth ⇒ leak |
| `go_memory_gc_goal_bytes` | Gauge | Heap size that triggers the next GC; compared against `go_memory_used_bytes` for GC-thrash |
| `go_memory_limit_bytes` | Gauge | Soft memory limit (`GOMEMLIMIT`), if set |
| `container_memory_working_set_bytes` | Gauge (cAdvisor) | Limits-aware RSS: the OTel runtime set has **no** process-RSS metric, so memory alerting moved here (an improvement: it tracks the Kyverno-mandated container limit, not a fixed byte threshold) |

## DB client metrics (otelpgx)

**Status: live fleet-wide (RFC-0017 W4).** Every service that touches
Postgres builds its pool through `pkg/dbx.NewPool`, which wires the otelpgx
tracer (per-operation metrics + query spans) and `RecordStats` (pool
metrics) onto the same OTLP stream. This is the **app-side** view: what the
service experiences; the server-side view (postgres_exporter, CNPG) lives in
[Database metrics](../../databases/postgresql/monitoring/README.md).

**Per-operation (synchronous, from the tracer):**

| Metric | Type | Labels | Purpose |
|--------|------|--------|---------|
| `db_client_operation_duration_seconds` | Histogram | `pgx_operation_type` = `query`\|`batch`\|`copy`\|`connect`\|`prepare`\|`acquire`, `db_system_name` | DB latency as the service sees it: p95/p99 per service and per op |
| `db_client_operation_errors_total` | Counter | same | Non-`ErrNoRows` operation failures (SQLSTATE, timeouts, broken conns) |

**Bucket note (the W2 lesson, again):** otelpgx creates the duration
histogram via the semconv `dbconv` helper **without bucket hints**, so the
SDK's ms-shaped default made every sub-5s query collapse into one bucket
(observed p95 = 4750ms for ~1ms queries). Since **pkg v0.24.0** the
`obsx.DBDurationBuckets` View pins the semconv-advised DB-scale set
`[0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10]s`.

**Pool health (asynchronous, from `RecordStats`, read at each export):** 13
`pgxpool_*` metrics per service. The ones the dashboard and alerts use:

| Metric | Reading |
|--------|---------|
| `pgxpool_acquired_connections` | **In-flight**: conns currently checked out ≈ concurrent DB work |
| `pgxpool_idle_connections` / `pgxpool_total_connections` / `pgxpool_max_connections` | Pool occupancy vs ceiling: saturation = acquired/max |
| `pgxpool_empty_acquire_total` | Acquires that had to **wait** for a conn: earliest contention signal |
| `pgxpool_empty_acquire_wait_time_nanoseconds_total` | Total time spent waiting; ÷ `empty_acquire_total` = mean wait |
| `pgxpool_acquires_total`, `pgxpool_new_connections_total`, `pgxpool_max_lifetime_destroys_total`, … | Churn/lifecycle detail |

**Connection health (pkg/dbx ≥ v0.39.0):**

| Metric | Reading |
|--------|---------|
| `pgx_pool_connect_failures_total{error_type}` | New connections the pool failed to open, by SQLSTATE (`28P01` wrong password, `57P01` shutting down, `53300` too many) or `connect` (dial, TLS, timeout). pgxpool never retries them |
| `pgx_pool_acquire_evictions_total` | Pooled connections the server had already closed, replaced at acquire before a query was sent (a pooler rollout). Connections idle over 1 s are replaced by the pgxpool ping instead and are not counted |

Alerts on this layer: `DBClientQueryP95High`, `DBClientErrorRate`,
`PgxPoolNearExhaustion`, `PgxPoolAcquireWaitHigh`, `PgxPoolConnectFailures`
([alert catalog](../alerting/alert-catalog.md#microservices-red-metrics)).

**Shared names:** product's **Valkey cache** client also writes the current
database conventions, through go-redis's native recorder
(`redisotel-native`): `db_client_operation_duration_seconds`
per command, `db_client_connection_count` by `db_client_connection_state`, and
`db_client_connection_create_time_seconds`. Its series carry
`db_system_name="redis"` and no `pgx_operation_type`, so a Postgres query
filters on `pgx_operation_type` (every panel and alert above does) and a cache
query on `db_system_name="redis"`. Postgres pool health stays `pgxpool_*`. The
older `db_client_connections_*` cache-pool names are no longer emitted.
analytics-service, which reads ClickHouse and has no Postgres pool, records
`db_client_operation_duration_seconds` in its own code with
`db_system_name="clickhouse"` and the same bucket set.

## gRPC instrumentation (east-west)

**Status: live.** gRPC is the official east-west (service-to-service)
transport. Services export gRPC RED metrics via the shared `pkg/obsx` /
`pkg/grpcx` helpers on the **same OTLP stream** as HTTP, so the standard
resource-attr labels are present. No separate export path and no extra port.

Names are already OpenTelemetry semantic conventions (no rename at the cutover:
the transport gained pre-aggregation and alerting); the one-histogram
model applies per RPC method.

**Server side** (`rpc_server_call_duration_seconds_{count,bucket,sum}`):

| Label | Example | Notes |
|-------|---------|-------|
| `rpc_method` | `shipping.v1.ShippingService/GetShipmentByOrder` | Fully-qualified RPC |
| `rpc_response_status_code` | `OK` | gRPC status; non-`OK` = error |
| `rpc_system_name` | `grpc` | Constant |
| `app` / `namespace` | `shipping` / `shipping` | From OTLP resource attributes (vmagent relabel) |

**Client side** (`rpc_client_call_duration_seconds_{count,bucket,sum}`): the same
labels as the server side. otelgrpc *records*
`server_address`/`server_port` on this instrument, but the mandatory `pkg/obsx`
View for `rpc.client.call.duration` drops both (`NewDenyKeysFilter`) before
export: under headless-DNS the upstream is a churning per-pod IP, so those
labels never reach the exported/queryable series.

`pkg/grpcx` installs `otelgrpc` client/server interceptors so gRPC spans
propagate trace context end-to-end alongside HTTP spans. For the transport
design, dual-port services, health checks, and resilience defaults see
[**API → gRPC runtime model**](../../services/communication.md#grpc-runtime-model).

## OTel instrument types

Every metric is emitted through one of **seven instrument types**: four
synchronous (recorded inline at the event) and three asynchronous/Observable
(a callback the SDK invokes at each collection). The type is not cosmetic.
It decides what the SDK aggregates, which PromQL sub-series you get, and
whether the metric even *has* buckets:

| Instrument | Sync? | Shape it measures | Goes down? | PromQL output | Read it with | Platform examples |
|------------|-------|-------------------|-----------|---------------|--------------|-------------------|
| **Counter** | sync | a count of events that only grows | No (monotonic) | one `_total` series | `rate()` / `increase()` | `order_saga_outcome_total`, `payment_authorization_total`, `product_cache_gets_total` |
| **Observable Counter** | async | a monotonic total cheap to read on demand (rows processed, ticks) | No | one `_total` series | `rate()` / `increase()` | `pgxpool_acquires_total` via `otelpgx.RecordStats` (none hand-declared) |
| **UpDownCounter** | sync | a running total that rises *and* falls | Yes | one series (no `_total`) | raw value / `last_over_time()` | *(none declared yet: an in-flight counter would fit)* |
| **Observable UpDownCounter** | async | current additive state sampled per collection (queue depth, connections in use) | Yes | one series | raw value | DB pool stats via `otelpgx.RecordStats` (`pkg/dbx`), `go_goroutine_count`, `go_memory_used_bytes` |
| **Histogram** | sync | the *distribution* of a measured value | records values | `_bucket{le=…}` + `_sum` + `_count` | `histogram_quantile()`, `_sum/_count` for the mean | `http_server_request_duration_seconds`, `order_value_minor`, `reviews_rating`, `payment_provider_request_duration_seconds` |
| **Gauge** | sync | a last-value written at the event (non-additive) | Yes | one series | raw value | *(none declared; prefer the observable form)* |
| **Observable Gauge** | async | a point-in-time sample, read each collection (non-additive) | Yes | one series | raw value / `deriv()` | `order_reconciler_backlog`, `payment_doubt_open`, `analytics_source_state_ratio` |

### Choosing the instrument (the rule)

Two questions decide the instrument: first the **shape**, then the **timing**.

**Axis 1: shape** (additive × monotonic):

| Is it…? | Additive (summing across sources is meaningful) | Monotonic (only grows) | Instrument family |
|---------|--------------------------------------------------|------------------------|-------------------|
| A distribution you'll ask percentiles of | Yes | No | **Histogram** |
| A count of events | Yes | Yes | **Counter** family |
| A total that rises and falls | Yes | No | **UpDownCounter** family |
| A sampled value where summing is meaningless (CPU %, ratio, temperature: two pods at 60% is not 120%) | No | No | **Gauge** family |

**Axis 2: timing** (which family member):

- **Sync**: the measurement happens *inside* a request or use case; record it
  at the event, and it can associate with the active `context.Context`.
- **Async / Observable**: the value is a cheap-to-read *current state*
  (pool size, backlog length); recording per event would be wasteful, so
  register a callback and let the SDK sample it at each export interval.

The correctness trap the async family hides: an **Observable Counter callback
must report the cumulative total, not the increment**. The SDK computes
deltas between observations, so reporting increments silently corrupts every
`rate()` built on it.

Platform defaults: a business event is a **Counter or Histogram recorded
synchronously at the authoritative decision point**
([§ Business metrics](#business-metrics-custom)). A business *state* is an
Observable Gauge read on collection: order's outbox and reconciler backlogs,
payment's open doubts and watermark age, and analytics' source freshness. A
hand-declared Observable instrument follows the same catalog registration as
any other.

[Histogram units and names](metrics-pipeline.md#histogram-units-and-names) explains why the
unit decides the buckets and how a name changes on the wire.

## Business metrics (custom)

Automatic HTTP, gRPC, runtime, container, cache, and database instrumentation
must not be reproduced in service code. A service adds only domain metrics that
answer an operational or business-correctness question unavailable from
automatic telemetry.

Automatic instrumentation is the only source for HTTP, gRPC, runtime, Postgres
and cache metrics. Every business metric is recorded with question, owner, dotted OTel
name, instrument type, UCUM unit, bounded attribute allowlist, replay semantics and
consumer **before** it is emitted.

A business metric is emitted at the **authoritative decision point**, after the
outcome is known. The order saga records its metrics behind
`!workflow.IsReplaying`, so Temporal replay never increments an application metric.

| Outcome | Correct emission point |
|---------|------------------------|
| Checkout confirmed | Checkout use case after durable success |
| Inventory reserve rejected | Inventory use case that owns the invariant |
| Payment captured | Payment transaction/ledger commit boundary |
| HTTP request status | Automatic middleware, not handler |
| DB pool saturation | Shared DB instrumentation, not business logic |

| Requirement | Contract |
|-------------|----------|
| Name | OTel dotted lowercase operation/domain name |
| Type | Per the [instrument selection rule](#choosing-the-instrument-the-rule): in practice Counter or Histogram at the decision point, Observable Gauge for a backlog or an age |
| Unit | Declared with instrument metadata; not embedded in the OTel name |
| Labels | Bounded, enumerated values only |
| Forbidden labels | User, order, payment, cart, session, workflow, SKU, promo code, URL, email, or arbitrary input |
| Replay semantics | State whether the metric counts attempts or unique business outcomes |
| Ownership | Owning service and source use case |
| Catalog | Register in the [business metrics catalog](../metrics/metrics-catalog.md) |
| Operations | State dashboard/alert usage or explicitly state none |
| Tests | Verify labels, outcome count, retry behavior, and approved histogram View |

**How they are declared** (checkout-service `internal/logic/v1/metrics.go`):
a package-level `meter = otel.Meter("checkout")` rides the global
MeterProvider `obsx` installs (a no-op before setup, so package-init is safe);
instruments are `meter.Int64Counter(...)` / `meter.Float64Histogram(...)` with
OTel dotted names, and are recorded with `.Add`/`.Record` + a **bounded**
attribute where a metric splits by cause.

Since **RFC-0017** every service in the catalog declares its own Business instruments. The
table below keeps **checkout as the worked example**; the **full shipped
catalog is in
[metrics-catalog.md](../metrics/metrics-catalog.md#business-metrics-per-service-catalog)**,
and is what the [Business KPIs dashboard](../metrics/metrics-apps.md#dashboard) visualizes.

| Service | Metric (PromQL) | OTel instrument | Type | Labels | Purpose |
|---------|-----------------|-----------------|------|--------|---------|
| checkout | `checkout_sessions_confirmed_total` | `checkout.sessions.confirmed` | Counter | n/a | Sessions successfully confirmed into an order |
| checkout | `checkout_sessions_expired_total` | `checkout.sessions.expired` | Counter | `reason` = `timer`\|`lazy` | Sessions expired, by who noticed (abandonment workflow vs read-path backstop) |
| checkout | `checkout_price_changed_total` | `checkout.price.changed` | Counter | n/a | Confirms bounced with `PRICE_CHANGED`/`STOCK_UNAVAILABLE` (session requoted) |
| checkout | `checkout_promo_redeemed_total` | `checkout.promo.redeemed` | Counter | n/a | Promo redemptions counted at confirm (P4) |
| checkout | `checkout_promo_rejected_total` | `checkout.promo.rejected` | Counter | `reason` = `expired`\|`exhausted` | Promo rejections at the authoritative confirm gate |
| checkout | `checkout_availability_check_total` | `checkout.availability.check` | Counter | `result` = `ok`\|`shortage`\|`unknown_sku`\|`error` | Inventory availability checks by outcome: the only signal that separates "inventory is down" (`error`, fail-closed 503) from "inventory refused the basket" (`shortage`) |
| checkout | `checkout_confirm_duration_seconds` | `checkout.confirm.duration` | Histogram (`s`) | n/a | End-to-end confirm handler duration |

Label and cardinality rules: [§ App-side cardinality control](#app-side-cardinality-control)
and [cross-signal data policy](./README.md#cross-signal-data-and-privacy-policy).
Business latency histograms reuse the platform duration buckets via an `obsx` View like RED.

### Canonical OTel name vs backend name

| Concern | Example |
|---------|---------|
| OTel instrument | `checkout.confirm.duration` |
| Unit | `s` |
| Backend/PromQL form | `checkout_confirm_duration_seconds` (generated by ingest naming policy) |

Do not teach engineers to create both names. Declare the OTel instrument; vmagent's
`usePrometheusNaming` renders the PromQL form on ingest.

### Metric lifecycle

Every new business metric should progress through:

```text
Proposed → Implemented → Used → Deprecated → Removed
```

Registration checklist:

- owner service and source use case;
- canonical instrument name, type, and unit;
- bounded labels with enumerated values;
- operational question and service-contract entry;
- [metrics catalog](../metrics/metrics-catalog.md) entry;
- dashboard or explicit "no dashboard yet";
- alert or explicit "not alerting";
- deprecation plan when superseded.

### Tests

- instrument registers once without duplicate-registration panic;
- label values are allowlisted or normalized;
- IDs and user input cannot enter labels;
- counter replay behavior matches documented attempt vs outcome semantics;
- histogram uses the approved View when sub-second precision matters;
- one business action emits the expected observation once;
- failure and retry paths do not overcount unless documented.

## Limits

| Item | Limit |
|---|---|
| HTTP saturation | **Saturation (in-flight) is not emitted.** The scrape era had a `requests_in_flight` gauge (4th Golden Signal). Its semconv successor `http.server.active_requests` is **not emitted by `otelgin`** (verified live 2026-07-09 on v0.69, and absent from the source of the pinned v0.71.0), so the metric and its two saturation alerts were retired at the cutover. Re-add once upstream ships it; until then, saturation is inferred from cAdvisor working-set + goroutine trends. |
| Go client families | **Gone with the scrape:** the Prometheus Go-client families (`go_memstats_*`, `process_resident_memory_bytes`, `process_cpu_seconds_total`, `go_threads`) are **not** part of the OTel runtime set and are no longer emitted. |
| GC pause | There is likewise **no GC-pause metric** in the OTel Go runtime instrumentation (verified live 2026-07-09). The old `go_gc_duration_seconds_*` has no successor. |
| Cardinality tests | **Still planned:** the [§ App-side cardinality control](#app-side-cardinality-control) denylist as a test, and a per-service series budget enforced as a test from the ~2,800-series baseline of 2026-07-06. Neither exists in `pkg` yet; today both are review rules. |

Apart from the planned tests, everything on this page is as-built.

## Related

- [Metrics pipeline](metrics-pipeline.md): bucket semantics, temporality, ingest, the two RED sources and correlation
- [Application observability](./README.md)
- [Business metrics catalog](../metrics/metrics-catalog.md): the shipped instruments
- [Application metrics (platform view)](../metrics/metrics-apps.md): signal→alert map, dashboards, cardinality troubleshooting
- [Metrics hub (platform)](../metrics/README.md)
- [RFC-0014](../../decisions/rfc/RFC-0014/)
