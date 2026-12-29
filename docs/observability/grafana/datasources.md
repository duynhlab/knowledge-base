---
type: explanation
summary: "Grafana queries metrics stored in VMSingle through the VictoriaMetrics plugin and two prometheus-type datasources."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Grafana metrics datasource: VictoriaMetrics plugin

Metrics are stored in **VMSingle** (`:8428`). Grafana uses the **VictoriaMetrics Grafana plugin** (`victoriametrics-metrics-datasource`) as its **default** metrics datasource: PromQL-compatible queries and **MetricsQL** extensions. Two datasources of `type: prometheus` point at the same backend. The dashboard variables that select it are in [Variables](variables.md), and alerting itself is in [Alerting strategy](../alerting/README.md).

## Why it exists

The plugin gives one default metrics datasource with native MetricsQL and the VM workflow. Some consumers need the type `prometheus` instead, so GitOps applies two more definitions of the same VMSingle URL. Metrics are stored once and rules are evaluated once.

| Datasource | UID | Type | Who needs it |
|---|---|---|---|
| VictoriaMetrics | `victoriametrics` | `victoriametrics-metrics-datasource` | Explore, the default for panels, boards mapped through `inputName` |
| VictoriaMetrics (Prometheus) | `victoriametrics-prometheus` | `prometheus` | Upstream boards whose datasource variable has `query: prometheus`; the Alerting rule list (`manageAlerts: true`) |
| Prometheus | `prometheus` | `prometheus` | The dashboards as code, which name the uid `prometheus` literally (`manageAlerts: false`) |

## How it works

### Architecture

```mermaid
flowchart TD
    subgraph k8s [Kubernetes Cluster]
        PrometheusRule["PrometheusRule CRDs"]
        VMOperator["VM Operator"]
        VMAlert["VMAlert :8080"]
        VMSingle["VMSingle :8428"]
        VMAlertmanager["VMAlertmanager :9093"]
    end

    subgraph grafana [Grafana :3000]
        DSVM["Datasource: VictoriaMetrics<br/>type: victoriametrics-metrics-datasource<br/>isDefault: true"]
        DSPROM["Datasources: VictoriaMetrics (Prometheus)<br/>and Prometheus<br/>type: prometheus"]
        Rules["Alerting: rule list"]
        Dashboards["Dashboards"]
        Explore["Explore"]
    end

    PrometheusRule --> VMOperator
    VMOperator --> VMAlert
    VMAlert --> VMAlertmanager
    VMAlert --> VMSingle

    VMSingle --> DSVM
    VMSingle --> DSPROM
    DSPROM --> Dashboards
    DSPROM --> Rules
    DSVM --> Dashboards
    DSVM --> Explore

    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    class PrometheusRule data;

    class VMSingle metric;
    class VMAlert,VMOperator,VMAlertmanager,DSVM,DSPROM,Rules,Dashboards,Explore platform;
```

### Grafana Alerting and datasource types

#### What “read-only” rules are

In **Alerting → Alert rules**, Grafana can show:

| Kind | Stored in | On this platform |
|------|-----------|--------------|
| **Grafana-managed** | Grafana database | Not used for platform alerts |
| **Data source–managed (read-only)** | External system; Grafana only **displays** them | Yes. Rules come from **VMAlert** (fed by `PrometheusRule` → VMRule) |

Evaluation and routing are **always** on **VMAlert** / **VMAlertmanager**; nothing on this page changes **where** rules are defined (GitOps: `PrometheusRule` CRDs → VM Operator → VMAlert) or **how** they fire. Grafana shows them as data source–managed (read-only) through the `prometheus`-type datasource with `manageAlerts: true`.

Alerts do **not** need a Prometheus datasource to work: they are evaluated by **VMAlert**. A `prometheus` Grafana datasource is only for **Grafana UI** listing of external rules, not for firing rules.

#### VictoriaMetrics plugin vs Grafana’s ruler integration

- The **`victoriametrics-metrics-datasource`** plugin is aimed at **metrics queries** (dashboards, Explore, MetricsQL). The **Alert rules** page of Grafana 13.4.0 reads **data source–managed** rules only from a datasource with `manageAlerts` on and a supported type: `prometheus`, its Amazon and Azure variants, or `loki` ([source](https://github.com/grafana/grafana/blob/v13.4.0/packages/grafana-alerting/src/grafana/dataSources/predicates.ts)). The plugin's type is not in that list.
- That is why `VictoriaMetrics (Prometheus)` sets `manageAlerts: true`. The `Prometheus` alias sets it to `false`, so the same rules are not listed twice.
- An empty rule list in Grafana is a problem of that integration, **not** proof that rules are missing from the cluster.

#### The API still exists on VMSingle

VMAlert continues to hold the rule definitions. **VMSingle** can **proxy** ruler HTTP endpoints to VMAlert via `vmalert.proxyURL` (see [below](#how-read-only-rules-work-vmalertproxyurl)). So **`/api/v1/rules`** is available **at the VMSingle URL** for clients that speak the Prometheus ruler API. Grafana reads the rules on that path through the `prometheus`-type datasource.

#### If Grafana still shows nothing useful

Use the operational paths that do not depend on Grafana’s ruler UI:

- **VMAlert** UI via VMSingle proxy path **`/vmalert/`** (see [table below](#how-read-only-rules-work-vmalertproxyurl)).
- **Karma** (Alertmanager-style UI on VMAlertmanager). See [Alerting strategy](../alerting/README.md).
- **GitOps / API**: `kubectl get prometheusrules,vmrule -A`, or `curl` against VMSingle **`/api/v1/rules`** / **`/api/v1/alerts`**.

**After upgrades**: re-check the rule list; ruler UI behavior can change.

### MetricsQL vs PromQL

The VictoriaMetrics plugin supports PromQL-compatible queries and MetricsQL extras (`WITH`, `keep_metric_names`, etc.).

### How read-only rules work: `vmalert.proxyURL`

VMSingle can proxy rule endpoints to VMAlert:

| Endpoint | Proxied to | Purpose |
|----------|------------|---------|
| `/api/v1/rules` | VMAlert | Alert + recording rules |
| `/api/v1/alerts` | VMAlert | Firing alerts |
| `/vmalert/` | VMAlert | VMAlert UI |

Configured on `VMSingle` via `vmalert.proxyURL`.

## On this platform

| Object | File |
|---|---|
| Metrics datasource | [`kubernetes/infra/configs/observability/grafana/datasource-victoriametrics.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victoriametrics.yaml) |
| Prometheus-type datasource for variables and the rule list | [`kubernetes/infra/configs/observability/grafana/datasource-victoriametrics-prometheus.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victoriametrics-prometheus.yaml) |
| Prometheus alias for the dashboards as code | [`kubernetes/infra/configs/observability/grafana/datasource-prometheus-alias.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-prometheus-alias.yaml) |
| Logs datasource | [`kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml) |
| `VMSingle`, with `vmalert.proxyURL` | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmsingle.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmsingle.yaml) |

### Metrics datasource (CRD)

This is the default one. The other two share its URL and differ in name, type, UID and `manageAlerts`.

| Property | Value |
|----------|-------|
| **Name** | `VictoriaMetrics` |
| **Type** | `victoriametrics-metrics-datasource` |
| **UID** | `victoriametrics` |
| **Default** | Yes |
| **URL** | `http://vmsingle-victoria-metrics.monitoring.svc:8428` |
| **Plugin** | `victoriametrics-metrics-datasource` (see [Grafana README](README.md#plugins)) |

**Dashboard variable name**: many vendored dashboards still use the variable name **`DS_PROMETHEUS`** for historical reasons; it resolves to the **VictoriaMetrics** datasource via `GrafanaDashboard` `datasources` mapping (`inputName` → `datasourceName: VictoriaMetrics`).

### Logs: VictoriaLogs

VictoriaLogs holds seven days of logs from two writers: the OTel Collector for the application services and Vector for everything else. The Collector also writes application logs to ClickHouse, which has its own datasource ([Grafana README](README.md#datasources)). A `trace_id` in a log line links to VictoriaTraces.

| Datasource | Type | Backend | Query language | Best for |
|------------|------|---------|----------------|----------|
| **VictoriaLogs** | `victoriametrics-logs-datasource` | VLSingle `:9428` | LogsQL | Dashboards, trace correlation, VM plugin workflow, [`logging/victorialogs.md`](../logging/victorialogs.md#grafana-datasource--trace-correlation) |

## Limits

| Item | Limit |
|---|---|
| Grafana Alerting UI | It lists the rules through one datasource, `VictoriaMetrics (Prometheus)`; the VM plugin does not provide them |
| One backend, three datasources | They share VMSingle, so a second or third datasource is no protection against its loss |

## Alternatives

| Approach | Pros | Cons |
|--------|------|------|
| **VM plugin only** | One metrics datasource, no duplicate endpoint in the UI list | Upstream boards that ask for `prometheus` find nothing, and the Alerting UI does not list read-only rules |
| **VM plugin + `prometheus` datasources** (current GitOps) | Upstream and as-code boards work unchanged; the Alerting UI lists the rules | Three definitions of the same HTTP API to tell apart |

## Related

### On this site

- [Grafana Overview](README.md)
- [Variables](variables.md): `$DS_PROMETHEUS` naming
- [Alerting Strategy](../alerting/README.md)
- [VictoriaMetrics Operator](../metrics/victoriametrics.md)

### External references

- [VictoriaMetrics docs](https://docs.victoriametrics.com/metricsql/): MetricsQL
