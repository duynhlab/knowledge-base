---
type: explanation
summary: "The Grafana page covers data sources and dashboards for metrics, logs, traces and profiles."
verified: ""
---

# Grafana

Grafana is the unified visualization layer for all 4 observability pillars. It connects to VMSingle (metrics), VictoriaTraces (traces, via its Jaeger-compatible query API, ADR-058), VictoriaLogs (logs, LogsQL via plugin), ClickHouse (long-retention SQL), and Pyroscope (profiles) through configured datasources. The panel reference, the variables and the access model have their own pages, listed in [Related](#related).

## How it works

### Deployment

Grafana is deployed via the **Grafana Operator** using a `Grafana` CR:

- **Image**: `grafana/grafana:13.4.0`
- **Namespace**: `monitoring`
- **Access**: **staff SSO** ([ADR-062](../../decisions/adr/ADR-062-staff-groups-sso/)): "Sign in with Keycloak" at https://grafana.duynh.me; the staff realm's `groups` claim maps `infra-team`→Admin, `sre-team`→Editor, else Viewer. Anonymous access remains, as read-only **Viewer**; the user/password form is hidden.

```bash
kubectl port-forward svc/grafana-service -n monitoring 3000:3000
# Open http://localhost:3000 — anonymous Viewer only. The Keycloak sign-in
# does NOT work over a port-forward: server.root_url pins the OAuth
# redirect to https://grafana.duynh.me, so use the edge URL to log in.
```

### Security and access control

Humans authenticate through the staff realm (ADR-062): group membership in Keycloak decides the org role, no per-tool accounts. One machine identity is defined besides that: a `GrafanaServiceAccount` with role **Viewer**, whose operator-minted token (Secret `grafana-mcp-token`) serves the [Grafana MCP server](../../platform/mcp-servers.md#grafana-mcp-server). It is commented out of the kustomization while the MCP servers are off (since 2026-08-21). The token is an *equal* of anonymous access (both Viewer). The historical rationale is in the MCP doc.

Grafana **organization roles**, **Teams**, and the group→role mapping are documented in [rbac-multi-team.md](rbac-multi-team.md), including the Team Sync (Enterprise) caveat and how this differs from **[VMAuth / vmauth](../metrics/victoriametrics.md#vmauth--vmauth-planned)** (HTTP proxy for VictoriaMetrics APIs, not the Grafana UI).

### Datasources

All datasources are managed as `GrafanaDatasource` CRDs (GitOps, no manual configuration):

| Datasource | Type | Default | URL | Purpose |
|------------|------|---------|-----|---------|
| VictoriaMetrics | `victoriametrics-metrics-datasource` | Yes | `vmsingle-victoria-metrics:8428` | Metrics (PromQL/MetricsQL), dashboards, Explore |
| VictoriaMetrics (Prometheus) | `prometheus` | No | same VMSingle URL | prometheus-TYPE datasource, uid `victoriametrics-prometheus`: what `query: prometheus` datasource variables (Envoy Gateway, VM self-boards) resolve against, and what lists VMAlert's rules in the Alerting UI |
| Prometheus | `prometheus` | No | same VMSingle URL | uid `prometheus`: the literal uid the as-code boards name |
| VictoriaLogs | `victoriametrics-logs-datasource` | No | `vlsingle-victoria-logs:9428` | Log queries (LogsQL), trace correlation. The plugin is linked under [External references](#external-references) |
| VictoriaTraces | `jaeger` | No | `vtsingle…:10428/select/jaeger` | Trace queries + node graph. The **type** stays `jaeger`: that is the query API VictoriaTraces serves, not a leftover deployment ([RFC-0027](../../decisions/rfc/RFC-0027/README.md)) |
| VictoriaTraces (Tempo API) | `tempo` | No | `vtsingle…:10428/select/tempo` | Same trace store, added for the span → profile link to Pyroscope |
| ClickHouse | `grafana-clickhouse-datasource` | No | `clickhouse…:9000` | SQL over `otel.otel_logs` / `otel.otel_traces` (RFC-0019). See the [ClickHouse Grafana chapter](../../databases/clickhouse/grafana.md), [schema-and-queries](../../databases/clickhouse/schema-and-queries.md) |
| Pyroscope | `grafana-pyroscope-datasource` | No | `pyroscope:4040` | Flamegraphs |

See [datasources.md](datasources.md) for metrics datasource details and Grafana Alerting UI notes.

**VictoriaLogs** is the 7-day ops log store, fed by **both** paths: the app fleet's OTLP tee through the collector, and Vector for everything OTel cannot instrument. Use it for LogsQL queries, trace correlation, and the VM plugin workflow. The same OTLP logs are also kept 90 days in **ClickHouse** `otel_logs` for SQL. See [datasources.md](datasources.md#logs-victorialogs).

The datasource CRD files are listed in [On this platform](#on-this-platform).

### Plugins

Plugins are installed via the `GF_INSTALL_PLUGINS` environment variable in the Grafana CR:

| Plugin | Version | Purpose |
|--------|---------|---------|
| `victoriametrics-metrics-datasource` | 1.0.3 | Native VictoriaMetrics datasource with MetricsQL support |
| `victoriametrics-logs-datasource` | 0.36.1 | VictoriaLogs datasource with LogsQL in Explore and dashboards |
| `grafana-clickhouse-datasource` | 4.26.0 | ClickHouse datasource for SQL over logs and traces |

The logs plugin went back to a default of 1000 result lines in 0.31, so both stacks set
`jsonData.maxLines: "50"` on the VictoriaLogs datasource to keep heavy Explore
queries from freezing the browser; a panel or user can still raise the limit.
Renovate tracks all three plugins (`.renovaterc.json5`), so each bump arrives as
one PR covering every pin.

Both VictoriaMetrics plugins must be listed in `allow_loading_unsigned_plugins` (comma-separated) since they are not signed by Grafana:

```yaml
spec:
  config:
    plugins:
      allow_loading_unsigned_plugins: victoriametrics-metrics-datasource,victoriametrics-logs-datasource
```

**The Prometheus and Pyroscope plugins are the image's, never self-updated.** Grafana 13
ships them as *preinstalled* plugins and by default updates them at startup when a newer
release exists. On this cluster that update cannot succeed: it unregisters the bundled
copy first, then fails to replace it because the container's root filesystem is
read-only. The plugin is then absent and every prometheus-type datasource breaks
at once. That happened on 2026-09-25 (107 panels on 28 of the 43 boards deployed that day, vendored and
as-code alike). The CR therefore sets `preinstall_auto_update: "false"` (local-stack
sets `GF_PLUGINS_PREINSTALL_AUTO_UPDATE` to match); a plugin upgrade is a Grafana image
bump.

How it looks, so it is recognised next time: panels read "Datasource … was not found",
datasource template variables read "No data sources found", the pod log carries
`Failed to install plugin … read-only file system`, and
`/api/plugins/prometheus/settings` answers "Plugin not found". **`/api/datasources` still
lists every datasource and the dashboard-reference check (k6 K5.7) still passes**, because
both look at datasource objects rather than plugins. The only reliable check is
rendering the boards and reading each panel's query errors.

The same render audit found the one as-code defect worth remembering: several queries in
one panel must carry distinct refIds (Grafana rejects duplicates). `grafana-dashboards`
assigns them since `v0.2.1`, and a registry-wide test holds it.

### Dashboards

**25 `GrafanaDashboard` CRs** still vendored in the platform repository, plus **19 dashboards and 6 folders
delivered as `GrafanaManifest` from an OCI artifact** (re-derive the first with
`cat kubernetes/infra/configs/observability/grafana/dashboards/*.yaml | grep -c '^kind: GrafanaDashboard'`).

### Dashboards as code

Nineteen boards are no longer JSON in the platform repository. They are Go in
`duynhlab/grafana-dashboards`, rendered
with the Grafana Foundation SDK and published as one OCI artifact that Flux pins and
applies:

```text
Go builders -> dashboard.grafana.app/v2 spec -> GrafanaManifest -> OCI artifact
  -> OCIRepository grafana-dashboards-as-code-oci
  -> Kustomization ...-folders-local   (6 folders)
  -> Kustomization ...-dashboards-local (19 boards, dependsOn the folders)
```

Which boards: `kubernetes-cluster-overview`, `kubernetes-workloads`, `keda`, `pg-io-waits`,
`pg-maintenance`, `pg-query-performance`, `pgdog`,
`postgresql-query-telemetry` (the one board on the logical `clickhouse` datasource),
`temporal-worker`, `temporal-worker-controller`, `otel-collector-health`, `microservices-monitoring-001-otel`,
`business-otel`, `red-spanmetrics`, `rfc0021-baseline`, `inventory-overview`,
`cert-manager`, `keycloak-identity`, `eg-edge`.

Three things follow from that and are easy to get wrong:

1. **Edit those boards in the Go repo, not in the platform repository.** There is no JSON to edit. A change
   lands by merging there, letting CI publish, and bumping the pin in
   `kubernetes/clusters/local/sources/oci/grafana-dashboards-as-code-oci.yaml`.
2. **The `grafana-dashboards` Helm chart no longer reaches this cluster.**
   `microservices-monitoring-001-otel` and `business-otel` used to arrive as ConfigMaps
   rendered by the `duynhlab/helm-charts` `grafana-dashboards` chart. That `HelmRelease`
   and its `OCIRepository` are gone. The chart still exists and is still released (as of
   `0.3.2` it still carries its own copy of those boards), but nothing on the platform consumes it, so
   **a change published to the chart does not appear on this cluster.** Edit the Go repo.
3. **`GrafanaDashboard` cannot carry these boards.** It posts through the legacy
   `/api/dashboards/db` envelope and Grafana answers 400 on a Dashboard V2 payload in
   either shape. That is why they arrive as `GrafanaManifest`, and why the folders are a
   separate Flux wave the dashboards `dependsOn`. See
   [dashboards-v2.md](dashboards-v2.md).

The boards that remain as in-repo JSON are the ones nothing has ported: the ClickHouse
suite (the platform's own; the six datasource-plugin boards are fetched by `spec.url`, see the
[ClickHouse hub](../../databases/clickhouse/grafana.md#plugin-bundled-dashboards-fetched-by-url-on-the-cluster)), the vendored Envoy Gateway set, `service-graph`, `cloudnative-pg`, `redis`, the
OpenBao board (a ConfigMap its Helm release renders), and the
grafana.com / flux2-monitoring-example boards fetched by `spec.url`.

**Folders belong to the artifact.** The six folders (`api-gateway`, `databases`,
`kubernetes`, `microservices`, `observability`, `platform`) have fixed uids, so a
remaining in-repo board that belongs with them names the folder by **`folderUID`**, never
by title: the Envoy Gateway set → `api-gateway`, `cloudnative-pg` → `databases`,
`service-graph` → `microservices`, `vector` → `observability`. A `folder:` title made the
operator create a second folder of the same name next to the artifact's. The as-code
folders arrive one wave after `monitoring-local`; a board applied first answers
"folder not found" and the operator retries on its own (about a minute, measured on
Kind). The `GrafanaDashboard` carries no `Ready` condition, so `monitoring-local`'s
`wait` does not block on it. Boards with no artifact folder (ClickHouse, SLO,
VictoriaMetrics, Cache, Secrets) keep a title. The Flux boards use `folderRef`, to a folder
tree the operator owns.

**On Kind the operator creates but cannot update.** The detail is in [Limits](#limits).

### Alerting UI

Grafana's **Alerting > Alert rules** page shows two types of rules:

1. **Grafana-managed rules**: created in Grafana UI, stored in Grafana DB
2. **Data source-managed rules (read-only)**: fetched from external systems via `/api/v1/rules`

On the platform, **rule evaluation** is always **VMAlert** (from `PrometheusRule` / VMRule in GitOps). Grafana lists those rules as read-only through the `VictoriaMetrics (Prometheus)` datasource, which has type `prometheus` and `manageAlerts: true`. The default **`victoriametrics-metrics-datasource`** serves queries and does not take part in that list.

See **[Grafana Alerting and datasource types](datasources.md#grafana-alerting-and-datasource-types)** for why the type matters, and for the views that do not depend on Grafana (VMAlert UI, Karma, `kubectl`, API).

## On this platform

| Object | File |
|---|---|
| `Grafana` CR (operator-managed) | [`kubernetes/infra/configs/observability/grafana/grafana.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/grafana.yaml) |
| VictoriaMetrics plugin datasource (default metrics DS) | [`kubernetes/infra/configs/observability/grafana/datasource-victoriametrics.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victoriametrics.yaml) |
| prometheus-TYPE datasource (`query: prometheus` variables, Alerting rule list) | [`kubernetes/infra/configs/observability/grafana/datasource-victoriametrics-prometheus.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victoriametrics-prometheus.yaml) |
| `Prometheus` alias with uid `prometheus` (as-code boards) | [`kubernetes/infra/configs/observability/grafana/datasource-prometheus-alias.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-prometheus-alias.yaml) |
| VictoriaLogs plugin datasource | [`kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml) |
| VictoriaTraces datasource via the Jaeger query API (`type: jaeger`) | [`kubernetes/infra/configs/observability/grafana/datasource-victoriatraces.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victoriatraces.yaml) |
| VictoriaTraces datasource via the Tempo API (span → profile link) | [`kubernetes/infra/configs/observability/grafana/datasource-victoriatraces-tempo.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victoriatraces-tempo.yaml) |
| `grafana-clickhouse-datasource` (RFC-0019) | [`kubernetes/infra/configs/observability/grafana/datasource-clickhouse.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-clickhouse.yaml) |
| Pyroscope datasource | [`kubernetes/infra/configs/observability/grafana/datasource-pyroscope.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-pyroscope.yaml) |
| Keycloak client secret for the staff SSO (`ExternalSecret`) | [`kubernetes/infra/configs/observability/grafana/external-secret-oidc.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/external-secret-oidc.yaml) |
| Viewer SA + token Secret for the Grafana MCP server (not applied) | [`kubernetes/infra/configs/observability/grafana/grafana-service-account-mcp.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/grafana-service-account-mcp.yaml) |
| Dashboard CR list + configMapGenerator entries (stable names, no hash) | [`kubernetes/infra/configs/observability/grafana/dashboards/kustomization.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/dashboards/kustomization.yaml) |
| ClickHouse suite (configMapRef → `clickhouse-*.json`) | `kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-clickhouse*.yaml` |
| Envoy Gateway boards: 4 CRs (configMapRef → `envoy-gateway/*.json`, vendored v1.10.0) | [`kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-envoy-gateway.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-envoy-gateway.yaml) |
| Remaining boards (`spec.url` → grafana.com or legacy repo) | `kubernetes/infra/configs/observability/grafana/dashboards/grafana-dashboard-*.yaml` |
| In-repo dashboard JSON | `kubernetes/infra/configs/observability/grafana/dashboards/clickhouse-*.json`, [`kubernetes/infra/configs/observability/grafana/dashboards/service-graph.json`](repo:homelab/kubernetes/infra/configs/observability/grafana/dashboards/service-graph.json) |
| Vendored envoyproxy/gateway v1.10.0 dashboards | `kubernetes/infra/configs/observability/grafana/dashboards/envoy-gateway/*.json` |
| Pin of the dashboards-as-code OCI artifact (`OCIRepository grafana-dashboards-as-code-oci`) | [`kubernetes/clusters/local/sources/oci/grafana-dashboards-as-code-oci.yaml`](repo:homelab/kubernetes/clusters/local/sources/oci/grafana-dashboards-as-code-oci.yaml) |
| Go builders of the as-code boards | [`duynhlab/grafana-dashboards`](https://github.com/duynhlab/grafana-dashboards) |

## Limits

| Item | Limit |
|---|---|
| GrafanaManifest updates on Kind | **On Kind the operator creates but cannot update.** Since 2026-10-16 every GrafanaManifest re-apply reports `ApplyFailed: not allowed to update resource`, and datasource and alert-rule-group updates get 403 (#1273, cause still open). A fresh `make up` looks green because the first create works, so a bumped `grafana-dashboards-as-code-oci` does not land on a running cluster. Verify a dashboard change on a fresh bring-up, or under a new uid. |

## Related

### On this site

- [RBAC and multi-team access](rbac-multi-team.md): staff-SSO group→role mapping (ADR-062), Teams, folder permissions
- [VMAuth and vmauth](../metrics/victoriametrics.md#vmauth--vmauth-planned): API-layer auth for VictoriaMetrics (separate from Grafana UI)
- [Datasource Strategy](datasources.md): the VictoriaMetrics plugin and the two prometheus-type datasources
- [Dashboard Reference](dashboard-reference.md): panel-by-panel reference, per-panel queries and what they measure. For the application board, use this current artifact reference.
- [Dashboard V2](dashboards-v2.md): why the as-code boards arrive as `GrafanaManifest`
- [Variables](variables.md): the variables of the local-stack microservices board, and regex patterns
- [Alerting Strategy](../alerting/README.md): 2-layer alerting approach
- [Metrics](../metrics/README.md): RED methodology and metric definitions

### External references

- [VictoriaLogs datasource plugin](https://grafana.com/grafana/plugins/victoriametrics-logs-datasource/)
