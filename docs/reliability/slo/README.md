---
type: explanation
summary: "Sloth turns service objectives into recording rules and burn-rate alerts for the platform."
verified: ""
---

# SLOs

The SLO (Service Level Objective) system provides automated monitoring and alerting for all microservices using Sloth **v0.16.0**, following Google SRE best practices with multi-window multi-burn-rate alerts. This page explains how the rules are generated and evaluated. The targets and queries of each service are in the [Service SLO reference](./service-slos.md).

## How it works

Most `PrometheusServiceLevel` manifests are not in the platform repository, and that surprises everyone once. The **external `slo` chart**
(`duynhlab/helm-charts/charts/slo`)
renders one per service from a `<service>-slo` HelmRelease, which the five
domain ResourceSets emit for every service they template. So
`grep -r PrometheusServiceLevel` in homelab finds only the two hand-written
ones (inventory, Keycloak) while the cluster has eleven. To see the real specs,
read them from the cluster: `kubectl get psl -A`.

**Monitoring features**
- Automated SLO generation via the `slo` Helm chart (one `<service>-slo` HelmRelease per service)
- Kubernetes-native using PrometheusServiceLevel CRDs
- Automatic PrometheusRule generation via Sloth Operator
- Multi-window multi-burn-rate alerts (Google SRE pattern)
- Error budget tracking
- Grafana dashboards (auto-deployed)
- **Built-in Sloth Web UI** at [http://slo.duynh.me](http://slo.duynh.me): service/SLO browser, live SLI charts, burn-rate views, alert state filtering (new in v0.16.0)
- **K8s transformer plugins**: Sloth now renders the prometheus-operator `PrometheusRule` via a dynamic `unstructured` transformer plugin (`sloth.dev/k8stransform/prom-operator-prometheus-rule/v1`), and one SLO can emit multiple K8s objects (new in v0.16.0)

### Architecture

Full metrics and alerting topology (converter, VMAgent, VMSingle, VMAlert): see **[VictoriaMetrics Operator stack](../../observability/metrics/victoriametrics.md)**.

```mermaid
flowchart TD
    subgraph helmChart ["slo Helm chart"]
        HR["HelmRelease &lt;service&gt;-slo<br/>(domain ResourceSets)"] -->|render| PSL["PrometheusServiceLevel<br/>9 services x 2 HTTP SLOs<br/>ns: monitoring"]
        HR -->|render| BURN["PrometheusRule &lt;service&gt;-slo-burn<br/>burn-rate alerts, minEvents guard"]
    end

    subgraph handWritten ["homelab manifests (Kustomize)"]
        GRPC["PrometheusServiceLevel<br/>inventory-grpc + keycloak-login<br/>2 SLOs each, ns: monitoring"]
    end

    PSL -->|watch| Sloth["Sloth Operator v0.16.0"]
    GRPC -->|watch| Sloth
    Sloth -->|generate via<br/>k8s transformer plugin| PR["PrometheusRules<br/>(recording + alerting)"]
    PR -->|convert| VMR["VMRule"]
    BURN -->|convert| VMR
    VMR --> VMA["VMAlert"]
    VMA -->|queries| VMS["VMSingle"]
    VMA -->|notifies| VMAM["VMAlertmanager"]
    VMS -->|Prometheus-compatible API| Grafana["Grafana Dashboards"]
    VMS -->|Prometheus-compatible API| SlothUI["Sloth Web UI<br/>slo.duynh.me"]

    App["Service SDK<br/>(OTLP push)"] --> OC["otel-collector"]
    OC --> VMAgent["VMAgent<br/>(OTLP ingest + relabel)"]
    VMAgent -->|remote write| VMS
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class App service;
    class OC collector;
    class PSL,GRPC,PR,VMR,BURN data;
    class VMS,VMAgent metric;
    class HR,Sloth,VMA,VMAM,Grafana,SlothUI platform;
```

1. Each domain ResourceSet emits a `<service>-slo` HelmRelease next to the
   service's workload HelmRelease (not written per service by hand; a gRPC-only
   service opts out with `slo_disabled`)
2. The `slo` Helm chart renders a `PrometheusServiceLevel` CRD **into the
   `monitoring` namespace**, plus a `PrometheusRule` of burn-rate alerts. That namespace is load-bearing: the Sloth
   controller runs with `values.sloth.namespace: "monitoring"`, so a
   `PrometheusServiceLevel` anywhere else is **silently ignored**: no error
   event, no rules, no SLO. inventory's gRPC SLOs are hand-written into the same
   namespace for that reason
3. Sloth Operator watches the CRD and generates PrometheusRules
4. The VictoriaMetrics Operator converts those rules to VMRules; VMAlert evaluates PromQL-compatible rules against VMSingle, tracks error budgets, and sends alerts to VMAlertmanager
5. The 11 Go services and 2 workers push metrics via OTLP (SDK → otel-collector → VMAgent OTLP ingest); VMAgent relabels the OTLP resource attributes (`service_name`→`app`, `k8s_namespace_name`→`namespace`) and remote-writes to VMSingle. There is no `/metrics` scrape for the app services anymore: VMAgent's ServiceMonitor/VMServiceScrape path now covers only infra exporters (postgres, kube-state, cAdvisor, etc.)
6. The standalone **Sloth UI** Deployment (separate from the controller) reads SLI/error-budget series back from VMSingle to render its dashboards

## Sloth Web UI (v0.16.0)

The `sloth server` sub-command ships a built-in read-only web UI. We run it as a separate Deployment in `monitoring` (the upstream Helm chart only deploys the controller) and expose it through the edge (HTTPRoute).

**URL**: [http://slo.duynh.me](http://slo.duynh.me)

Features:

- Service listing + free-text search
- SLO listing: filter by service, by alert firing, by burn-rate-over-budget, by budget consumed in period
- SLO detail page: current stats, alert state, SLI ratio chart, error-budget burn-in-period chart
- Grouped SLO support (labels)
- Sortable service list (name / alert status)

**Backend**: queries the same VMSingle (`http://vmsingle-victoria-metrics.monitoring.svc:8428`) as VMAlert and Grafana. VictoriaMetrics' Prometheus-compatible API is fully supported. The UI itself is stateless and can restart safely.

The UI image tag is pinned alongside the controller HelmRelease. Update both together. The Deployment ships at **0 replicas**: SLO rules are generated by the controller and read in Grafana, so the UI is optional browsing. Scale it to 1 (`kubectl scale deploy/sloth-ui -n monitoring --replicas=1`) when you want the interactive view.

**Local DNS**: add `127.0.0.1 slo.duynh.me` to `/etc/hosts` (see the main README access points in [Manifests](#manifests)).

## Grafana dashboards

Auto-deployed via Grafana Operator:

- **Sloth SLO Overview** (ID: 14643): high-level summary of all SLOs
- **Sloth SLO Detailed** (ID: 14348): per-service SLO metrics and error budgets

Access: http://grafana.duynh.me (folder: SLO).

The Grafana dashboards and the Sloth UI are complementary: Grafana for long-form, customizable panels and cross-stack correlation; Sloth UI for the canonical SLO/error-budget view straight from upstream.

## On this platform

### Manifests

The two hand-written objectives are the only `PrometheusServiceLevel` objects in the platform repository.

| Object | File |
|---|---|
| Sloth UI Deployment, Service and PodMonitor | [`kubernetes/infra/configs/observability/sloth/sloth-ui.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/sloth-ui.yaml) |
| main README access points | [`README.md`](repo:homelab/README.md#local-access) |
| Inventory gRPC objectives | [`kubernetes/infra/configs/observability/sloth/inventory-grpc-slo.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/inventory-grpc-slo.yaml) |
| Keycloak login objectives | [`kubernetes/infra/configs/observability/sloth/keycloak-login-slo.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/keycloak-login-slo.yaml) |
| Sloth Operator (controller) | [`kubernetes/infra/controllers/metrics/sloth-operator.yaml`](repo:homelab/kubernetes/infra/controllers/metrics/sloth-operator.yaml) |
| Sloth UI HTTPRoute (`slo.duynh.me`) | [`kubernetes/infra/configs/envoy-gateway/routes/monitoring.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/monitoring.yaml) |
| OTLP metrics pipeline (app services push, no scrape) | [`kubernetes/infra/controllers/tracing/otel-collector/otel-collector.yaml`](repo:homelab/kubernetes/infra/controllers/tracing/otel-collector/otel-collector.yaml) |

- SLO chart: [`duynhlab/helm-charts/charts/slo`](https://github.com/duynhlab/helm-charts/tree/main/charts/slo) (`PrometheusServiceLevel` + burn-rate `PrometheusRule`)

## Related

### On this site

- **[Service SLO reference](./service-slos.md)**: Targets, SLI queries and the service list
- **[Fundamentals](./fundamentals.md)**: SLA / SLO / SLI / Error Budget / Burn Rate primer (read this first)
- **[Getting Started](./getting-started.md)**: Enable SLOs for a service
- **[Burn-Rate Alerts](../../observability/alerting/slo-burn-rate-alerts.md)**: Multi-window multi-burn-rate alert configuration (lives under `alerting/`)
- **[Error Budget Policy](./error-budget-policy.md)**: Budget management guidelines
- **[Annotation-Driven Controller](./annotation-driven-slo-controller.md)**: Future approach for large-scale SLO automation

### External references

- [Sloth Documentation](https://sloth.dev/)
- [Sloth v0.16.0 release notes](https://github.com/slok/sloth/releases/tag/v0.16.0): Web UI + K8s transformer plugins
- [Sloth `server` command source](https://github.com/slok/sloth/blob/main/cmd/sloth/commands/server.go): all CLI flags for the UI (Prometheus address, basic auth, mTLS, custom headers, cache refresh)
- [Google SRE Book: SLOs](https://sre.google/sre-book/service-level-objectives/)
- [Google SRE Workbook: Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/)
