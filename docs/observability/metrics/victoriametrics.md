---
type: explanation
summary: "Explains how the VictoriaMetrics Operator runs the metrics stack, why two CRD sets are required, and what is deployed."
verified: "2026-12-29 homelab@3bf76ae5"
---

# VictoriaMetrics operator stack

This platform uses the **VictoriaMetrics Operator** to manage the metrics stack (and related VM CRs such as VLSingle) via Kubernetes CRDs. This page explains the architecture, the two CRD sets and the deployed components. The commands that check the stack, and the fixes for known errors, are in [Check the VictoriaMetrics operator stack](victoriametrics-checks.md).

## Why it exists

The operator stack replaces the previous `kube-prometheus-stack` (Prometheus server + Prometheus Operator) with a fully operator-managed setup that provides Prometheus API compatibility and one set of CRDs for metrics, logs and traces. Its resource use has not been compared with `kube-prometheus-stack` here.

## How it works

### Architecture

```mermaid
flowchart TD
    subgraph helmCharts ["Helm Charts (controllers)"]
        PromCRDs["prometheus-operator-crds<br/>Installs Prometheus CRDs only"]
        VMOp["victoria-metrics-operator<br/>Installs VM Operator + VM CRDs"]
    end

    subgraph promCRDs ["Prometheus CRDs (monitoring.coreos.com/v1)"]
        SM["ServiceMonitor"]
        PM["PodMonitor"]
        PR["PrometheusRule"]
    end

    subgraph thirdParty ["Third-party Charts / Manual"]
        Valkey["Valkey<br/>creates ServiceMonitor"]
        Sloth["Sloth<br/>creates PrometheusRule"]
        CNPG["CloudNativePG<br/>creates PodMonitor"]
        Manual["Your YAML files<br/>ServiceMonitors, PodMonitors,<br/>PrometheusRules"]
    end

    subgraph vmConverter ["VM Operator: Prometheus Converter"]
        Conv["Watches monitoring.coreos.com<br/>Auto-converts to VM equivalents"]
    end

    subgraph vmCRDs ["VM CRDs (operator.victoriametrics.com/v1beta1)"]
        VMSS["VMServiceScrape"]
        VMPS["VMPodScrape"]
        VMR["VMRule"]
    end

    subgraph vmRuntime ["VM Runtime Components"]
        VMAgent["VMAgent<br/>Scrapes metrics"]
        VMSingle["VMSingle<br/>Stores metrics"]
        VMAlert["VMAlert<br/>Evaluates rules"]
        VMAMgr["VMAlertmanager<br/>Routes alerts"]
        VLSingle["VLSingle<br/>logs — see logging/victorialogs.md"]
    end

    subgraph consumers ["Consumers"]
        Grafana["Grafana<br/>Dashboards + Queries"]
    end

    PromCRDs -->|registers| SM
    PromCRDs -->|registers| PM
    PromCRDs -->|registers| PR

    Valkey --> SM
    Sloth --> PR
    CNPG --> PM
    Manual --> SM
    Manual --> PM
    Manual --> PR

    SM --> Conv
    PM --> Conv
    PR --> Conv

    Conv --> VMSS
    Conv --> VMPS
    Conv --> VMR

    VMSS --> VMAgent
    VMPS --> VMAgent
    VMAgent -->|"remote write"| VMSingle
    VMR --> VMAlert
    VMAlert -->|queries| VMSingle
    VMAlert -->|notifies| VMAMgr

    VMSingle -->|"Prometheus API :8428"| Grafana

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef log fill:#d3f9d8,color:#111,stroke:#2f9e44;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    class PromCRDs,VMOp,Conv,Grafana platform;
    class SM,PM,PR,VMSS,VMPS,VMR data;
    class Valkey,Sloth,CNPG,Manual external;
    class VMAgent,VMSingle metric;
    class VMAlert,VMAMgr platform;
    class VLSingle log;
```

### Understanding the two CRD sets

This is the most important concept to understand. The cluster runs **two separate sets of CRDs** from two different organizations, and both are required.

#### Set 1: Prometheus CRDs (`monitoring.coreos.com/v1`)

**Installed by**: `prometheus-operator-crds` Helm chart (from `prometheus-community`)

**What it provides**: Only the CRD definitions (the "vocabulary" that Kubernetes understands). No operator, no Prometheus server, no running pods.

| CRD | Kind | Purpose |
|-----|------|---------|
| `servicemonitors.monitoring.coreos.com` | ServiceMonitor | Declares "scrape metrics from this Service" |
| `podmonitors.monitoring.coreos.com` | PodMonitor | Declares "scrape metrics from these Pods" |
| `prometheusrules.monitoring.coreos.com` | PrometheusRule | Declares alerting/recording rules |
| `probes.monitoring.coreos.com` | Probe | Declares blackbox probing targets |
| `scrapeconfigs.monitoring.coreos.com` | ScrapeConfig | Declares custom scrape configurations |
| `alertmanagerconfigs.monitoring.coreos.com` | AlertmanagerConfig | Declares alert routing configuration |

**Who creates resources using these CRDs**. The table shows the manual objects and two chart examples. Many other charts create their own monitors, such as kube-state-metrics, Vector, KEDA, Temporal and Kyverno:

| Resource | Creator |
|---|---|
| `ServiceMonitor/external-secrets` | Manual (platform team) |
| `ServiceMonitor/otel-collector` | Manual (platform team): the collector's self-metrics on `:8888` |
| `ServiceMonitor/envoy-gateway-controller` | Manual (platform team): control-plane metrics on the `metrics` port `:19001` |
| `PodMonitor/envoy-gateway-proxy` | Manual (platform team): data-plane `envoy_*` stats on `:19001` `/stats/prometheus` |
| `ServiceMonitor/kube-apiserver` | Manual (platform team) |
| `ServiceMonitor/kube-dns` | Manual (platform team): CoreDNS |
| `ServiceMonitor/keycloak` | Manual (platform team) |
| `PodMonitor/clickhouse-server` | Manual (platform team) |
| `PodMonitor/flux-system` | Manual (platform team): the Flux controllers |
| `PrometheusRule` (PostgreSQL, many) | Manual (platform team) |
| `PrometheusRule/postgres-backup-alerts` | Manual (platform team) |
| `ServiceMonitor` (valkey) | Valkey chart (`serviceMonitor.enabled: true`). Created at runtime by Helm chart |
| `PodMonitor` (CNPG per cluster) | Manual (platform team) |
| `PrometheusRule` (SLO rules) | Sloth Operator (from PrometheusServiceLevel). Created at runtime by Sloth |

**Why these CRDs are required**:
1. The pinned Valkey chart (1.1.1) has templates for `ServiceMonitor`, `PodMonitor` and `PrometheusRule` only, and none for the VictoriaMetrics CRDs.
2. The Sloth SLO operator (v0.16.0) generates `PrometheusRule` resources. Its one built-in Kubernetes transform writes that kind, and none writes `VMRule`.
3. Many other charts create these kinds, so keeping the CRDs lets them install unchanged.

#### Set 2: VictoriaMetrics CRDs (`operator.victoriametrics.com/v1beta1` and `v1`)

**Installed by**: `victoria-metrics-operator` Helm chart (from VictoriaMetrics OCI registry)

**What it provides**: CRD definitions AND a running operator that manages the lifecycle of all VM components.

| CRD | Kind | Purpose |
|-----|------|---------|
| `vmsingles.operator.victoriametrics.com` | VMSingle | Single-node metrics storage |
| `vmagents.operator.victoriametrics.com` | VMAgent | Metrics scraping agent |
| `vmalerts.operator.victoriametrics.com` | VMAlert | Alerting/recording rule evaluator |
| `vmalertmanagers.operator.victoriametrics.com` | VMAlertmanager | Alert notification router |
| `vmservicescrapes.operator.victoriametrics.com` | VMServiceScrape | VM-native version of ServiceMonitor |
| `vmpodscrapes.operator.victoriametrics.com` | VMPodScrape | VM-native version of PodMonitor |
| `vmnodescrapes.operator.victoriametrics.com` | VMNodeScrape | Scrapes node-level targets (kubelet / cAdvisor) |
| `vmrules.operator.victoriametrics.com` | VMRule | VM-native version of PrometheusRule |
| `vlsingles.operator.victoriametrics.com` | VLSingle | Single-node log storage (**apiVersion: `v1`**, not `v1beta1`) |
| `vtsingles.operator.victoriametrics.com` | VTSingle | Single-node trace storage (**apiVersion: `v1`**) |
| `vmclusters.operator.victoriametrics.com` | VMCluster | Distributed metrics storage (HA) |
| `vmauths.operator.victoriametrics.com` | VMAuth | Authentication/routing proxy |
| `vmusers.operator.victoriametrics.com` | VMUser | User access definitions |

**Who creates resources using these CRDs** (all manual):

| Resource | Purpose |
|---|---|
| `VMSingle/victoria-metrics` | Metrics storage |
| `VMAgent/victoria-metrics` | Metrics scraping |
| `VMAlert/victoria-metrics` | Rule evaluation |
| `VMAlertmanager/victoria-metrics` | Alert routing |
| `VLSingle/victoria-logs` | Log storage |
| `VTSingle/victoria-traces` | Trace storage |
| `VMNodeScrape/kubelet-{cadvisor,volume-stats}` | Kubelet cAdvisor + volume-stats scraping (2 CRs) |

**VLSingle** (log storage) uses the same Operator but is documented in [VictoriaLogs (logging)](../logging/victorialogs.md): ingest paths, [Vector](../logging/vector.md), endpoints, and troubleshooting are not duplicated here.

Additionally, the VM Operator **auto-creates** VM resources by converting Prometheus CRDs:

| Source (Prometheus CRD) | Auto-created (VM CRD) |
|-------------------------|-----------------------|
| `ServiceMonitor/otel-collector` | `VMServiceScrape/otel-collector` |
| `PodMonitor` (CNPG per cluster, e.g. `platform-db`) | `VMPodScrape` per resource |
| `PrometheusRule` under `postgres/cnpg/`, `cnpg-platform-db/` | Corresponding `VMRule` per resource |
| ...all other Prometheus resources | ...corresponding VM resources |

#### Auto-conversion flow

```mermaid
flowchart LR
    subgraph step1 ["Step 1: CRD Exists"]
        CRD["prometheus-operator-crds<br/>registers ServiceMonitor CRD<br/>in Kubernetes API"]
    end

    subgraph step2 ["Step 2: Resource Created"]
        SM["ServiceMonitor/otel-collector<br/>apiVersion: monitoring.coreos.com/v1<br/>created by your YAML"]
    end

    subgraph step3 ["Step 3: VM Operator Watches"]
        VMOp["VM Operator detects new<br/>ServiceMonitor and creates<br/>VMServiceScrape/otel-collector"]
    end

    subgraph step4 ["Step 4: VMAgent Reads"]
        VMAgent["VMAgent discovers<br/>VMServiceScrape/otel-collector<br/>and starts scraping"]
    end

    CRD --> SM
    SM --> VMOp
    VMOp --> VMAgent

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef log fill:#d3f9d8,color:#111,stroke:#2f9e44;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    class CRD,SM data;
    class VMOp platform;
    class VMAgent metric;
```

**Operator configuration** controlling this behavior (from the `victoria-metrics-operator` HelmRelease):

```yaml
operator:
  # Auto-convert Prometheus CRDs (ServiceMonitor -> VMServiceScrape, etc.)
  disable_prometheus_converter: false
  # Delete converted VM objects when the original Prometheus objects are deleted
  enable_converter_ownership: true
```

#### Why you cannot remove either set

| If you remove... | What breaks |
|------------------|-------------|
| Prometheus CRDs | Valkey chart fails (`no matches for kind "ServiceMonitor"`), Sloth fails, all your ServiceMonitor/PodMonitor/PrometheusRule YAML files fail to apply |
| VictoriaMetrics CRDs | VMSingle, VMAgent, VMAlert, VMAlertmanager, VLSingle all disappear. No metrics storage, no scraping, no alerting, no logs |

### Data flow

#### Metrics flow

```mermaid
flowchart LR
    subgraph sources ["Metric Sources"]
        Apps["Microservices<br/>OTLP push (RFC-0014)"]
        PG["PostgreSQL<br/>CNPG built-in :9187"]
        ESO["External Secrets<br/>/metrics"]
        OTelSvc["OTel Collector<br/>/metrics :8888"]
        OTelPipe["OTel Collector<br/>OTLP metrics pipeline"]
    end

    subgraph promCRD ["Prometheus CRDs (your YAML)"]
        PM1["PodMonitor<br/>CNPG per cluster"]
        SM2["ServiceMonitor<br/>otel-collector"]
    end

    subgraph autoConv ["VM Operator auto-converts"]
        VMPS1["VMPodScrape<br/>CNPG per cluster"]
        VMSS2["VMServiceScrape<br/>otel-collector"]
    end

    subgraph vmStack ["VM Stack"]
        VMAgent_f["VMAgent"]
        VMSingle_f["VMSingle<br/>:8428"]
    end

    subgraph viz ["Visualization"]
        Grafana_f["Grafana<br/>:3000"]
    end

    PM1 --> VMPS1
    SM2 --> VMSS2

    VMPS1 --> VMAgent_f
    VMSS2 --> VMAgent_f

    VMAgent_f -->|"remote write"| VMSingle_f
    VMSingle_f -->|"PromQL / MetricsQL"| Grafana_f

    Apps -->|"OTLP push"| OTelPipe
    OTelPipe -->|"OTLP export :8429"| VMAgent_f
    PG -->|scrape| VMAgent_f
    ESO -->|scrape| VMAgent_f
    OTelSvc -->|scrape| VMAgent_f

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef log fill:#d3f9d8,color:#111,stroke:#2f9e44;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    class Apps service;
    class PG,ESO,OTelSvc external;
    class OTelPipe collector;
    class PM1,SM2,VMPS1,VMSS2 data;
    class VMAgent_f,VMSingle_f metric;
    class Grafana_f platform;
```

#### Alerting flow

```mermaid
flowchart LR
    subgraph rules ["Rule Sources"]
        PR1["PrometheusRule<br/>postgres/* (all CNPG)"]
        PR2["PrometheusRule<br/>postgres-backup-alerts"]
        PR3["PrometheusRule<br/>microservices/alerts + recording-rules"]
        SlothPR["PrometheusRule<br/>SLO rules from Sloth"]
    end

    subgraph autoConv2 ["VM Operator auto-converts"]
        VMR1["VMRule<br/>postgres/* (all CNPG)"]
        VMR2["VMRule<br/>postgres-backup-alerts"]
        VMR3["VMRule<br/>microservices"]
        VMR4["VMRule<br/>SLO rules"]
    end

    subgraph eval ["Evaluation"]
        VMAlert_f["VMAlert<br/>evaluates every 15s"]
        VMSingle_f2["VMSingle<br/>datasource"]
    end

    subgraph notify ["Notification"]
        VMAMgr_f["VMAlertmanager<br/>routes alerts"]
    end

    PR1 --> VMR1
    PR2 --> VMR2
    PR3 --> VMR3
    SlothPR --> VMR4

    VMR1 --> VMAlert_f
    VMR2 --> VMAlert_f
    VMR3 --> VMAlert_f
    VMR4 --> VMAlert_f

    VMAlert_f <-->|"query metrics"| VMSingle_f2
    VMAlert_f -->|"firing alerts"| VMAMgr_f

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef log fill:#d3f9d8,color:#111,stroke:#2f9e44;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    class PR1,PR2,PR3,SlothPR,VMR1,VMR2,VMR3,VMR4 data;
    class VMSingle_f2 metric;
    class VMAlert_f,VMAMgr_f platform;
```

Log ingest and query paths: [VictoriaLogs (logging)](../logging/victorialogs.md).

## VMAuth / vmauth (planned)

**Status:** CRDs are installed by the VictoriaMetrics Operator Helm chart; the platform does **not** ship `VMAuth` or `VMUser` manifests yet. Planned for production external API access (see [Multi-environment strategy](#multi-environment-strategy)).

**vmauth** is an HTTP reverse proxy from the VictoriaMetrics ecosystem. It **authorizes**, **routes**, and **load-balances** requests to VMSingle, VMAgent, VMCluster, VictoriaLogs, or any HTTP backend.

| Property | Typical value |
|----------|----------------|
| Default listen port | `8427` (override with `-httpListenAddr`) |
| Config | `-auth.config=/path/to/auth/config.yml` |
| Reload | `SIGHUP`, `/-/reload` (protect with `-reloadAuthKey` in production) |

### Binary vs Operator CR

| Aspect | vmauth (process) | VMAuth + VMUser (Kubernetes CRs) |
|--------|------------------|----------------------------------|
| What it is | Single binary / container | CRs managed by VictoriaMetrics Operator |
| Config | YAML `auth.config` on disk or URL | Operator renders config from `VMAuth` + `VMUser` |
| Ingress | You wire Ingress to the Service yourself | Recommended: Ingress → **VMAuth** Service |
| When to use | VMs, bare metal, custom Helm | GitOps-first clusters (this platform) |

### Platform fit

- **Kind dev:** not deployed; Grafana datasources point at VMSingle/VLSingle ClusterIP directly.
- **Production (planned):** basic/bearer auth for external PromQL and remote-write; `url_map` routing to vminsert/vmselect when using **VMCluster** (Kind uses **VMSingle** today).
- **Skip in-cluster Grafana path:** adding VMAuth between Grafana and VMSingle only makes sense if you intentionally change datasource URLs (usually unnecessary for internal dev).

### auth.config (minimal example)

```yaml
unauthorized_user:
  url_prefix: "http://vmsingle-victoria-metrics.monitoring.svc:8428/"
```

Production: protect `/-/reload`, `/metrics`, `/flags`, `/debug/pprof`.

### VMAuth + VMUser on Kubernetes

1. **VMAuth** selects **VMUser** objects (selectors) and can define **Ingress** to expose vmauth.
2. **VMUser** defines credentials and **targetRefs** (`static` `url:` or **crd** reference to `VMSingle`, `VMAgent`, VMCluster sub-resources).
3. The operator generates Secrets and builds the vmauth configuration.

### Mapping to this platform

| Component | Role if VMAuth added later |
|-----------|----------------------------|
| VMSingle | PromQL `/api/v1/*` backend |
| VMAgent | Scrape UI `/targets`, remote-write paths |
| VLSingle | Logs HTTP API `:9428` |
| Grafana | Not replaced by VMAuth for in-cluster datasource URLs by default |
| Datasources | Point to in-cluster Services (e.g. `vmsingle-victoria-metrics:8428`) |

### Grafana vs VMAuth (two security layers)

| Layer | What it protects | This platform (typical) |
|-------|------------------|---------------------|
| **Grafana** (org roles, Teams, folders) | **Grafana UI**, dashboards, datasource access | [rbac-multi-team.md](../grafana/rbac-multi-team.md) |
| **VMAuth / vmauth** | **HTTP APIs** (PromQL, remote write, VictoriaLogs) outside the Grafana→ClusterIP path | Ingress or direct API clients (planned) |

[VMAuth does not fence the Grafana UI: the staff SSO from ADR-062 does](../grafana/rbac-multi-team.md).

### Access paths

```mermaid
flowchart LR
    subgraph current ["Current — in-cluster Grafana"]
        browser["Browser<br/>grafana.duynh.me via the edge"]
        grafana["Grafana pod"]
        vmSingleCur[("VMSingle ClusterIP")]
        browser --> grafana
        grafana -->|"datasource proxy"| vmSingleCur
    end

    subgraph planned ["Planned — external API client"]
        client["External client"]
        vmAuth["VMAuth :8427<br/>(planned)"]
        vmSinglePlanned[("VMSingle :8428")]
        client -.->|"planned: HTTPS + auth"| vmAuth
        vmAuth -.->|"planned: PromQL proxy"| vmSinglePlanned
    end

    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
    class browser,client external;
    class grafana platform;
    class vmSingleCur,vmSinglePlanned metric;
    class vmAuth planned;
```

- Grafana secures the **UI**; VMAuth secures **direct HTTP access** (scripts, other clusters, public Ingress).
- Point Grafana datasources at VMAuth only if you want unified audit/extra auth. For Kind dev, direct VMSingle is simpler.

## Multi-environment strategy

Only the Local column is deployed. The Staging and Production columns are a plan: they use the same CRD kinds with different values.

| Area | Local (Kind) | Staging | Production |
|---|---|---|---|
| **Metrics storage** | VMSingle (7d, 20Gi) | VMSingle (30d, 50Gi) | VMCluster (90d, 200Gi, HA) |
| **Scraping** | VMAgent (1 replica) | VMAgent (1 replica) | VMAgent (2 replicas) |
| **Alerting** | VMAlert + VMAlertmanager | VMAlert + VMAlertmanager | VMAlert + VMAlertmanager |
| **Access control** | None (local dev) | Basic | [VMAuth + VMUser](#vmauth--vmauth-planned) (RBAC + Ingress) |
| **Logs** | VLSingle (7d, 20Gi) | VLSingle (14d, 50Gi) | VLSingle (30d, 100Gi) |
| **Config method** | Kustomize base | Kustomize overlay | Kustomize overlay |

For production, `VMCluster` replaces `VMSingle` for horizontal scaling with separate `vminsert`, `vmselect`, and `vmstorage` components.

## On this platform

| Area | Deployed |
|---|---|
| Operator | `victoria-metrics-operator` (namespace `monitoring`) |
| Metrics | VMSingle `:8428`, VMAgent `:8429` |
| Alerting | VMAlert + VMAlertmanager |
| Traces | VTSingle. Operations: [VictoriaTraces](../tracing/victoriatraces.md) |
| Logs | VLSingle `:9428`. Operations: [VictoriaLogs](../logging/victorialogs.md) (not duplicated here) |
| Access control | None (Kind). [VMAuth planned](#vmauth--vmauth-planned) |
| Dual CRDs | `prometheus-operator-crds` + VM Operator auto-converter |

### File locations

| Object | File |
|---|---|
| OCI source for the VM Operator chart | [`kubernetes/clusters/local/sources/oci/victoria-metrics-operator-oci.yaml`](repo:homelab/kubernetes/clusters/local/sources/oci/victoria-metrics-operator-oci.yaml) |
| Helm repo for the Prometheus CRDs chart | [`kubernetes/clusters/local/sources/helm/prometheus-community.yaml`](repo:homelab/kubernetes/clusters/local/sources/helm/prometheus-community.yaml) |
| Flux Kustomization `controllers-local` (CRDs + operators) | [`kubernetes/clusters/local/controllers.yaml`](repo:homelab/kubernetes/clusters/local/controllers.yaml) |
| Kustomization that includes all metrics controllers | [`kubernetes/infra/controllers/metrics/kustomization.yaml`](repo:homelab/kubernetes/infra/controllers/metrics/kustomization.yaml) |
| HelmRelease `prometheus-operator-crds`: Prometheus CRDs only | [`kubernetes/infra/controllers/metrics/prometheus-operator-crds.yaml`](repo:homelab/kubernetes/infra/controllers/metrics/prometheus-operator-crds.yaml) |
| HelmRelease `victoria-metrics-operator`: VM Operator (depends on CRDs) | [`kubernetes/infra/controllers/metrics/victoria-metrics-operator.yaml`](repo:homelab/kubernetes/infra/controllers/metrics/victoria-metrics-operator.yaml) |
| HelmRelease: Grafana Operator | [`kubernetes/infra/controllers/metrics/grafana-operator.yaml`](repo:homelab/kubernetes/infra/controllers/metrics/grafana-operator.yaml) |
| HelmRelease: Kubernetes Metrics Server | [`kubernetes/infra/controllers/metrics/metrics-server.yaml`](repo:homelab/kubernetes/infra/controllers/metrics/metrics-server.yaml) |
| HelmRelease: Sloth SLO Operator | [`kubernetes/infra/controllers/metrics/sloth-operator.yaml`](repo:homelab/kubernetes/infra/controllers/metrics/sloth-operator.yaml) |
| Kustomization of the observability configs: `metrics/`, `logging/`, `tracing/`, `grafana/`, `sloth/` | [`kubernetes/infra/configs/observability/kustomization.yaml`](repo:homelab/kubernetes/infra/configs/observability/kustomization.yaml) |
| Kustomization that includes `victoriametrics/`, the monitors and the rules | [`kubernetes/infra/configs/observability/metrics/kustomization.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/kustomization.yaml) |
| Kustomization of the VM custom resources | [`kubernetes/infra/configs/observability/metrics/victoriametrics/kustomization.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/kustomization.yaml) |
| `VMSingle/victoria-metrics` (metrics storage) | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmsingle.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmsingle.yaml) |
| `VMAgent/victoria-metrics` (scraping) | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmagent.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmagent.yaml) |
| `VMAlert/victoria-metrics` (rule evaluation) | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmalert.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmalert.yaml) |
| `VMAlertmanager/victoria-metrics` (alert routing) | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmalertmanager.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmalertmanager.yaml) |
| `VMNodeScrape/kubelet-{cadvisor,volume-stats}` (kubelet cAdvisor) | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmnodescrape-kubelet.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmnodescrape-kubelet.yaml) |
| `VLSingle/victoria-logs` (log storage) | [`kubernetes/infra/configs/observability/logging/victorialogs/vlsingle.yaml`](repo:homelab/kubernetes/infra/configs/observability/logging/victorialogs/vlsingle.yaml) |
| `VTSingle/victoria-traces` (trace storage) | [`kubernetes/infra/configs/observability/tracing/victoriatraces/vtsingle.yaml`](repo:homelab/kubernetes/infra/configs/observability/tracing/victoriatraces/vtsingle.yaml) |
| Prometheus ServiceMonitor resources | [`kubernetes/infra/configs/observability/metrics/servicemonitors/`](repo:homelab/kubernetes/infra/configs/observability/metrics/servicemonitors/) |
| `ServiceMonitor/external-secrets` | [`kubernetes/infra/configs/observability/metrics/servicemonitors/external-secrets.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/servicemonitors/external-secrets.yaml) |
| `ServiceMonitor/otel-collector` | [`kubernetes/infra/configs/observability/metrics/servicemonitors/otel-collector.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/servicemonitors/otel-collector.yaml) |
| `ServiceMonitor/envoy-gateway-controller` | [`kubernetes/infra/configs/observability/metrics/servicemonitors/envoy-gateway-controller.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/servicemonitors/envoy-gateway-controller.yaml) |
| `ServiceMonitor/kube-apiserver` | [`kubernetes/infra/configs/observability/metrics/servicemonitors/kube-apiserver.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/servicemonitors/kube-apiserver.yaml) |
| `ServiceMonitor/kube-dns` | [`kubernetes/infra/configs/observability/metrics/servicemonitors/kube-dns.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/servicemonitors/kube-dns.yaml) |
| `ServiceMonitor/keycloak` | [`kubernetes/infra/configs/observability/metrics/servicemonitors/keycloak.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/servicemonitors/keycloak.yaml) |
| Prometheus PodMonitor resources | [`kubernetes/infra/configs/observability/metrics/podmonitors/`](repo:homelab/kubernetes/infra/configs/observability/metrics/podmonitors/) |
| `PodMonitor/envoy-gateway-proxy` | [`kubernetes/infra/configs/observability/metrics/podmonitors/envoy-gateway-proxy.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/podmonitors/envoy-gateway-proxy.yaml) |
| `PodMonitor/clickhouse-server` | [`kubernetes/infra/configs/observability/metrics/podmonitors/clickhouse-server.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/podmonitors/clickhouse-server.yaml) |
| `PodMonitor/flux-system` | [`kubernetes/infra/configs/observability/metrics/podmonitors/podmonitor-flux-system.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/podmonitors/podmonitor-flux-system.yaml) |
| Prometheus PrometheusRule resources | [`kubernetes/infra/configs/observability/metrics/prometheusrules/`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/) |
| `PrometheusRule` (PostgreSQL, many) | [`kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/) (`cnpg/`, `cnpg-platform-db/`) |
| `PrometheusRule/postgres-backup-alerts` | [`kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/backup-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/postgres/backup-alerts.yaml) |
| `PodMonitor` (CNPG per cluster) | [`kubernetes/infra/configs/databases/clusters/platform-db/monitoring/podmonitor.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/monitoring/podmonitor.yaml), [`kubernetes/infra/configs/databases/clusters/product-db/monitoring/podmonitor.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/monitoring/podmonitor.yaml), [`kubernetes/infra/configs/databases/clusters/product-db-replica/monitoring/podmonitor.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db-replica/monitoring/podmonitor.yaml) |
| Grafana | [`kubernetes/infra/configs/observability/grafana/grafana.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/grafana.yaml) |
| Grafana datasources | `kubernetes/infra/configs/observability/grafana/datasource-*.yaml` |
| Per-database PodMonitors | `kubernetes/infra/configs/databases/clusters/*/monitoring/` |
| Grafana metrics datasource: VM plugin → VMSingle `:8428` | [`kubernetes/infra/configs/observability/grafana/datasource-victoriametrics.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victoriametrics.yaml) |
| GrafanaDashboard CRDs + JSON | [`kubernetes/infra/configs/observability/grafana/dashboards/`](repo:homelab/kubernetes/infra/configs/observability/grafana/dashboards/) |

### prometheus-operator-crds

| Property | Value |
|----------|-------|
| Chart | `prometheus-community/prometheus-operator-crds` |
| Namespace | monitoring |
| What it installs | Prometheus CRD definitions only (no operator, no pods) |
| Depends on | Nothing (deployed first) |

### victoria-metrics-operator

| Property | Value |
|----------|-------|
| Chart | `oci://ghcr.io/victoriametrics/helm-charts/victoria-metrics-operator` |
| Namespace | monitoring |
| What it installs | VM Operator pod + VM CRD definitions |
| Depends on | `prometheus-operator-crds` (needs Prometheus CRDs to enable auto-conversion) |

Key configuration:

```yaml
operator:
  disable_prometheus_converter: false    # Enable auto-conversion
  enable_converter_ownership: true       # Cleanup converted objects on deletion
admissionWebhooks:
  enabled: false                         # Disabled for local dev simplicity
```

### VMSingle (metrics storage)

| Property | Value |
|----------|-------|
| CRD | `operator.victoriametrics.com/v1beta1 / VMSingle` |
| Service | `vmsingle-victoria-metrics.monitoring.svc:8428` |
| VMUI | `http://vmsingle-victoria-metrics.monitoring.svc:8428/vmui` |
| Prometheus API | `http://vmsingle-victoria-metrics.monitoring.svc:8428/api/v1/query` |
| Write API | `http://vmsingle-victoria-metrics.monitoring.svc:8428/api/v1/write` |

Configuration:

```yaml
spec:
  retentionPeriod: "7d"
  removePvcAfterDelete: true
  port: "8428"
  storage:
    accessModes: [ReadWriteOnce]
    resources:
      requests:
        storage: 20Gi
  resources:
    requests: { cpu: 200m, memory: 512Mi }
    limits:   { cpu: 1000m, memory: 1Gi }
  extraArgs:
    dedup.minScrapeInterval: "15s"
    vmalert.proxyURL: "http://vmalert-victoria-metrics.monitoring.svc:8080"
```

VMSingle is fully Prometheus API compatible. Grafana, PromQL, and any tool that queries Prometheus can query VMSingle without changes. VictoriaMetrics also supports MetricsQL, a superset of PromQL with additional functions.

### VMAgent (scraping)

| Property | Value |
|----------|-------|
| CRD | `operator.victoriametrics.com/v1beta1 / VMAgent` |
| Service | `vmagent-victoria-metrics.monitoring.svc:8429` |
| Targets UI | `http://vmagent-victoria-metrics.monitoring.svc:8429/targets` |

Configuration:

```yaml
spec:
  selectAllByDefault: true    # Discover scrape targets in ALL namespaces
  remoteWrite:
    - url: "http://vmsingle-victoria-metrics.monitoring.svc:8428/api/v1/write"
  resources:
    requests: { cpu: 50m, memory: 128Mi }
    limits:   { memory: 768Mi }
  inlineRelabelConfig:          # OTLP series: service_name → app, k8s_namespace_name → namespace
    - { action: replace, source_labels: [service_name], regex: "(.+)", target_label: app }
    - { action: replace, source_labels: [namespace, k8s_namespace_name], regex: ";(.+)", target_label: namespace }
  extraArgs:                    # the OTLP naming and label rules; the manifest has the full list
    opentelemetry.usePrometheusNaming: "true"
    opentelemetry.promoteAllResourceAttributes: "false"
```

VMAgent reads `VMServiceScrape` and `VMPodScrape` resources (including those auto-converted from Prometheus CRDs) and scrapes the targets. `selectAllByDefault: true` means it watches all namespaces without requiring specific label selectors.

### VMAlert (rule evaluation)

| Property | Value |
|----------|-------|
| CRD | `operator.victoriametrics.com/v1beta1 / VMAlert` |
| Service | `vmalert-victoria-metrics.monitoring.svc:8080` |
| Rules UI | `http://vmalert-victoria-metrics.monitoring.svc:8080/vmalert/groups` |

Configuration:

```yaml
spec:
  selectAllByDefault: true
  evaluationInterval: "15s"
  datasource:
    url: "http://vmsingle-victoria-metrics.monitoring.svc:8428"
  remoteWrite:
    url: "http://vmsingle-victoria-metrics.monitoring.svc:8428"
  remoteRead:
    url: "http://vmsingle-victoria-metrics.monitoring.svc:8428"
  notifier:
    url: "http://vmalertmanager-victoria-metrics.monitoring.svc:9093"
```

VMAlert reads `VMRule` resources (including those auto-converted from `PrometheusRule`) and evaluates them against VMSingle. This means:

- PostgreSQL alerts (`prometheusrules/postgres/`: `cnpg/`, `cnpg-platform-db/`, `backup-alerts.yaml`)
- Sloth-generated SLO rules

All continue to work without any changes to the original `PrometheusRule` YAML files.

### VMAlertmanager (alert routing)

| Property | Value |
|----------|-------|
| CRD | `operator.victoriametrics.com/v1beta1 / VMAlertmanager` |
| Service | `vmalertmanager-victoria-metrics.monitoring.svc:9093` |

Configuration:

```yaml
spec:
  selectAllByDefault: true
  replicaCount: 1
  configRawYaml: |
    global:
      resolve_timeout: 5m
      # Local/dev placeholder — a syntactically valid (non-delivering) webhook so
      # the config loads. The real webhook is injected out-of-band into OpenBAO.
      slack_api_url: 'https://hooks.slack.com/services/T00000000/B00000000/devLocalPlaceholderXXXXXXXX'
    route:
      group_by: ['alertname', 'namespace']
      group_wait: 30s
      group_interval: 5m
      repeat_interval: 4h
      receiver: 'slack-default'
      routes:
        - receiver: 'slack-critical'
          matchers: [severity=~"critical|page"]
          continue: true
        - receiver: 'watchdog-null'
          matchers: [alertname="Watchdog"]
    inhibit_rules:
      - source_matchers: [severity="critical"]
        target_matchers: [severity="warning"]
        equal: ['alertname', 'namespace']
      - source_matchers: [alertname="KubeNodeNotReady"]
        target_matchers: [severity=~"warning|critical"]
        equal: ['node']
      - source_matchers: [alertname="VMServiceDown"]
        target_matchers: [severity="warning"]
        equal: ['job']
      - source_matchers: [alertname=~"CheckoutAvailabilityErrors|CheckoutAvailabilityUnknownSKU"]
        target_matchers: [sloth_severity="page", sloth_slo="availability"]
        equal: ['service']
    receivers:
      - name: 'slack-default'     # → #alerts
        slack_configs: [{ channel: '#alerts', send_resolved: true }]
      - name: 'slack-critical'    # → #alerts-critical
        slack_configs: [{ channel: '#alerts-critical', send_resolved: true }]
      - name: 'watchdog-null'     # black-hole for the always-firing Watchdog
```

Slack **is** wired: a default route to `#alerts`, a `continue: true` branch that also
sends `critical` and `page` alerts to `#alerts-critical`, and a null receiver that
swallows the always-firing `Watchdog`. Three `inhibit_rules` suppress
noise once a related critical fires. The fourth holds back the checkout availability
SLO page while an alert that names the cause is firing. The `slack_api_url` committed here is a
non-delivering **dev placeholder**; the real webhook is injected out-of-band into
OpenBAO (never committed to the public platform repository).

### Flux deployment order

The dependency chain ensures components are installed in the correct order:

```mermaid
flowchart TD
    subgraph controllers ["controllers-local (Flux Kustomization)"]
        PromCRDs["prometheus-operator-crds"]
        VMOp["victoria-metrics-operator"]
        GrafanaOp["grafana-operator"]
        Sloth["sloth"]
        Vector["vector"]
    end

    subgraph tracing ["tracing-local (Flux Kustomization)"]
        OTel["opentelemetry-collector"]
    end

    subgraph monitoring ["monitoring-local (Flux Kustomization)"]
        VMSingle_k["VMSingle"]
        VMAgent_k["VMAgent"]
        VMAlert_k["VMAlert"]
        VMAMgr_k["VMAlertmanager"]
        VLSingle_k["VLSingle"]
        SMs["ServiceMonitors"]
        PMs["PodMonitors"]
        PRs["PrometheusRules"]
        GrafanaCR["Grafana + Datasources"]
    end

    PromCRDs -->|"dependsOn"| VMOp
    VMOp -->|"dependsOn"| Sloth
    VMOp -->|"dependsOn"| OTel
    VMOp -->|"dependsOn"| Vector
    controllers -->|"dependsOn"| monitoring

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef log fill:#d3f9d8,color:#111,stroke:#2f9e44;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
    class PromCRDs,VMOp,GrafanaOp,Sloth,OTel platform;
    class Vector,VLSingle_k log;
    class VMSingle_k,VMAgent_k metric;
    class VMAlert_k,VMAMgr_k platform;
    class SMs,PMs,PRs data;
    class GrafanaCR platform;
```

**controllers-local** deploys the operators. It sets `wait: true`, so it is Ready only when every object it applies is ready, these HelmReleases included. Flux ignores a `healthChecks` list when `wait` is on, so the list in the manifest has no effect.

**monitoring-local** deploys configs (VMSingle, VMAgent, ServiceMonitors, Grafana, etc.) only after `controllers-local` is fully healthy.

**HelmRelease `dependsOn` chain**:

| HelmRelease | Depends on | Why |
|-------------|------------|-----|
| `prometheus-operator-crds` | Nothing | Must install CRDs first |
| `victoria-metrics-operator` | `prometheus-operator-crds` | Needs Prometheus CRDs to enable auto-conversion |
| `sloth` | `victoria-metrics-operator`, `grafana-operator` | Creates PrometheusRules that need CRDs registered |
| `opentelemetry-collector` | `victoria-metrics-operator`, `grafana-operator` | Monitoring namespace dependency |
| `vector` | `victoria-metrics-operator` | Ships logs to VLSingle |

### Grafana integration

The Grafana metrics datasource uses the **VictoriaMetrics plugin** (`victoriametrics-metrics-datasource`) and points to VMSingle:

```yaml
spec:
  datasource:
    name: VictoriaMetrics
    type: victoriametrics-metrics-datasource
    uid: victoriametrics
    url: http://vmsingle-victoria-metrics.monitoring.svc:8428
```

Key points:

- VMSingle exposes a Prometheus-compatible HTTP API; the plugin adds MetricsQL and VMUI integration from Grafana.
- Dashboards may still use the variable name `DS_PROMETHEUS` mapped to this datasource in `GrafanaDashboard` CRDs.
- PromQL-compatible queries work; MetricsQL extensions are available. See [Grafana datasources](../grafana/datasources.md).

## Related

### On this site

- [Check the VictoriaMetrics operator stack](victoriametrics-checks.md): commands, UI addresses and troubleshooting.
- [VictoriaLogs (logging)](../logging/victorialogs.md): VLSingle ingest contracts (not duplicated here).
- [Vector](../logging/vector.md) and the [LogsQL guide](../logging/logsql-guide.md) (not duplicated here).
- [Grafana multi-team RBAC](../grafana/rbac-multi-team.md)

### External references

- [vmauth](https://docs.victoriametrics.com/victoriametrics/vmauth/)
- [vmauth use cases](https://docs.victoriametrics.com/victoriametrics/vmauth/#use-cases)
- [vmauth security](https://docs.victoriametrics.com/victoriametrics/vmauth/#security)
- [Operator auth](https://docs.victoriametrics.com/operator/auth/)
- [VMAuth CRD](https://docs.victoriametrics.com/operator/resources/vmauth/)
- [VMUser CRD](https://docs.victoriametrics.com/operator/resources/vmuser/)
- [VictoriaMetrics Operator Documentation](https://docs.victoriametrics.com/operator/)
- [VM Operator Quick Start](https://docs.victoriametrics.com/operator/quick-start/)
- [VM Operator Resources (all CRDs)](https://docs.victoriametrics.com/operator/resources/)
- [Prometheus Migration Guide](https://docs.victoriametrics.com/operator/integrations/prometheus/)
- [VictoriaMetrics Helm Charts](https://docs.victoriametrics.com/helm/)
- [VMSingle Documentation](https://docs.victoriametrics.com/operator/resources/vmsingle/)
- [VMAgent Documentation](https://docs.victoriametrics.com/operator/resources/vmagent/)
- [VMAlert Documentation](https://docs.victoriametrics.com/operator/resources/vmalert/)
- [VMAlertmanager Documentation](https://docs.victoriametrics.com/operator/resources/vmalertmanager/)
- [VLSingle Documentation](https://docs.victoriametrics.com/operator/resources/vlsingle/)
- [MetricsQL (PromQL superset)](https://docs.victoriametrics.com/metricsql/)
- [LogsQL (VictoriaLogs query language)](https://docs.victoriametrics.com/victorialogs/logsql/)
