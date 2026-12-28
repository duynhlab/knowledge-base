---
type: explanation
summary: "How the platform's two alerting layers work, and how a metric becomes an alert, a route and a notification."
verified: ""
---

# Alerting strategy

Alerting on the platform is a two-layer approach combining immediate threshold detection with SLO-based burn-rate alerts. This page is for anyone who needs to know how a metric becomes a notification; the individual rules are in the [alert catalog](alert-catalog.md). Start with [Alert lifecycle and runbook engineering](alert-lifecycle-and-runbooks.md) for signal contracts, validation levels, safe on-call decisions, and the rule-to-runbook audit method.

## Why it exists

Alerting has two layers because:

- Layer 1 catches **obvious failures** immediately (service down, error spike, disk full)
- Layer 2 catches **slow degradation** that burns error budget over time (slightly elevated latency, gradual error increase)
- Together they provide both **fast incident response** and **proactive SLO protection**

## How it works

### Full alerting pipeline

End-to-end view of how metrics become alerts, from ingestion through evaluation to notification and visibility.

```mermaid
flowchart TD
    subgraph ingestion ["1. Metrics Ingestion"]
        Apps["11 Go services + 2 workers"]
        Infra["Infra exporters<br/>(PostgreSQL, kube-state,<br/>cAdvisor, OTel Collector)"]
        OTEL["OTel Collector"]
        VMAgent["VMAgent<br/>(OTLP ingest + scraper)"]
        Apps -->|"OTLP push"| OTEL
        OTEL -->|"OTLP export"| VMAgent
        Infra -->|"ServiceMonitor<br/>PodMonitor scrape"| VMAgent
    end

    subgraph storage ["2. Storage"]
        VMSingle["VMSingle :8428<br/>(metrics storage)"]
        VMAgent -->|"remoteWrite<br/>/api/v1/write"| VMSingle
    end

    subgraph rules ["3. Alert Rule Definitions"]
        PR["PrometheusRule<br/>(microservices, postgres,<br/>backup alerts)"]
        PSL["PrometheusServiceLevel<br/>(SLO definitions)"]
        Burn["Burn-rate PrometheusRule<br/>(slo chart, slo-alerts.yaml)"]
        Sloth["Sloth Operator"]
        VMOp["VM Operator"]
        VMRule["VMRule<br/>(auto-converted)"]

        PSL --> Sloth
        Sloth -->|"recording-rule<br/>PrometheusRule"| VMOp
        Burn -->|auto-convert| VMOp
        PR -->|auto-convert| VMOp
        VMOp -->|creates| VMRule
    end

    subgraph evaluation ["4. Evaluation"]
        VMAlert["VMAlert :8080<br/>(evaluates every 15s)"]
        VMRule -->|selectAllByDefault| VMAlert
        VMSingle <-->|"datasource<br/>remoteRead/Write"| VMAlert
    end

    subgraph notification ["5. Notification Routing"]
        VMAM["VMAlertmanager :9093<br/>(group, deduplicate, silence, route)"]
        VMAlert -->|"POST /api/v2/alerts"| VMAM
    end

    subgraph destinations ["6. Alert Destinations"]
        Karma["Karma :8080<br/>(alert dashboard)"]
        Grafana["Grafana<br/>(Alerting tab, drill-down)"]
        Slack["Slack receivers<br/>configured · webhook pending"]
        PagerDuty["PagerDuty<br/>planned"]

        VMAM -->|"reads AM API"| Karma
        VMSingle -->|"vmalert.proxyURL"| Grafana
        VMAM -.->|"configured · delivery blocked"| Slack
        VMAM -.->|"planned"| PagerDuty
    end

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
    class Apps service;
    class OTEL collector;
    class VMAgent,VMSingle metric;
    class PR,PSL,Burn,VMRule data;
    class Sloth,VMOp,VMAlert,VMAM,Karma,Grafana platform;
    class Infra,Slack external;
    class PagerDuty planned;
```

### VictoriaMetrics vs Prometheus: terminology mapping

The platform uses the **VictoriaMetrics stack** instead of Prometheus. VM Operator auto-converts Prometheus CRDs, so you write standard Prometheus resources but they run on VM components.

| Prometheus Ecosystem | VictoriaMetrics Equivalent | What It Does | Deployed? |
|---|---|---|---|
| Prometheus server | **VMSingle** `:8428` | Stores metrics, exposes PromQL-compatible API | Yes |
| Prometheus scraper | **VMAgent** | Scrapes targets via ServiceMonitor/PodMonitor | Yes |
| Prometheus rule evaluator | **VMAlert** `:8080` | Evaluates alert and recording rules | Yes |
| Alertmanager | **VMAlertmanager** `:9093` | Groups, deduplicates, silences, and routes alerts | Yes |
| PrometheusRule CRD | **VMRule** (auto-converted) | Defines alert/recording rules; VM Operator converts PrometheusRule to VMRule automatically | Yes |
| PrometheusServiceLevel | (Sloth generates PrometheusRule) | SLO definitions; Sloth writes the recording rules as a PrometheusRule and VM Operator converts them | Yes |

**Why write PrometheusRule instead of VMRule?** Sloth Operator only generates `PrometheusRule` CRDs. VM Operator's `disable_prometheus_converter: false` setting auto-converts all Prometheus CRDs to VM equivalents. This gives compatibility with the broader ecosystem while running entirely on VictoriaMetrics.

### Architecture

```mermaid
flowchart TD
    subgraph layer1 ["Layer 1: Threshold Alerts"]
        PR1["PrometheusRule CRDs<br/>application + platform<br/>database + infrastructure"]
        T1["Symptom and cause alerts<br/>counts derived at runtime"]
    end

    subgraph layer2 ["Layer 2: SLO Burn-Rate Alerts"]
        PSL["PrometheusServiceLevel CRDs<br/>10 services x 2 HTTP SLOs<br/>+ inventory x 2 gRPC SLOs<br/>+ keycloak x 2 identity SLOs"]
        Sloth["Sloth Operator<br/>generates SLI recording rules"]
        T2["Burn-rate PrometheusRules<br/>slo chart + slo-alerts.yaml<br/>page + ticket severity"]
    end

    subgraph pipeline ["Alert Pipeline"]
        VMOp["VM Operator<br/>auto-converts PrometheusRule to VMRule"]
        VMAlert["VMAlert<br/>evaluates all rules every 15s"]
        VMAM["VMAlertmanager<br/>deduplication, routing, silencing"]
    end

    subgraph viz [Visibility]
        Grafana["Grafana Alerting UI<br/>read-only rules via vmalert.proxyURL"]
        Karma["Karma Dashboard<br/>reads VMAlertmanager API"]
    end

    PR1 --> VMOp
    PSL --> Sloth
    Sloth -->|"recording rules"| VMOp
    T2 -->|"PrometheusRule"| VMOp
    VMOp -->|"VMRule"| VMAlert
    VMAlert -->|"firing alerts"| VMAM
    VMAlert -->|"/api/v1/rules<br/>proxied by VMSingle"| Grafana
    VMAM -->|"AM API"| Karma

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
    class PR1,PSL,T2 data;
    class VMOp,Sloth,VMAlert,VMAM,Grafana,Karma platform;
    class T1 metric;
```

### Two-layer approach

#### Layer 1: threshold alerts (immediate detection)

Direct metric threshold checks. Fire immediately when a condition is met.

**Application alerts** (`microservices/alerts.yaml`, 21 alerts, 6 groups, OTLP push pipeline, RFC-0014 P3):

| Group | Alerts | Examples |
|-------|--------|----------|
| Availability | 4 | `MicroserviceDown`, `MicroserviceAllInstancesDown` (both D-4 heartbeat-absence), `KubeStateMetricsAbsent`, `OtelMetricsPipelineExportFailures` |
| Errors | 4 | `MicroserviceHighErrorRate`, `MicroserviceErrorRateCritical`, `MicroserviceNoSuccessfulRequests`, `GrpcServerHighErrorRate` |
| Latency | 4 | `MicroserviceHighLatencyP95`, `MicroserviceHighLatencyP99`, `MicroserviceLatencyCritical`, `GrpcServerHighLatencyP95` |
| Traffic | 2 | `MicroserviceNoTraffic`, `MicroserviceApdexCritical` |
| Runtime | 2 | `MicroserviceGoroutineLeak`, `MicroserviceHighMemoryUsage` |
| Database client | 5 | `DBClientQueryP95High`, `DBClientErrorRate`, `PgxPoolNearExhaustion`, `PgxPoolAcquireWaitHigh`, `PgxPoolConnectFailures` |

**Note:** The scrape-era **Saturation** group (`MicroserviceHighRequestsInFlight` / `…Critical`) retired with the cutover: otelgin emits no `http.server.active_requests`. The two GC-pause alerts retired too; their replacement `MicroserviceGCThrash` was removed on 2026-07-17 because it fired on healthy services. `MicroserviceDown`/`…AllInstancesDown` moved from `up{}` scrape liveness to a `go_goroutine_count` heartbeat-absence check (D-4).

**PostgreSQL alerts** (`prometheusrules/postgres/`): all CloudNativePG. Chart-aligned rules are deployed per cluster: `postgres/cnpg/` (`product-db` full set + operator-health singleton) and `postgres/cnpg-platform-db/` (`platform-db` full HA set). Hand-written files beside them cover backups, replication, deep signals, CDC and role membership. The [alert catalog](alert-catalog.md#postgresql-cloudnativepg) has the rows and the count.

**Recording rules** (`microservices/recording-rules.yaml`):

Pre-aggregated metrics for dashboard and alert performance (records live under
the `app:` prefix, with no `job` on the OTLP push path):

- `app:http_server_request_duration_seconds:rate5m` (per-service RPS)
- `app:http_server_request_duration_seconds:error_rate5m` (per-service 5xx rate)
- `app:http_server_request_duration_seconds:p95_5m` / `p99_5m` (latency percentiles)
- `app:http_server_request_duration_seconds:apdex5m` (Apdex score)
- `app_route:http_server_request_duration_seconds:rate5m` (per-endpoint breakdown)
- `app:rpc_server_call_duration_seconds:rate5m` / `:error_rate5m` / `:p95_5m` (gRPC east-west RED, new in RFC-0014)

**Note:** The scrape-era `job_app:request_in_flight:sum` in-flight record is **removed**: there is no OTel `http.server.active_requests` to aggregate.

#### Layer 2: SLO burn-rate alerts (error budget)

Multi-window multi-burn-rate methodology from Google SRE Workbook. **Sloth Operator** generates the SLI recording rules from `PrometheusServiceLevel` CRDs. The `slo` chart and `sloth/slo-alerts.yaml` emit the alerts that read them.

**Coverage**: 10 HTTP services x 2 SLOs (inventory opts out of the chart SLOs) + inventory x 2 gRPC SLOs + keycloak x 2 identity SLOs = 24 SLOs, 48 alerts

SLO targets and SLI definitions are owned by the SLO docs (rendered from the `slo`
Helm chart defaults). Both chart SLIs are **ratio-based** (no `up{job=...}` probe).
See [SLO Targets](../../reliability/slo/service-slos.md#slo-targets) for the canonical table. In
summary: Availability 99.5% (non-5xx ratio) and Latency 95.0% (requests < 500ms
ratio).

Each SLO generates 2 alerts:

| Alert | Windows (short/long) | Burn Rate | `severity` | Action |
|-------|--------|-----------|----------|--------|
| Page | 5m/1h **or** 30m/6h | 14.4x **or** 6x | `page` | Wake someone up |
| Ticket | 2h/1d **or** 6h/3d | 3x **or** 1x | `ticket` | Fix within business hours |

Every arm also needs **at least 10 events in its long window** (minimum-events
guard, 2026-09-30); see [slo-burn-rate-alerts.md](./slo-burn-rate-alerts.md#minimum-events-guard).

### Alert flow

```mermaid
sequenceDiagram
    participant Git as Git Repository
    participant Flux as Flux
    participant VMOp as VM Operator
    participant VMAlert as VMAlert
    participant VMAM as VMAlertmanager

    Git->>Flux: PrometheusRule CRD committed
    Flux->>VMOp: reconcile
    VMOp->>VMOp: auto-convert PrometheusRule → VMRule
    VMOp->>VMAlert: load VMRule
    VMAlert->>VMAlert: evaluate every 15s
    VMAlert-->>VMAM: fire alert (if condition met)
    VMAM-->>VMAM: deduplicate, route, silence
```

### Grafana visibility

**VMAlert** holds the rules; **VMSingle** proxies `/api/v1/rules` to VMAlert via `vmalert.proxyURL`. **Grafana > Alerting > Alert rules** lists them as **data source-managed (read-only)** through the `VictoriaMetrics (Prometheus)` datasource, which has type `prometheus` and `manageAlerts: true`. The default VictoriaMetrics plugin datasource serves queries, not that list.

See [Grafana Alerting and datasource types](../grafana/datasources.md#grafana-alerting-and-datasource-types) for details and alternatives (VMAlert UI, Karma, `kubectl`).

## On this platform

### Current state

- Stages 1-4 are operational. On the 2026-09-10 local Kind audit, VMAlert
  loaded 307 alert rules: 62 burn-rate rules and 245 other deployed
  rules. The rule set has changed since. Re-derive at runtime; environment gates make a repository text count
  differ from the local cluster. See the [alert catalog](alert-catalog.md).
- Stage 5 (VMAlertmanager) routes by severity to `slack-default` (`#alerts`) and `slack-critical` (`#alerts-critical`), with `watchdog-null` for the Watchdog and inhibition rules to suppress cascades. Only `severity: critical` reaches `slack-critical`; the burn-rate alerts carry `severity: page` or `ticket`, so they go to `slack-default`. **Caveat:** `slack_api_url` is a committed placeholder webhook, valid in form but not delivering, so no notifications arrive until a real one is injected through OpenBAO.
- Stage 6: Grafana provides read-only rule visibility through the prometheus-type datasource and `vmalert.proxyURL`. **Karma** is the dedicated alert dashboard (reads VMAlertmanager API directly), but it is **scaled to 0 replicas** on the local cluster to keep the idle footprint down. Run `kubectl scale deploy/karma -n monitoring --replicas=1` before using it. Slack receivers are wired (webhook URL pending injection); PagerDuty is planned.

### Manifest locations

| Object | File |
|--------|------|
| Layer 1: application threshold alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/alerts.yaml) |
| Pre-aggregated recording rules | [`kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/recording-rules.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/recording-rules.yaml) |
| Layer 1: all-CNPG PrometheusRules, overview | [`kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/README.md`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/README.md) |
| Layer 1: `product-db` rules and the operator-health singleton | [`kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/cnpg/`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/cnpg/) |
| Layer 1: `platform-db` rules | [`kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/cnpg-platform-db/`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/cnpg-platform-db/) |
| Layer 1: backup alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/backup-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/backup-alerts.yaml) |
| Layer 1: node alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/node-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/node-alerts.yaml) |
| Layer 1: pod resource alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/pod-resources-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/pod-resources-alerts.yaml) |
| Layer 1: workload alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/workload-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/workload-alerts.yaml) |
| Layer 2: inventory and Keycloak SLOs and their burn-rate alerts | [`kubernetes/infra/configs/observability/sloth/`](repo:homelab/kubernetes/infra/configs/observability/sloth/) |
| VMAlert (rule evaluator) | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmalert.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmalert.yaml) |
| VMAlertmanager (notification router) | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmalertmanager.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmalertmanager.yaml) |
| Karma (raw K8s manifest) | [`kubernetes/infra/configs/observability/metrics/karma/`](repo:homelab/kubernetes/infra/configs/observability/metrics/karma/) |

**Layer 2 (SLO) definitions come from two places.** Each HTTP service's
`PrometheusServiceLevel` is rendered by the **`slo` Helm chart** (`slo-chart-oci`,
`ghcr.io/duynhlab`) from its `<service>-slo` HelmRelease, which the domain
ResourceSets emit. The inventory and Keycloak ones are hand-written in
`configs/observability/sloth/`. Sloth then generates the SLI recording rules from
those CRDs; the burn-rate alerts come from the chart's `<service>-slo-burn`
`PrometheusRule` and from `slo-alerts.yaml`. See [SLO System](../../reliability/slo/README.md).

**Note:** **Collection configs** (what is collected, as opposed to *what fires*) live
with the metrics docs: apps **push OTLP** (no ServiceMonitor); infra exporters
are **scraped** via `ServiceMonitor` / `PodMonitor`. See
[application metrics](../metrics/metrics-apps.md) and
[infrastructure metrics](../metrics/metrics-infra.md). This page and the
[Alert Catalog](./alert-catalog.md) are the source of truth for the alert and
recording rules those metrics feed.

### Alert dashboard: Karma

Karma is the dedicated alert dashboard, reading directly from VMAlertmanager's Alertmanager-compatible API.

**Why Karma:**

- Industry-standard Alertmanager dashboard used widely in production SRE teams
- Reads VMAlertmanager API natively (zero config on AM side)
- Silence management from the UI (create/expire silences for maintenance windows)
- Multi-instance aggregation (production HA Alertmanager support)
- Alert history visualization (24h trend blocks for incident review)

**Deployment:** Raw K8s manifest, listed under [Manifest locations](#manifest-locations).

**Configuration:** Single environment variable pointing to VMAlertmanager:

```text
ALERTMANAGER_URI=http://vmalertmanager-victoria-metrics.monitoring.svc:9093
```

For a detailed comparison of Karma against other alert dashboard tools (Alerta, UAR, Siren), see [Alert Dashboard Comparison](dashboard-comparison.md).

### Future roadmap

| Phase | Scope | Status |
|-------|-------|--------|
| Layer 1: Application alerts | 21 alerts (RED + gRPC + Golden Signals + DB client) | Implemented |
| Layer 1: PostgreSQL alerts | All CNPG: per-cluster sets for product-db and platform-db, plus DR, replication, backups and deep signals | Implemented |
| Layer 2: SLO alerts | 48 alerts (24 SLOs x 2 severities), minimum-events guard | Implemented |
| Alert dashboard | Karma reading VMAlertmanager API | Implemented |
| Layer 1: Database connection pool | PgDog pooler saturation alerts (`PgDogClientsWaiting`, `PgDogCheckoutTimeouts`, `PgDogPoolBanned`) | Implemented |
| Layer 1: Infrastructure | Node memory/disk/PID pressure, NotReady, unschedulable | Implemented (`kubernetes/node-alerts.yaml`) |
| Layer 1: Kubernetes | Pod OOM, CrashLoopBackOff, pending pods | Implemented (`kubernetes/pod-resources-alerts.yaml`, `workload-alerts.yaml`) |
| Integration | Slack routing in VMAlertmanager (severity-based receivers) | Wired (placeholder webhook: inject the real one via secret) |
| Integration | PagerDuty routing in VMAlertmanager | Planned |

## Limits

| Item | Limit |
|------|-------|
| Slack notifications | `slack_api_url` is a committed placeholder, so no notifications actually deliver until it is set. |
| PagerDuty routing | Planned. |
| Karma on the local cluster | Scaled to 0 replicas. |
| Burn-rate page alerts | They carry `severity: page`, which no Alertmanager route matches, so they go to `#alerts` rather than `#alerts-critical`. |

## Related

### On this site

- [Alert Catalog](./alert-catalog.md): every deployed alert (threshold rules + SLO burn-rate) by domain, with metric, impact, and coverage-gap analysis
- [Application metrics (RED)](../metrics/metrics-apps.md): the metrics these alerts fire on + the microservices OTLP push pipeline
- [Infrastructure metrics (USE)](../metrics/metrics-infra.md): the USE coverage these Kubernetes/Valkey alerts back
- [Alert Dashboard Comparison](dashboard-comparison.md): deep-dive tool comparison (Karma, Alerta, UAR, Siren, Grafana)
- [Microservices runbooks](../../runbooks/services/README.md): per-alert investigation + investigation workflows, threshold tuning, retired-alert context
- [SLO System](../../reliability/slo/README.md): Sloth Operator, SLO targets, error budgets
- [SLO Burn-Rate Alerts](./slo-burn-rate-alerts.md): burn-rate methodology details
- [SLO Fundamentals](../../reliability/slo/fundamentals.md): SLA/SLO/SLI/Error Budget primer
- [Grafana Datasources](../grafana/datasources.md): how read-only rules display works

### External references

- [Karma](https://github.com/prymitive/karma): the alert dashboard's project page.
