---
type: explanation
summary: "Grafana queries metrics stored in VMSingle through the VictoriaMetrics plugin."
verified: ""
---

# Grafana metrics datasource: VictoriaMetrics plugin

Metrics are stored in **VMSingle** (`:8428`). Grafana uses the **VictoriaMetrics Grafana plugin** (`victoriametrics-metrics-datasource`) as the **only** metrics datasource: PromQL-compatible queries and **MetricsQL** extensions against the same backend. The dashboard variables that select it are in [Variables](variables.md), and alerting itself is in [Alerting strategy](../alerting/README.md).

## Why it exists

There is **no** separate `type: prometheus` Grafana datasource in GitOps anymore (removed to avoid duplicating the same endpoint). That choice trades away **one** UX feature: Grafana’s **Alerting → Alert rules** page may not list **data source–managed (read-only)** rules as reliably as when a native **`prometheus`** datasource is configured (see [Grafana Alerting and datasource types](#grafana-alerting-and-datasource-types)).

The plugin alone gives a single default metrics datasource to VMSingle, native MetricsQL and VM workflow, and fewer duplicate definitions. A second datasource of `type: prometheus` (same URL) is [optional](#optional-add-a-prometheus-datasource-for-the-alerting-ui-only), if you need Grafana’s Alerting UI to list read-only rules reliably.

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
        Dashboards["Dashboards"]
        Explore["Explore"]
    end

    PrometheusRule --> VMOperator
    VMOperator --> VMAlert
    VMAlert --> VMAlertmanager
    VMAlert --> VMSingle

    VMSingle --> DSVM
    DSVM --> Dashboards
    DSVM --> Explore

    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    class PrometheusRule data;

    class VMSingle metric;
    class VMAlert,VMOperator,VMAlertmanager,DSVM,Dashboards,Explore platform;
```

### Grafana Alerting and datasource types

#### What “read-only” rules are

In **Alerting → Alert rules**, Grafana can show:

| Kind | Stored in | On this platform |
|------|-----------|--------------|
| **Grafana-managed** | Grafana database | Not used for platform alerts |
| **Data source–managed (read-only)** | External system; Grafana only **displays** them | Yes. Rules come from **VMAlert** (fed by `PrometheusRule` → VMRule) |

Evaluation and routing are **always** on **VMAlert** / **VMAlertmanager**; nothing on this page changes **where** rules are defined (GitOps: `PrometheusRule` CRDs → VM Operator → VMAlert) or **how** they fire. Grafana **may** show them as data source–managed (read-only) depending on datasource **type** (VM plugin vs `prometheus`).

Alerts do **not** need a Prometheus datasource to work: they are evaluated by **VMAlert**. A `prometheus` Grafana datasource is only for **Grafana UI** listing of external rules, not for firing rules.

#### VictoriaMetrics plugin vs Grafana’s ruler integration

- The **`victoriametrics-metrics-datasource`** plugin is aimed at **metrics queries** (dashboards, Explore, MetricsQL). Grafana’s **Unified Alerting** UI discovers **data source–managed** rules most reliably for datasources Grafana treats as **Prometheus-compatible rulers**: typically **`type: prometheus`** (and **`loki`** for log-based rules).
- With **only** the VM plugin as the metrics default, **Alerting → Alert rules** may show **few or no** read-only rule groups, or behave differently after Grafana/plugin upgrades. That is a **Grafana UI integration** limitation, **not** proof that rules are missing from the cluster.

#### The API still exists on VMSingle

VMAlert continues to hold the rule definitions. **VMSingle** can **proxy** ruler HTTP endpoints to VMAlert via `vmalert.proxyURL` (see [below](#how-read-only-rules-work-vmalertproxyurl)). So **`/api/v1/rules`** is available **at the VMSingle URL** for clients that speak the Prometheus ruler API. The gap is whether **Grafana’s datasource implementation** uses that path for **its** Alerting UI when the datasource type is the VM plugin.

#### If Grafana still shows nothing useful

Use the operational paths that do not depend on Grafana’s ruler UI:

- **VMAlert** UI via VMSingle proxy path **`/vmalert/`** (see [table below](#how-read-only-rules-work-vmalertproxyurl)).
- **Karma** (Alertmanager-style UI on VMAlertmanager). See [Alerting strategy](../alerting/README.md).
- **GitOps / API**: `kubectl get prometheusrules,vmrule -A`, or `curl` against VMSingle **`/api/v1/rules`** / **`/api/v1/alerts`**.

**After upgrades**: re-check Grafana + `victoriametrics-metrics-datasource` versions; ruler UI behavior can change.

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
| Logs datasource | [`kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml) |
| `VMSingle`, with `vmalert.proxyURL` | [`kubernetes/infra/configs/observability/metrics/victoriametrics/vmsingle.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/victoriametrics/vmsingle.yaml) |

### Metrics datasource (CRD)

| Property | Value |
|----------|-------|
| **Name** | `VictoriaMetrics` |
| **Type** | `victoriametrics-metrics-datasource` |
| **UID** | `victoriametrics` |
| **Default** | Yes |
| **URL** | `http://vmsingle-victoria-metrics.monitoring.svc:8428` |
| **Plugin** | `victoriametrics-metrics-datasource` (see [Grafana README](README.md#plugins)) |

**Dashboard variable name**: many dashboards still use the variable name **`DS_PROMETHEUS`** for historical reasons; it resolves to the **VictoriaMetrics** datasource via `GrafanaDashboard` `datasources` mapping (`inputName` → `datasourceName: VictoriaMetrics`).

### Logs: VictoriaLogs

Logs use a **single-backend** pattern (Vector → VictoriaLogs), unrelated to the metrics datasource change.

| Datasource | Type | Backend | Query language | Best for |
|------------|------|---------|----------------|----------|
| **VictoriaLogs** | `victoriametrics-logs-datasource` | VLSingle `:9428` | LogsQL | Dashboards, trace correlation, VM plugin workflow, [`logging/victorialogs.md`](../logging/victorialogs.md#grafana-datasource--trace-correlation) |

## Limits

| Item | Limit |
|---|---|
| Grafana Alerting UI | With the VM plugin only, it may not list read-only rules fully |

## Alternatives

### Optional: add a `prometheus` datasource for the Alerting UI only

If you want Grafana’s **read-only** rule list to behave like a classic Prometheus stack **without** changing where metrics live:

1. Add a second **`GrafanaDatasource`** with **`type: prometheus`**, **`access: proxy`**, and the **same URL** as VMSingle: `http://vmsingle-victoria-metrics.monitoring.svc:8428`.
2. Set **`isDefault: false`** so dashboards and Explore keep using the **VictoriaMetrics** datasource (MetricsQL, single canonical DS for panels).
3. In **Alerting → Alert rules**, pick this **Prometheus** datasource when Grafana asks which data source manages external rules (wording varies by Grafana version).

**Trade-offs**

| Approach | Pros | Cons |
|--------|------|------|
| **VM plugin only** (current GitOps) | One metrics datasource, no duplicate endpoint in the UI list | Alerting UI may not list read-only rules fully |
| **VM plugin + Prometheus DS (same VMSingle URL)** | Grafana Alerting UI often shows read-only rules as expected | Two CRDs for the same HTTP API; operators must know **dashboards = VM**, **ruler listing = Prometheus type** |

Rules are **not** evaluated twice: both datasource types point at **VMSingle**, which queries metrics from storage and proxies **`/api/v1/rules`** to **VMAlert**.

## Related

### On this site

- [Grafana Overview](README.md)
- [Variables](variables.md): `$DS_PROMETHEUS` naming
- [Alerting Strategy](../alerting/README.md)
- [VictoriaMetrics Operator](../metrics/victoriametrics.md)

### External references

- [VictoriaMetrics docs](https://docs.victoriametrics.com/metricsql/): MetricsQL
