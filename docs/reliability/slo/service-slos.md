---
type: reference
summary: "The service SLO reference lists the objectives, the SLI queries and the Sloth recording series of each service."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Service SLO reference

Use these tables to find the objectives for HTTP services, inventory and Keycloak. The [SLO overview](./README.md) explains how the platform generates and evaluates their rules.

## SLO definitions

Each HTTP service has **2 SLOs** with default targets (overridable per service through the `slo` chart values):

| SLO | Objective | SLI | Alert |
|---|---|---|---|
| **Availability** | 99.5% | Non-5xx request ratio | `{Service}HighErrorRate` |
| **Latency** | 95.0% | Requests < 500ms ratio | `{Service}HighLatency` |

inventory is measured on gRPC and has its own two, on `rpc_server_call_duration_seconds`:

| SLO | Objective | SLI | Alert |
|---|---|---|---|
| **grpc-availability** | 99.9% | Calls answered without a server fault (business refusals excluded) | `InventoryGrpcHighErrorRate` |
| **reserve-latency** | 95.0% | `Reserve` calls < 250ms (no data today, see [Limits](#limits)) | `InventoryReserveHighLatency` |

Keycloak has two, on its login events and its HTTP server histogram:

| SLO | Objective | SLI | Alert |
|---|---|---|---|
| **login-availability** | 99.9% | Login events without an error label (a wrong password counts as an error) | `KeycloakLoginHighErrorRate` |
| **auth-latency** | 95.0% | `/realms/*` requests < 250ms | `KeycloakAuthHighLatency` |

### SLI queries (PromQL)

Chart-rendered SLIs all use the same base metric `http_server_request_duration_seconds` (OTel semconv) with Sloth's `{{.window}}` template:

**Availability** (5xx only):
```promql
# errorQuery
sum(rate(http_server_request_duration_seconds_count{app="<service>", namespace="<ns>", http_response_status_code=~"5.."}[{{.window}}]))
# totalQuery
sum(rate(http_server_request_duration_seconds_count{app="<service>", namespace="<ns>"}[{{.window}}]))
```

**Latency** (total - fast = slow):
```promql
# errorQuery (requests slower than threshold)
sum(rate(http_server_request_duration_seconds_count{...}[{{.window}}])) - sum(rate(http_server_request_duration_seconds_bucket{..., le="0.5"}[{{.window}}]))
# totalQuery
sum(rate(http_server_request_duration_seconds_count{...}[{{.window}}]))
```

### Query labels

| Label | Source | Example |
|---|---|---|
| `app` | OTLP resource attr `service_name`, VMAgent relabel → `app` | `user` |
| `namespace` | OTLP resource attr `k8s_namespace_name`, VMAgent relabel → `namespace` | `user` |
| `http_response_status_code` | Application metric (OTel semconv) | `200`, `404`, `500` |

## SLO targets

The ten HTTP services use the same default targets for consistency:

| SLO Type | 30-day Target | Error Budget | Rationale |
|---|---|---|---|
| Availability | 99.5% | 3.6 hours/month | Industry standard for production APIs |
| Latency | 95% < 500ms | 5% slow requests | Users notice delays > 500ms |

inventory is stricter, with the numbers of RFC-0021 rather than the chart defaults:

| SLO Type | 30-day Target | Error Budget | Rationale |
|---|---|---|---|
| grpc-availability | 99.9% | ~43 min/month | It is the synchronous dependency inside the 99.9% checkout confirm handoff, so it cannot have a looser target than the flow it gates. Checkout fails **closed**: one server fault is one 503 to a shopper |
| reserve-latency | 95% < 250ms | 5% slow `Reserve` calls | East-west budget, not an edge one: `Reserve` runs inside a shopper's confirm request and composes with its timeout |

A per-service override is a value of the `slo` chart in that service's
`<service>-slo` HelmRelease. The domain ResourceSets pass only the service name,
the namespace and the labels, so an override first needs an input in the
ResourceSet template:

```yaml
availability:
  objective: 99.9  # stricter for critical service
```

## Services

All eleven services are SLO-enabled, plus Keycloak. Ten services take the
`slo` chart's HTTP SLOs; inventory and Keycloak are the exceptions, and the
reasons are in their rows.

| Service | Namespace | SLOs | SLI metric | Source |
|---|---|---|---|---|
| user | user | 2 | HTTP | `slo` chart, `user-slo` HelmRelease |
| product | product | 2 | HTTP | `slo` chart, `product-slo` HelmRelease |
| cart | cart | 2 | HTTP | `slo` chart, `cart-slo` HelmRelease |
| order | order | 2 | HTTP | `slo` chart, `order-slo` HelmRelease |
| review | review | 2 | HTTP | `slo` chart, `review-slo` HelmRelease |
| notification | notification | 2 | HTTP | `slo` chart, `notification-slo` HelmRelease |
| shipping | shipping | 2 | HTTP | `slo` chart, `shipping-slo` HelmRelease |
| checkout | checkout | 2 | HTTP | `slo` chart, `checkout-slo` HelmRelease |
| payment | payment | 2 | HTTP | `slo` chart, `payment-slo` HelmRelease |
| analytics | analytics | 2 | HTTP | `slo` chart, `analytics-slo` HelmRelease |
| **inventory** | inventory | **2** | **gRPC** | hand-written `inventory-grpc-slo.yaml`; chart SLO off via `slo_disabled` |
| **keycloak** | identity | **2** | **Keycloak events + HTTP** | hand-written `keycloak-login-slo.yaml`; Keycloak is platform infra, not a chart-rendered service |

**Total: 24 SLOs → 48 burn-rate alerts**: 20 chart-rendered SLOs (10 services × 2)
through the domain ResourceSets, plus inventory's 2 and Keycloak's 2
hand-written ones. (The chart's third SLO, a 4xx+5xx error rate, was dropped in
`mop` 0.19.0 and is not part of the `slo` chart.)

Until 2026-08-06 the count was 33 (11 × 3), but inventory's three were **dead**:
the chart builds HTTP SLIs and inventory served gRPC only (no edge route,
health/ready not instrumented), so `http_server_request_duration_seconds{app="inventory"}`
had no series at all: a 0/0 SLI, no error budget, and a burn-rate alert that
could never fire on the platform's only stock authority. They were replaced by
two gRPC SLOs with RFC-0021's targets (availability 99.9%, `Reserve` p95 <
250 ms). The chart's third SLO (4xx+5xx) has no honest gRPC analogue: the
closest thing is a business refusal, which already has precise named alerts in
`checkout-availability.yaml`. inventory has since gained a protected HTTP surface
for the back office, but it records no HTTP server metric, so its objectives stay on gRPC.

**Adding a gRPC-only service:** set `slo_disabled: "true"` on its
`ResourceSetInputProvider` and add a hand-written `PrometheusServiceLevel` in
`monitoring` next to inventory's. The opt-out is deliberately an opt-**out**:
the ResourceSet guard is truthiness-based, so an input of `"false"` would read
as true.

## SLO metrics (PromQL on VictoriaMetrics)

Sloth emits **PrometheusRule** objects; evaluation runs in **VMAlert**, and time series live in **VMSingle**. Queries remain PromQL-compatible (Grafana uses the VictoriaMetrics datasource against the same backend). The recorded series names from Sloth:

```promql
# Error rate over multiple windows
slo:sli_error:ratio_rate5m{sloth_service="user", sloth_slo="availability"}
slo:sli_error:ratio_rate30m{sloth_service="user", sloth_slo="availability"}
slo:sli_error:ratio_rate1h{sloth_service="user", sloth_slo="availability"}
slo:sli_error:ratio_rate6h{sloth_service="user", sloth_slo="availability"}

# Error budget remaining
slo:period_error_budget_remaining:ratio{sloth_service="user", sloth_slo="availability"}

# Current burn rate
slo:current_burn_rate:ratio{sloth_service="user", sloth_slo="availability"}
```

## Where it lives

| Object | File |
|---|---|
| Inventory gRPC objectives (`inventory-grpc-slo.yaml`) | [`kubernetes/infra/configs/observability/sloth/inventory-grpc-slo.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/inventory-grpc-slo.yaml) |
| Keycloak login objectives (`keycloak-login-slo.yaml`) | [`kubernetes/infra/configs/observability/sloth/keycloak-login-slo.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/keycloak-login-slo.yaml) |
| Burn-rate alerts of inventory and Keycloak (`slo-alerts.yaml`) | [`kubernetes/infra/configs/observability/sloth/slo-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/slo-alerts.yaml) |
| `<service>-slo` HelmReleases | The domain ResourceSets in [`kubernetes/apps/domains/`](repo:homelab/kubernetes/apps/domains/) |
| Chart opt-out of inventory (`slo_disabled`) | [`kubernetes/apps/services/inventory.yaml`](repo:homelab/kubernetes/apps/services/inventory.yaml) |
| Checkout business-refusal alerts (`checkout-availability.yaml`) | [`kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/checkout-availability.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/checkout-availability.yaml) |

## Limits

| Item | Limit |
|---|---|
| `reserve-latency` | **The objective has no data.** Its query reads the bucket `le="0.25"`, and the shared histogram boundaries (`obsx`) have 0.2 and 0.3 but no 0.25. The query returns nothing, so there is no error ratio, no budget, and `InventoryReserveHighLatency` cannot fire. |
| Window | VMSingle keeps 7 days of data and the objective window is 30 days. The recorded remaining budget covers at most the last 7 days. |
| Low traffic | An alert arm stays silent until its long window holds at least 10 events. |

## Related

- [SLO overview](./README.md): how the platform generates and evaluates the rules
- [SLO fundamentals](./fundamentals.md): the terms these tables use
