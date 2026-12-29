---
type: reference
summary: "Look up signal paths, storage, component versions, ports, dashboards and verification procedures."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Telemetry stack reference

Use this reference to check how the example platform collects, stores and correlates telemetry. The inventory records the configuration documented at homelab revision `3bf76ae5`. Check the running environment before relying on a version or endpoint.

## Choose a reading path

| Task | Start here |
|---|---|
| Handle a firing alert | [Runbooks](../runbooks/README.md) for diagnosis and [alert catalog](alerting/alert-catalog.md) for thresholds and gaps |
| Check how an alert reaches on-call | [Alerting](alerting/README.md) for threshold and SLO burn-rate rules |
| Set service targets and error budgets | [SLOs](../reliability/slo/README.md) for Sloth and PrometheusServiceLevel CRDs |
| Find dashboards, variables and data sources | [Grafana](grafana/README.md) and the [dashboard reference](grafana/dashboard-reference.md) |
| Query logs and traces beyond seven days | [ClickHouse](../databases/clickhouse/README.md) for 90-day SQL and trace ID joins ([RFC-0019](../decisions/rfc/RFC-0019/), [ADR-023](../decisions/adr/ADR-023-clickhouse-observability-olap/)) |
| Investigate commerce analytics | [Analytics telemetry](../databases/clickhouse/analytics/README.md) for RFC-0030 sampler gauges, DB histogram, client spans, alerts and where each proof is checked. The dashboard is imported by hand |
| Open the flame graph behind a slow span, choose a profile type for a symptom, or find out why profiles are missing | [Investigate profiles](profiling/investigate-profiles.md) |

## The four pillars

| Pillar | Tool | Question It Answers | Platform docs | App contract |
|--------|------|---------------------|---------------|--------------|
| **Metrics** | VMSingle + VMAgent | "Is something wrong?" | [metrics/](metrics/README.md) | [instrumentation/metrics.md](instrumentation/metrics.md) |
| **Traces** | **Two sinks** via OTel Collector: VictoriaTraces (7d, fast path) + ClickHouse `otel_traces` (90d SQL). Tempo and Jaeger retired — [RFC-0027](../decisions/rfc/RFC-0027/README.md) | "Where is it slow?" | [tracing/](tracing/README.md) | [instrumentation/tracing.md](instrumentation/tracing.md) |
| **Logs** | VictoriaLogs 7d (OTLP tee; Vector for infra) **+ ClickHouse `otel_logs` 90d** | "Why is it broken?" | [logging/](logging/README.md) | [instrumentation/logs.md](instrumentation/logs.md) |
| **Profiles** | Pyroscope | "Which code line is the bottleneck?" | [profiling/](profiling/README.md) | [instrumentation/profiling.md](instrumentation/profiling.md) |

## Architecture

| Task | Start here |
|---|---|
| Learn OTLP, propagation and the RFC-0014 migration | [Fundamentals](opentelemetry/fundamentals.md) and [OpenTelemetry](opentelemetry/README.md) |
| Trace ingest, fan-out and retention | [Signal paths](diagrams/README.md#signal-flow-and-retention), [fan-out diagram](diagrams/README.md#collector-fan-out-and-direct-paths) and [Collector pipelines](opentelemetry/collector.md) |
| Follow one request through web, logic and core | [Service architecture and APM](instrumentation/README.md#3-layer-service-architecture--apm-integration) |
| Instrument and test a Go service | [Implementation guide](instrumentation/implement-in-go.md) and [application contract](instrumentation/README.md) |
| Follow a log record from a Go service through `logger/slogx` to stdout and OTLP | [Logging pipeline](instrumentation/logging-pipeline.md) |
| Follow application metrics over OTLP to VictoriaMetrics | [Metrics pipeline](instrumentation/metrics-pipeline.md) |
| Compare Compose and Kind | [Local stack parity matrix](repo:homelab/local-stack/docs/observability.md) for vmagent, vmalert, ClickHouse engine health, Temporal scrape and file-provisioned dashboard twins |

## Verify telemetry

| Task | Evidence |
|---|---|
| Verify Linux delivery | [Kind telemetry checklist](../runbooks/observability/telemetry-kind-verification.md) and [K0–K6 gate](../reliability/kind-e2e-audit.md) |
| Check the VictoriaMetrics operator, CRDs, scrape targets and alerting rules | [VictoriaMetrics operator stack checks](metrics/victoriametrics-checks.md) |
| Review cross-signal conformance | [2026-09-16 standards audit](audits/2026-09-16-telemetry-standards.md) including ClickHouse consumers |
| Check Go paths, reproductions, pins and pipeline gaps | [2026-10-23 implementation audit](audits/2026-10-23-telemetry-implementation.md) |
| Find documentation gaps | [2026-10-23 documentation review](audits/2026-10-23-telemetry-documentation.md) |
| See which statements are still in doubt | [Open questions](open-questions.md) |

## Component inventory

The monitoring stack also uses `prometheus-operator-crds`, Grafana Operator and metrics-server.

The metrics components on the cluster use the defaults embedded in the pinned
operator. The log and trace stores carry an explicit image tag, so an operator
bump does not move them.

| Layer | Version | Pin source |
|-------|---------|------------|
| VM Operator | chart `0.68.1`, app `v0.75.0` | Flux `OCIRepository` |
| VictoriaMetrics (`VMSingle`, `VMAgent`, `VMAlert`) | cluster `v1.152.0`, local-stack `v1.158.0` | operator defaults on the cluster; the three compose images are pinned explicitly and run **ahead** — see the skew note below |
| VictoriaLogs (`VLSingle`) | `v1.56.0` | explicit CR and local-stack image; the logs plugin needs v1.54.0 or later, and the operator default is v1.52.0 |
| VictoriaTraces (`VTSingle`) | `v0.13.0` | explicit CR and local-stack image |
| Grafana VM / VL datasource plugins | `v1.0.3` / `v0.36.1` | Grafana CR and datasource CRs |
| VM / VL MCP charts | `0.3.0` / `0.1.0` | Flux `OCIRepository`; the MCP servers are switched off on the cluster |

**The local-stack VM images run ahead of the cluster on purpose.** The compose
pins take upstream bugfixes as soon as they are gated here; the cluster follows
whenever the VM operator's defaults move. VictoriaLogs and VictoriaTraces stay in
lockstep instead: the `VLSingle` and `VTSingle` CRs name the same tag as
local-stack.

The standalone `victoria-metrics-operator-crds` chart targets the same
operator version as the operator chart, but is not installed here: the operator chart already
renders and upgrades its matching CRDs. Two Helm owners for the same
cluster-scoped CRDs would make upgrades ambiguous.

| Component | Namespace | Service | Port | Purpose |
|-----------|-----------|---------|------|---------|
| VMSingle | monitoring | `vmsingle-victoria-metrics` | 8428 | Metrics storage + Prometheus-compatible API |
| VMAgent | monitoring | `vmagent-victoria-metrics` | 8429 | OTLP metrics ingest (app push) + infra scraping (replaces Prometheus scraper) |
| VMAlert | monitoring | `vmalert-victoria-metrics` | 8080 | Rule evaluation (alerting + recording rules) |
| VMAlertmanager | monitoring | `vmalertmanager-victoria-metrics` | 9093 | Alert routing and notification |
| Grafana | monitoring | `grafana-service` | 3000 | Dashboards and visualization |
| VictoriaTraces | monitoring | `vtsingle-victoria-traces` | 10428 | Trace store, 7d — OTLP HTTP ingest + the **Jaeger query API** Grafana reads |
| OTel Collector | monitoring | `otel-collector-opentelemetry-collector` | 4317/4318 | OTLP ingress (gRPC + HTTP) — metrics (→ vmagent), logs (app tee → VictoriaLogs + ClickHouse), trace fan-out (VictoriaTraces + ClickHouse, incl. the edge's gRPC spans) — see [collector.md](opentelemetry/collector.md) |
| VictoriaLogs | monitoring | `vlsingle-victoria-logs` | 9428 | Log storage and query (LogsQL, 7d ops tier — ClickHouse `otel_logs` is the 90d second store) |
| Vector | kube-system | DaemonSet | -- | Log shipping for **non-instrumented** pods (DBs, PG plans, frontend) **+ the edge's runtime lines** ([ADR-061](../decisions/adr/ADR-061-edge-log-routing/)); app logs go OTLP, and the edge's access log is **ClickHouse-only** |
| Pyroscope | monitoring | `pyroscope` | 4040 | Continuous profiling |
| Sloth | monitoring | operator | -- | SLO-to-PrometheusRule generator |

## Correlation: connecting the pillars

Follow the same service and time window from the alert to a specific operation.

```mermaid
sequenceDiagram
    participant A as Alert fires
    participant M as Metrics (Grafana)
    participant T as Traces (VictoriaTraces / ClickHouse)
    participant L as Logs (VictoriaLogs)
    participant P as Profiles (Pyroscope)

    A->>M: 1. Check dashboard -- which service, which signal?
    M->>T: 2. Pivot by service + time window to traces
    T->>T: 3. Find slow span -- which operation?
    T->>L: 4. Follow the logs link on the span (same trace_id)
    L->>L: 5. Read error context
    L->>P: 6. Check flamegraph -- which function?
    P->>P: 7. Identify hot code path
```

Use these fields to connect signals.

- **Metrics → Traces**: exemplars are **not available** (VictoriaMetrics won't-fix, RFC-0014 D-14) — pivot from a metric to traces by service + time window, or via the `trace_id` field now carried on logs (below)
- **Traces → Logs**: `logger/slogx` stamps `trace_id` on every log record written inside a span, and both trace datasources link a span to its logs
- **Logs → Traces**: the VictoriaLogs datasource has a derived field on `trace_id`, shown as "View trace", that opens the trace in VictoriaTraces ([details](logging/victorialogs.md#grafana-datasource--trace-correlation))
- **Traces → Profiles**: the `VictoriaTraces (Tempo API)` datasource links a span to its Pyroscope profile; from any other view, match the service name and the time window

## Deployment

| Task | Start here |
|---|---|
| Bring up Kind, publish OCI artifacts or check reconciliation | [Setup commands](../platform/setup.md#make-targets) for `make up`, `make flux-push`, `make flux-sync` and `make flux-status` |
| Check Flux dependencies and ClickHouse health checks | [Delivery order and gates](diagrams/README.md#delivery-order) |

## Quick start: accessing the stack

```bash
# Grafana (dashboards, alerts, explore)
kubectl port-forward svc/grafana-service -n monitoring 3000:3000

# VMSingle (metrics API, VMUI)
kubectl port-forward svc/vmsingle-victoria-metrics -n monitoring 8428:8428

# VictoriaTraces (trace store; Jaeger query API under /select/jaeger)
kubectl port-forward svc/vtsingle-victoria-traces -n monitoring 10428:10428

# Pyroscope (flamegraphs)
kubectl port-forward svc/pyroscope -n monitoring 4040:4040
```

## Index counts and scope

| Inventory | Scope |
|---|---|
| Microservices dashboard | The [pinned artifact](grafana/dashboard-reference.md) gives the rows and panels |
| [Grafana](grafana/README.md) | `GrafanaDashboard` CRs kept in the platform repository, and the dashboards as code |
| [PostgreSQL](../runbooks/postgresql/README.md) | One page per alert, plus guides such as plan regression |
| [Microservices](../runbooks/services/README.md) | One page per alert, plus cross-signal workflows and threshold tuning |
| [Infrastructure runbooks](../runbooks/README.md) | Envoy Gateway, GitOps, KEDA, Keycloak, Kubernetes, Kyverno, secrets |
| [Platform runbooks](../runbooks/README.md) | Observability stack, ClickHouse, Temporal, Valkey, VictoriaMetrics |

## Related

Return to the [Observability overview](README.md).
