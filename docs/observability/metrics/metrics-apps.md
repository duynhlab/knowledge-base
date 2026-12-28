---
type: reference
summary: "Request rate, error and duration metrics describe the behavior of deployed Go services."
verified: "2026-12-28 homelab@958176b6"
---

# Application metrics (RED)

The **application layer** of the metrics pillar: the RED signals (Rate, Errors,
Duration) for the Go microservices and their gRPC east-west calls, plus Go
runtime health and the instrumentation that produces it. Since the RFC-0014 P3
cutover these metrics are **pushed over OTLP** (no `/metrics` scrape); names and
labels follow OpenTelemetry semantic conventions. For methodology theory, the
stack, and the other layers, start at the [metrics hub](README.md).

## Sources and labels

| Item | Value |
|---|---|
| Source | OTLP push: each service's OTel SDK (`pkg/obsx`) exports to `otel-collector`; **no app `/metrics` scrape** |
| Core metric | `http_server_request_duration_seconds` (histogram), the single source of RED |
| East-west | gRPC RED on the *same* OTLP stream via `pkg/obsx` / `pkg/grpcx` |
| App labels | `http_request_method`, `http_route`, `http_response_status_code` |
| Provenance | `app` / `namespace` from OTLP resource attributes + vmagent relabel |
| Correlation | `trace_id` field in VictoriaLogs + VictoriaTraces (exemplars lost: [D-14](../../decisions/rfc/RFC-0014/README.md)) |
| Dashboard | Microservices dashboard (see [Dashboard](#dashboard)) |
| Runbooks | [Service runbooks](../../runbooks/services/README.md) (one file per alert + workflows & tuning) |

**Note:** For service authors, instrument names, cardinality rules, business
metric authoring, and middleware wiring are canonical in
[**Application metrics**](../instrumentation/metrics.md). This page keeps the
**platform view**: alert map, dashboards, troubleshooting, and manifest paths.

Microservices are measured with the **RED method** on a single OTLP-exported
histogram (`http_server_request_duration_seconds`). East-west gRPC follows the
same model on `rpc_*` instruments. For the full authoring reference (HTTP RED,
labels, DB client metrics, gRPC, business metrics, instrumentation wiring, and
correlation workflow), see [**Application metrics**](../instrumentation/metrics.md).

Per-service business instrument catalog:
[Application metrics catalog](metrics-catalog.md).

## Learning path

1. **RED on one histogram**: read [Application metrics](../instrumentation/metrics.md) (authoring), then this page for alerts/dashboards.
2. **East-west gRPC**: [Application metrics, gRPC](../instrumentation/metrics.md) (authoring); alert map below for on-call.
3. **Runtime USE**: [Availability heartbeat](#availability-the-heartbeat-not-up) + [Memory leak & GC](#memory-leak--gc-diagnosis) (platform ops).
4. **App-side DB**: [Application metrics, database client](../instrumentation/metrics.md); server-side [PostgreSQL runbooks](../../runbooks/postgresql/README.md).
5. **When an alert fires**: open the matching file in the [service runbooks](../../runbooks/services/README.md); use its [investigation workflows](../../runbooks/services/README.md#investigation-workflows) for cross-signal triage.

## Signal → alert map

| Symptom / signal | Primary metrics | Layer-1 alert(s) | Runbook |
|------------------|-----------------|------------------|---------|
| Instance stopped reporting | `go_goroutine_count` heartbeat | `MicroserviceDown` | [MicroserviceDown](../../runbooks/services/MicroserviceDown.md) |
| All pods silent | heartbeat per `(app,namespace)` | `MicroserviceAllInstancesDown` | [MicroserviceAllInstancesDown](../../runbooks/services/MicroserviceAllInstancesDown.md) |
| kube-state-metrics silent, so `MicroserviceDown` cannot fire | `kube_pod_info` | `KubeStateMetricsAbsent` | [KubeStateMetricsAbsent](../../runbooks/services/KubeStateMetricsAbsent.md) |
| Collector blind | `otelcol_exporter_send_failed_metric_points` | `OtelMetricsPipelineExportFailures` | [OtelMetricsPipelineExportFailures](../../runbooks/services/OtelMetricsPipelineExportFailures.md) |
| HTTP 5xx spike | `http_server_request_duration_seconds_count` | `MicroserviceHighErrorRate` / `MicroserviceErrorRateCritical` | [HighErrorRate](../../runbooks/services/MicroserviceHighErrorRate.md) |
| Zero 2xx | same + status filter | `MicroserviceNoSuccessfulRequests` | [NoSuccessfulRequests](../../runbooks/services/MicroserviceNoSuccessfulRequests.md) |
| gRPC callee errors | `rpc_server_call_duration_seconds_count` | `GrpcServerHighErrorRate` | [GrpcServerHighErrorRate](../../runbooks/services/GrpcServerHighErrorRate.md) |
| Slow HTTP | `http_server_request_duration_seconds_bucket` | P95/P99 / `MicroserviceLatencyCritical` | [HighLatencyP95](../../runbooks/services/MicroserviceHighLatencyP95.md) |
| Slow gRPC | `rpc_server_call_duration_seconds_bucket` | `GrpcServerHighLatencyP95` | [GrpcServerHighLatencyP95](../../runbooks/services/GrpcServerHighLatencyP95.md) |
| Routing / upstream | request rate → 0 | `MicroserviceNoTraffic` | [MicroserviceNoTraffic](../../runbooks/services/MicroserviceNoTraffic.md) |
| User-perceived slowness | Apdex recording rule | `MicroserviceApdexCritical` | [MicroserviceApdexCritical](../../runbooks/services/MicroserviceApdexCritical.md) |
| Goroutine climb | `go_goroutine_count` + `deriv()` | `MicroserviceGoroutineLeak` | [MicroserviceGoroutineLeak](../../runbooks/services/MicroserviceGoroutineLeak.md) |
| Memory near limit | cAdvisor working-set / limits | `MicroserviceHighMemoryUsage` | [MicroserviceHighMemoryUsage](../../runbooks/services/MicroserviceHighMemoryUsage.md) |
| Slow SQL (app view) | `db_client_operation_duration_seconds` | `DBClientQueryP95High` | [DBClientQueryP95High](../../runbooks/services/DBClientQueryP95High.md) |
| DB errors (app view) | `db_client_operation_errors_total` | `DBClientErrorRate` | [DBClientErrorRate](../../runbooks/services/DBClientErrorRate.md) |
| Pool pinned | `pgxpool_acquired_connections` | `PgxPoolNearExhaustion` | [PgxPoolNearExhaustion](../../runbooks/services/PgxPoolNearExhaustion.md) |
| Pool waits | `pgxpool_empty_acquire_total` | `PgxPoolAcquireWaitHigh` | [PgxPoolAcquireWaitHigh](../../runbooks/services/PgxPoolAcquireWaitHigh.md) |
| Connect failures | `pgx_pool_connect_failures_total` | `PgxPoolConnectFailures` | [PgxPoolConnectFailures](../../runbooks/services/PgxPoolConnectFailures.md) |

Full catalog: [Alert catalog, microservices](../alerting/alert-catalog.md#microservices-red-metrics).

## Memory leak & GC diagnosis

The Go Runtime row of the dashboard supports systematic diagnosis:

| Memory | Goroutines | GC goal | Diagnosis | Action |
|--------|------------|-------------|-----------|--------|
| ↑↑↑ | → | climbs, never falls back | **Heap leak** | Caches without eviction, global maps, unclosed resources |
| →/↑ | ↑↑↑ | → | **Goroutine leak** | Forgotten `defer cancel()`, unclosed channels, blocking ops |
| ↑↓ | ↑↓ | rises and falls with traffic | **High load** (OK) | Traffic up, app coping (not a leak) |
| → | → | flat | **Healthy** | No action |

Workflow: watch `go_memory_used_bytes` and cAdvisor
`container_memory_working_set_bytes` (sustained climb ⇒ heap leak); watch
`go_goroutine_count` (steady climb ⇒ goroutine leak); then watch the trend of
`go_memory_gc_goal_bytes`, the heap size at which the next collection ends. Do not
divide used by goal: `go_memory_used_bytes` counts stack and all other runtime
memory, the goal counts the heap only, so the ratio reads high on a healthy
service. The `MicroserviceGCThrash` alert used that ratio and was retired on
2026-07-17. No GC-pause metric exists, so no alert covers GC pressure.

## Availability: the heartbeat, not `up`

Under OTLP push there is **no `up{job="microservices"}`** (that series was a
scrape artifact). Liveness is derived from the runtime heartbeat: `go_goroutine_count`
is exported every ~15 s regardless of traffic. A pod is "down" when its
heartbeat series existed in the last 15 m but no longer does:

```promql
count by (app, namespace, k8s_pod_name) (last_over_time(go_goroutine_count{app!=""}[15m]))
  unless
count by (app, namespace, k8s_pod_name) (go_goroutine_count{app!=""})
```

`MicroserviceDown` also joins the result with `kube_pod_info` and waits 2 minutes,
so a pod that a rollout replaced does not page.

VictoriaMetrics keeps returning the last sample for ~5 m (staleness window), so
the heartbeat gap **lags a pod kill by about 5 minutes**, and the alert adds its
2 minutes. This is accepted in RFC-0014 D-4.

A killed or frozen pod does not fire `MicroserviceDown`: in the live drill on
2026-08-07 the liveness probe restarted a frozen `cart` container in about 40
seconds, before the heartbeat gap could show. The alert covers a lost node, a
broken OTLP export path with a healthy app, or a service without a liveness probe
([RFC-0014](../../decisions/rfc/RFC-0014/README.md)). The push pipeline itself is now an availability
dependency, so a collector export-failure alert
(`otelcol_exporter_send_failed_metric_points`) runs alongside to
disambiguate "service down" from "pipeline broken".

## Dashboard

Two dashboards consume this layer. The **Microservices dashboard** (RED + Golden
Signals) groups panels into: Firing alerts, Overview & key metrics, Traffic & requests, Errors
& performance, Go runtime & HTTP I/O, **gRPC East-West (RED)** (server/client
RPS, error rate, P95 by `rpc_method`, then per callee) and Database (client). The **Business KPIs dashboard**
(`business-otel`, RFC-0017) adds one collapsible **row per domain**
(Payments, Orders/Saga, Product, Cart, Shipping, User, Review, Notification,
Checkout), built from the hand-declared Business instruments (decline
rate, saga outcomes, AOV, cache hit-ratio, promo redemptions, …). The
cluster boards are Go code in `duynhlab/grafana-dashboards` and arrive as an OCI
artifact ([dashboards as code](../grafana/README.md#dashboards-as-code)). The
local-stack ships its own JSON copies (the folder is in [Where it lives](#where-it-lives)),
which have no Firing alerts row.

Which metric powers which panels:

| Metric | Used by |
|--------|---------|
| `http_server_request_duration_seconds_count` | RPS, success/error rate, status distribution, per-endpoint, 4xx/5xx |
| `http_server_request_duration_seconds_bucket` | P50/P95/P99, Apdex |
| `http_server_request_body_size_bytes_sum` / `http_server_response_body_size_bytes_sum` | Network RX / TX |
| `rpc_{server,client}_call_duration_seconds_*` | gRPC East-West row |
| `go_goroutine_count` / `go_memory_used_bytes` / `go_memory_gc_goal_bytes` / `go_memory_allocations_total` | Go runtime row |
| `db_client_operation_*` / `pgxpool_*` / `pgx_pool_*` | Database (client) row |

Variables: the cluster board has only `$app`, read from `go_goroutine_count`, and
its rate window is Grafana's `$__rate_interval`. The local-stack copy has
`$DS_PROMETHEUS`, `$namespace`, `$app` and `$rate`. See
[Grafana Dashboard Guide](../grafana/dashboard-reference.md) and
[Variables & Regex Guide](../grafana/variables.md). For `$rate` vs `$__range` and
counter-reset handling, see the [PromQL guide](promql-guide.md).

## Troubleshooting cardinality

Symptoms: slow PromQL, high-cardinality warnings, high VictoriaMetrics memory.

```promql
count by (__name__) ({app!=""})                           # series per metric (target < 5000)
count(count by (http_route) ({app!=""}))                  # unique routes (target < 30/service)
topk(10, count by (__name__) ({app!=""}))                 # worst offenders
```

Prevention: route normalization (`http_route` from the matched pattern) keeps
routes bounded; the vmagent resource-attr allowlist blocks
`service.instance.id` / `process.pid` re-minting; never put raw IDs, emails, or
IPs in labels.

## Where it lives

The app metrics now arrive by **OTLP push**, so this layer owns the ingest and
consumer config, not a scrape config. The alert and recording rules that consume
these metrics are catalogued (with counts and production impact) in the
[Alert Catalog](../alerting/alert-catalog.md).

| Object | File |
|------|---------|
| OTLP ingest args (`usePrometheusNaming`, resource-attr allowlist) + `service_name→app` / `k8s_namespace_name→namespace` relabel | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmagent.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmagent.yaml) |
| RED/latency/Apdex/bandwidth + gRPC pre-aggregation under the `app:` / `app_route:` prefixes | [`kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/recording-rules.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/recording-rules.yaml) |
| RED/Golden + runtime + D-4 heartbeat-absence + collector-pipeline alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/alerts.yaml) |
| The local-stack copies of the Microservices dashboard and the Business KPIs dashboard | [`local-stack/observability/grafana/dashboards/`](repo:homelab/local-stack/observability/grafana/dashboards/) |

The `otel-collector` deployment (metrics pipeline) and the SDK exporter config
live with the [OpenTelemetry](../opentelemetry/README.md) setup. There is no app
`ServiceMonitor`: scrape configs remain only for infra exporters.

- **Alerts + recording rules**: see
  [Alert Catalog → Microservices](../alerting/alert-catalog.md#microservices-red-metrics)
  and [Alerting Strategy](../alerting/README.md#layer-1-threshold-alerts-immediate-detection).
- **SLOs**: rendered per service by the `slo` chart (a `<service>-slo`
  HelmRelease, not a repo path) and expanded by Sloth into recording rules; the
  chart's own `PrometheusRule` carries the burn-rate alerts. See [SLO docs](../../reliability/slo/README.md).

Runbooks: [service runbooks](../../runbooks/services/README.md) (per alert, plus workflows & tuning).

## Related

- [Metrics hub](README.md)
- [Infrastructure metrics (USE)](metrics-infra.md)
- [Database metrics](../../databases/postgresql/monitoring/README.md)
- [OpenTelemetry setup](../opentelemetry/README.md)
- [RFC-0014: full OpenTelemetry adoption](../../decisions/rfc/RFC-0014/README.md)
- [API → gRPC runtime model](../../services/communication.md#grpc-runtime-model)
- [API reference](../../services/communication.md)
- [PromQL guide](promql-guide.md)
- [SLO Documentation](../../reliability/slo/README.md)
- [Grafana Dashboard Guide](../grafana/dashboard-reference.md)
- [Variables & Regex Guide](../grafana/variables.md)
