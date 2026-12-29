---
type: explanation
summary: "The metrics index connects application and infrastructure time series to monitoring and diagnosis."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Metrics

PromQL and MetricsQL queries show how service and infrastructure metrics change over time. This page explains the layers the platform measures, how the series reach storage, and what is covered. To go straight to a task, use the page list in [Related](#related).

## How it works

### Three layers of metrics coverage

The platform monitors three layers (**applications**, **cluster
infrastructure**, and **databases**) with one collection pipeline and one query
language. To decide *what* to measure on each layer it applies three
industry-standard methodologies, each answering a different question:

| Method | View | Signals | Best for | Origin |
|--------|------|---------|----------|--------|
| **RED** | External (request) | **R**ate, **E**rrors, **D**uration | APIs, microservices, user-facing endpoints | [Tom Wilkie](https://grafana.com/blog/the-red-method-how-to-instrument-your-services/) |
| **USE** | Internal (resource) | **U**tilization, **S**aturation, **E**rrors | CPU, memory, disk, network, DB, cache | [Brendan Gregg](https://www.brendangregg.com/usemethod.html) |
| **Golden Signals** | Superset | Latency, Traffic, Errors, **Saturation** | Full-stack (RED + saturation) | [Google SRE book](https://sre.google/sre-book/monitoring-distributed-systems/) |

**How they combine here:** the Go microservices are request-driven, so they use
**RED**: all three signals come from a single `http_server_request_duration_seconds`
histogram. (The scrape-era `requests_in_flight` saturation gauge has **no OTel
equivalent**: `otelgin` doesn't emit `http.server.active_requests`. The
4th Golden Signal for apps is therefore inferred from the container working set and
the connection-pool metrics rather than an in-flight counter.) Infrastructure (pods, nodes, databases,
cache) is resource-driven, so it uses **USE**. The Four Golden Signals are the
umbrella that both roll up into.

**SLOs** sit on top of the metrics. Service Level Objectives (e.g. "99% of
requests < 500ms", "99.9% availability") are defined per service. The **Sloth**
operator compiles them into recording rules, and multi-window burn-rate alerts
read those rules in VMAlert, so an alert fires on *error-budget burn*, not on a raw
threshold. See [SLO docs](../../reliability/slo/README.md).

```mermaid
flowchart LR
    subgraph RED["RED — services"]
        direction TB
        R[Rate] & E1[Errors] & D[Duration]
    end
    subgraph USE["USE — infrastructure"]
        direction TB
        U[Utilization] & S2[Saturation] & E3[Errors]
    end
    RED --> G["Four Golden Signals"]
    USE --> G
    G --> SLO["SLOs / error budgets<br/>(Sloth → VMAlert)"]
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class R,E1,D,U,S2,E3 metric;
    class G,SLO platform;
```

### Architecture

Two ingest paths feed one store:

- The **Go services and Temporal workers push OTLP**
  (SDK → OTel Collector → VMAgent's OTLP ingest → VMSingle). There is **no
  `/metrics` scrape** for them.
- **Infra exporters** (kube-state-metrics, cAdvisor,
  postgres/Valkey exporters) are still **scraped** by VMAgent via
  `ServiceMonitor`/`PodMonitor` objects (converted to VM scrape CRDs). Each
  monitor sets its own interval, 15s or 30s in most of them.

App series get their `app`/`namespace` labels from OTLP resource attributes plus
VMAgent relabeling (`service_name→app`, `k8s_namespace_name→namespace`), not
from scrape target labels, and with **no `job` label** on the push path. Grafana
queries VMSingle; VMAlert evaluates rules and routes firing alerts to
VMAlertmanager.

```mermaid
flowchart LR
    subgraph apps["Apps layer"]
        SVC["Go services + Temporal workers<br/>OTLP push · HTTP + gRPC + runtime"]
    end
    subgraph infra["Infra layer"]
        KSM["kube-state-metrics / cAdvisor<br/>restarts · USE"]
    end
    subgraph db["Databases layer"]
        PGE["CNPG postgres exporter (cnpg_*)<br/>Valkey exporter"]
    end

    SVC -->|"OTLP push"| OTEL["OTel Collector"]
    OTEL -->|"OTLP export"| VMA["VMAgent<br/>(OTLP ingest + relabel)"]
    KSM & PGE -->|"scrape /metrics"| VMA
    VMA -->|remote write| VMS[("VMSingle :8428")]
    VMS --> GRAF["Grafana"]
    VMS --> VMAL["VMAlert"] --> AM["VMAlertmanager"]
    SVC -. "trace_id in spans + logs" .-> CORR["VictoriaTraces / VictoriaLogs<br/>(no exemplars — D-14)"]
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class SVC service;
    class KSM,PGE external;
    class OTEL collector;
    class VMA,VMS metric;
    class VMAL,AM,GRAF platform;
    class CORR trace;
```

Two cross-cutting conventions make this scale to any number of services without
manual wiring. They are detailed in [Application metrics (RED)](metrics-apps.md):

- **Resource-attribute labels**: app series carry semconv metric attributes
  (`http_request_method`, `http_route`, `http_response_status_code`); their
  `app`/`namespace` come from OTLP resource attributes via VMAgent relabel
  (`service_name→app`, `k8s_namespace_name→namespace`). The push path has **no
  `job` label**.
- **Zero-wiring onboarding**: a service scales in automatically the moment its
  SDK starts exporting OTLP; there is no per-service ServiceMonitor to add.
  (Infra exporters are still discovered via a `ServiceMonitor`/`PodMonitor`
  scrape selector.)

## Metrics coverage by layer

Each layer has its own reference doc with the full metric catalog, PromQL, and
runbooks:

| Layer | What it covers | Methodology | Reference |
|-------|----------------|-------------|-----------|
| **Applications** | HTTP RED (`http_server_request_duration_seconds`), request/response body size, Go runtime, **gRPC east-west RED**, `trace_id` correlation, instrumentation | RED + Golden | [Application metrics (RED)](metrics-apps.md) |
| **Catalog (lookup)** | Every emitted series: auto families + the business instruments per service, with label values + semantics | n/a | [Application metrics catalog](metrics-catalog.md) |
| **Infrastructure** | `up`, container restarts, pod/node/API-server resources, network | USE + Golden | [Infrastructure metrics (USE)](metrics-infra.md) |
| **Databases** | PostgreSQL (all CloudNativePG), custom queries, PgDog pooler, Valkey | USE | [PostgreSQL metrics and monitoring](../../databases/postgresql/monitoring/README.md) |

### Methodology coverage matrix

Status of each methodology across the platform:

| Signal | Scope | Status | Implementation |
|--------|-------|:------:|----------------|
| **RED** (Rate/Errors/Duration) | Microservices | Implemented | `http_server_request_duration_seconds` → recording rules + alerts + Apdex |
| **Latency** | API server | Implemented | `KubeAPIServerHighLatency` (P99 > 1s) |
| **Traffic** | Microservices | Implemented | RPS recording rule + per-endpoint breakdown |
| **Errors** | Infra / API server / PostgreSQL / Valkey | Implemented | OOMKill, CrashLoop, 5xx rate, PostgreSQL alerts, Valkey down/rejected |
| **Saturation** | Microservices / pods / nodes / API server / PG / Valkey | Implemented | CPU throttle, memory pressure, connections, evictions (app-level `requests_in_flight` retired: no OTel equivalent; apps saturate via the container working set and the connection pools) |
| **USE** | Pod CPU/mem, node, PVC, network, PostgreSQL, Valkey, workloads | Implemented | See [Infrastructure metrics (USE)](metrics-infra.md) + [databases](../../databases/postgresql/monitoring/README.md) |
| **SLO** | Microservices + Keycloak | Implemented | Sloth recording rules + a page and a ticket burn-rate alert per SLO ([alert catalog](../alerting/alert-catalog.md#slo-burn-rate-alerts)) |
| etcd / scheduler / controller-manager / node_exporter | Cluster | Scoped out | Scoped out for Kind. See [Infrastructure metrics (USE)](metrics-infra.md#not-covered-scoped-out-for-kind) |

**Note:** Every deployed alert and recording rule (exact manifest files, counts, and
production impact) is catalogued authoritatively in the
[Alert Catalog](../alerting/alert-catalog.md); each layer doc links its relevant
domain.

## Operations quick-start

The two port-forwards open the VMSingle and VMAgent web pages. The last command
makes Flux fetch its source again and reconcile the `monitoring-local`
Kustomization.

```bash
# Query VMSingle directly (VMUI)
kubectl port-forward -n monitoring svc/vmsingle-victoria-metrics 8428:8428
# → http://localhost:8428/vmui

# Inspect what VMAgent is scraping
kubectl port-forward -n monitoring svc/vmagent-victoria-metrics 8429:8429
# → http://localhost:8429/targets

# Force a reconcile after changing monitoring manifests
flux reconcile kustomization monitoring-local --with-source
```

Sample RED queries (microservices):

```promql
# Rate (RPS) — OTLP push path has no job label; select on app
sum(rate(http_server_request_duration_seconds_count{app!=""}[5m]))
# Error ratio
sum(rate(http_server_request_duration_seconds_count{app!="", http_response_status_code=~"5.."}[5m]))
  / sum(rate(http_server_request_duration_seconds_count{app!=""}[5m]))
# Duration (P95)
histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{app!=""}[5m])))
```

## On this platform

### Metrics stack

| Item | Value |
|---|---|
| Collectors | OTel Collector receives **OTLP push** from the services and workers; VMAgent scrapes **infra exporters'** `/metrics` at the interval each monitor sets |
| Storage | VMSingle `:8428`: single-binary TSDB + Prometheus-compatible PromQL/MetricsQL API |
| CRDs | `prometheus-operator-crds` (definitions only) → auto-converted to VM CRDs by the VM Operator |
| Rules / alerts | VMAlert (recording + alerting) → VMAlertmanager; SLO burn-rate alerts on Sloth recording rules |
| Visualization | Grafana (VictoriaMetrics datasource) |
| Correlation | Shared `trace_id` field pivots metrics↔logs↔traces (VictoriaLogs + VictoriaTraces traces↔logs) |

## Limits

| Item | Limit |
|---|---|
| Exemplars | VictoriaMetrics does **not** support exemplars. This is an accepted trade-off of the OTLP cutover (RFC-0014 D-14); correlation is via the shared `trace_id` field instead. |
| etcd / scheduler / controller-manager / node_exporter | Scoped out for Kind |

## Alternatives

### Monitoring stack & why

The platform runs **VictoriaMetrics** (VMAgent + VMSingle), **not** a Prometheus
server or `kube-prometheus-stack`. The reasons:

- **One binary for storage and queries**: VMSingle needs no separate server or
  sidecar. Its RAM and disk use has not been compared with Prometheus here.
- **Drop-in compatibility**: VMSingle speaks the Prometheus remote-write and
  PromQL APIs, so Grafana, dashboards, and queries are unchanged; MetricsQL adds
  conveniences on top. The exception is exemplars, covered in [Limits](#limits).
- **One operator, familiar CRDs**: the VM Operator consumes the *same*
  `ServiceMonitor` / `PodMonitor` / `PrometheusRule` CRDs the ecosystem already
  emits (Valkey charts, Sloth, etc.), auto-converting them to native VM scrape
  objects. That is why `prometheus-operator-crds` is installed for the CRD
  definitions even though no Prometheus server runs.

Full architecture, the dual-CRD model, and component deep-dive:
[VictoriaMetrics Operator Stack](victoriametrics.md).

## Related

### On this site

| Task | Page |
|---|---|
| Investigate application and east-west gRPC traffic using RED | [Application metrics](metrics-apps.md) |
| Find an emitted time series or business metric | [Metrics catalog](metrics-catalog.md) |
| Check infrastructure utilization, saturation and errors | [Infrastructure metrics](metrics-infra.md) |
| Inspect CNPG scrapes, cluster inventory and custom queries | [PostgreSQL](../../databases/postgresql/monitoring/README.md) and [custom metrics](../../databases/postgresql/monitoring/custom-metrics.md) |
| Choose a range for counters, `rate()` or `increase()` | [PromQL](promql-guide.md) for `$rate` and `$__range` |
| Compare explicit and exponential buckets or delta and cumulative data | [Histograms and temporality](histograms.md) |
| Operate the VM Operator stack and its two sets of CRDs | [VictoriaMetrics](victoriametrics.md) |
| Check the VM Operator stack, open its UIs and fix known errors | [Check the VictoriaMetrics operator stack](victoriametrics-checks.md) |
| Plan in-flight aggregation with two tiers of vmagent | [Streaming aggregation](streaming-aggregation.md) (RFC-0013): cardinality math + at-scale playbook |
| Follow a symptom to a trace or profile | [Observability](../README.md) |
| Read SLI mappings and the Sloth integration | [SLO Documentation](../../reliability/slo/README.md) |
| Read about the dashboards and the datasources | [Grafana Dashboard Guide](../grafana/dashboard-reference.md) and [Datasource Strategy](../grafana/datasources.md) |

### External references

- [VictoriaMetrics docs](https://docs.victoriametrics.com/)
- [prometheus-operator CRDs](https://prometheus-operator.dev/)
