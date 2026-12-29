---
type: explanation
summary: "MCP servers expose observability data and GitOps operations to AI clients."
verified: ""
status: not deployed
status_note: "Switched off on 2026-08-21. The page describes the design as built and last verified on that day."
---

# MCP servers for AI-assisted observability and GitOps

MCP (Model Context Protocol) servers expose observability data and GitOps
operational capabilities to AI assistants. This page explains the four servers,
how a client reaches them and why each one is configured as it is, for anyone
who operates or re-enables them. It leaves out client setup, verification and
troubleshooting: see
[Connect an AI client to the MCP servers](mcp-servers-connect.md).

**Note:** Not deployed since 2026-08-21. The owner switched the MCP servers off:
they were unused, and they were the largest idle consumers on the Kind host.
`victoria-metrics-mcp` alone held **662Mi**. Four edits turn them on again:

| File | Edit |
|---|---|
| `kubernetes/clusters/local/kustomization.yaml` | Uncomment `- mcp.yaml`, the `mcp-local` wave. |
| `kubernetes/infra/configs/observability/grafana/kustomization.yaml` | Uncomment `- grafana-service-account-mcp.yaml`, which mints the Viewer token. |
| `kubernetes/infra/configs/envoy-gateway/kustomization.yaml` | Uncomment `- routes/mcp.yaml`. Without the servers, the HTTPRoutes would resolve and answer 503. |
| `scripts/setup-hosts.sh` | Add the four MCP hostnames to the `HOSTS` list. |

Everything below describes the design as built and last verified on 2026-08-21,
not what is running today.

## Why it exists

AI agents can query metrics, search logs, reconcile Flux resources and assist
with debugging directly from an IDE or CLI. They work against live cluster
data, not stale copies.

## How it works

### The four servers

The cluster's MCP layer is **4 servers**, delivered by the Flux `mcp-local`
Kustomization and reachable through the Envoy Gateway edge:

| MCP Server | Purpose | Connects To | Chart | Namespace | Hostname |
|---|---|---|---|---|---|
| **victoria-metrics-mcp** | Query metrics, alerts, cardinality, rules | VMSingle | `0.3.0` | `monitoring` | `vm-mcp.duynh.me` |
| **victoria-logs-mcp** | Query logs, streams, fields | VLSingle | `0.1.0` | `monitoring` | `vl-mcp.duynh.me` |
| **flux-operator-mcp** | Flux resources, reconciliation, logs | Kubernetes API | `*` (floating OCI semver) | `flux-system` | `flux-mcp.duynh.me` |
| **grafana-mcp** | Dashboards, datasources, datasource queries, alert-rule reads | Grafana HTTP API | `0.20.0` | `monitoring` | `grafana-mcp.duynh.me` |

```mermaid
flowchart TD
    AI["AI client<br/>Crush / Claude / VS Code"] -->|"MCP Streamable HTTP"| GW["Envoy Gateway<br/>platform (https listener)"]
    GW --> FENCE["SecurityPolicy admin-cidr-internal<br/>deny by default, private CIDRs only"]
    FENCE --> BTP["BackendTrafficPolicy btp-admin<br/>600 req/min per proxy replica"]

    BTP -->|"vm-mcp.duynh.me"| VMMCP["victoria-metrics-mcp-vmm<br/>:8080"]
    BTP -->|"vl-mcp.duynh.me"| VLMCP["victoria-logs-mcp-vlm<br/>:8080"]
    BTP -->|"flux-mcp.duynh.me"| FMCP["flux-operator-mcp<br/>:9090"]
    BTP -->|"grafana-mcp.duynh.me"| GMCP["grafana-mcp<br/>:8000"]

    VMMCP -->|"MetricsQL API"| VMS[("VMSingle<br/>vmsingle-victoria-metrics:8428")]
    VLMCP -->|"LogsQL API"| VLS[("VLSingle<br/>vlsingle-victoria-logs:9428")]
    FMCP -->|"Kubernetes API"| K8S["kube-apiserver"]
    GMCP -->|"Grafana HTTP API<br/>Viewer service-account token"| GRAF["Grafana<br/>grafana-service:3000"]
    GRAF -->|"datasource queries"| VMS
    GRAF -->|"datasource queries"| VLS

    subgraph monitoring["monitoring namespace"]
        VMMCP
        VLMCP
        GMCP
        GRAF
        VMS
        VLS
    end

    subgraph fluxsystem["flux-system namespace"]
        FMCP
    end

    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    class GW,FENCE,BTP edge;
    class VMMCP,VLMCP,FMCP,GMCP,GRAF platform;
    class VMS,VLS data;
    class AI,K8S external;
```

### Access model

Each MCP server has an HTTPRoute on the `platform` Gateway (`https` listener):

| Hostname | HTTPRoute (namespace) | Backend Service | Port |
|---|---|---|---|
| `vm-mcp.duynh.me` | `victoria-metrics-mcp` (monitoring) | `victoria-metrics-mcp-vmm` | 8080 |
| `vl-mcp.duynh.me` | `victoria-logs-mcp` (monitoring) | `victoria-logs-mcp-vlm` | 8080 |
| `flux-mcp.duynh.me` | `flux-operator-mcp` (flux-system) | `flux-operator-mcp` | 9090 |
| `grafana-mcp.duynh.me` | `grafana-mcp` (monitoring) | `grafana-mcp` | 8000 |

The hostnames resolve locally through the managed `/etc/hosts` block.
`sudo scripts/setup-hosts.sh` writes it, and the four MCP names must first be
added to its `HOSTS` list. Clients use `https://` URLs. The gateway answers a
plain `http://` request with a 301 (`https-redirect`), and an HTTP client may
replay a redirected POST as a GET, which is not a valid MCP request.

Two edge policies fence these routes:

- **CIDR fence.** A SecurityPolicy `admin-cidr-internal` per namespace has
  `defaultAction: Deny` and one Allow rule for private and in-cluster networks:
  `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.1/32`, `::1/128`,
  `fc00::/7`. Any other client address gets **403**. Behind the Kind
  port-forward the client address Envoy sees depends on forwarded-header
  trust, so the fence is defense-in-depth, not authentication.
- **Rate limit.** The BackendTrafficPolicy `btp-admin` applies a local rate
  limit of **600 requests/minute per proxy replica** (1200/min across the
  2-replica fleet, ADR-045), with `X-RateLimit-*` headers (draft v03).

When the gateway is down, a client can reach the Services through a
port-forward instead: see
[Port-forward when the gateway is down](mcp-servers-connect.md#port-forward-when-the-gateway-is-down).

### Delivery mechanism

The dedicated Flux Kustomization **`mcp-local`** reconciles the servers:
`path: ./controllers/mcp`, `dependsOn: monitoring-local` (the MCP servers need
VMSingle/VLSingle up), `prune: true`, `wait: false`, interval 10m.

Charts come from four OCIRepositories in the cluster's OCI sources (all
`interval: 10m`):

| OCIRepository | Chart URL | Pin |
|---|---|---|
| `victoria-metrics-mcp-oci` | `oci://ghcr.io/victoriametrics/helm-charts/victoria-metrics-mcp` | `semver: "0.3.0"` |
| `victoria-logs-mcp-oci` | `oci://ghcr.io/victoriametrics/helm-charts/victoria-logs-mcp` | `semver: "0.1.0"` |
| `flux-operator-mcp-oci` | `oci://ghcr.io/controlplaneio-fluxcd/charts/flux-operator-mcp` | `semver: "*"` (floating) |
| `grafana-mcp-oci` | `oci://ghcr.io/grafana-community/helm-charts/grafana-mcp` | `semver: "0.20.0"` |

The HelmReleases live in the MCP controllers directory and are listed in that
directory's own `kustomization.yaml`. Adding a fifth server means a new
HelmRelease there plus an OCIRepository in the cluster's OCI sources, not an
edit to `kubernetes/infra/controllers/kustomization.yaml`, which does not list
the MCP directory.

The Grafana MCP has one extra ordering dependency the others do not. Its token
Secret is produced by a `GrafanaServiceAccount` CR that ships with
**`monitoring-local`**, in the Grafana configs, not with `mcp-local`. The
existing `dependsOn: monitoring-local` covers it: `monitoring-local` is
`wait: true` with a health check on the Grafana CR, so Grafana is up before the
MCP is applied. That chain does *not* guarantee that the operator has finished
minting the token by then, because Flux's readiness check reads the CR's status
and not the Secret. Expect the MCP pod to crash-loop briefly on a missing
`secretKeyRef` on a cold bring-up. It clears itself on the kubelet retry once
the Secret lands.

## VictoriaMetrics MCP server

### What it does

Exposes VictoriaMetrics metrics data to AI assistants:

- **Query metrics** using MetricsQL (with graph rendering if the client supports it)
- **List/export** available metrics, labels, label values, entire time series
- **Analyze alerting/recording rules** and active alerts
- **Explore cardinality** and metrics usage statistics
- **Debug** relabeling rules, downsampling, retention policy configurations
- **Trace/explain queries** for optimization

### Deployed values

These are the load-bearing values of the HelmRelease `victoria-metrics-mcp`:

```yaml
# HelmRelease victoria-metrics-mcp (ns monitoring)
# spec: interval 30m, timeout 10m, install.remediation.retries 5
nameOverride: vmm
mcp:
  mode: http                # Streamable HTTP
vm:
  type: single
  entrypoint: "http://vmsingle-victoria-metrics.monitoring.svc:8428"
service:
  type: ClusterIP
  port: 8080
resources:
  requests: { cpu: 50m, memory: 128Mi }
  limits: { cpu: 1000m, memory: 1Gi }
livenessProbe:
  httpGet: { path: /health/liveness, port: http }
readinessProbe:
  httpGet: { path: /health/readiness, port: http }
scrape:
  enabled: false            # see callout below
```

**Note:** `scrape.enabled` is `false` for a reason. In `mcp.mode: http` the
server exposes no Prometheus `/metrics` endpoint on `:8080`, so the chart's
auto-created VMServiceScrape matched nothing and `VMAgentScrapePoolHasNoTargets`
fired forever. The alert-ruler audit removed the scrape instead of silencing
the alert. A scrape object with no possible target is config debt, not
monitoring.

## VictoriaLogs MCP server

### What it does

Exposes VictoriaLogs log data to AI assistants:

- **Query logs** using LogsQL
- **List streams, fields, field values** for log exploration
- **Show VictoriaLogs instance parameters**
- **Query statistics** for logs-as-metrics analysis

### Deployed values

These are the load-bearing values of the HelmRelease `victoria-logs-mcp`:

```yaml
# HelmRelease victoria-logs-mcp (ns monitoring)
# spec: interval 30m, timeout 5m, install.remediation.retries 3
nameOverride: vlm
mcp:
  mode: http
vl:
  entrypoint: "http://vlsingle-victoria-logs.monitoring.svc:9428"
service:
  type: ClusterIP
  port: 8080
resources:
  requests: { cpu: 10m, memory: 32Mi }
  limits: { cpu: 200m, memory: 128Mi }
scrape:
  enabled: true
```

## Flux Operator MCP server

### What it does

Enables AI assistants to interact with the Flux-managed cluster. The tools fall
into five groups.

| Group | Tool | What it does |
|---|---|---|
| Reporting (read-only) | `get_flux_instance` | Flux installation details, component status |
| Reporting (read-only) | `get_kubernetes_resources` | Any Kubernetes or Flux resource, with status and events |
| Reporting (read-only) | `trace_kubernetes_resource` | The Flux objects and the source that manage a resource |
| Reporting (read-only) | `get_kubernetes_logs` | Logs of a pod or workload |
| Reporting (read-only) | `get_kubernetes_events` | Events of an object or workload |
| Reporting (read-only) | `get_kubernetes_metrics` | CPU and memory usage (requires metrics-server) |
| Reporting (read-only) | `get_kubernetes_api_versions` | The API version of each registered CRD |
| Reconciliation (write) | `reconcile_flux_resource` | Trigger the reconciliation of a Flux resource, with its source if asked |
| Suspend/Resume | `suspend_flux_reconciliation` / `resume_flux_reconciliation` | Pause or resume one Flux resource |
| Cluster operations | `diff_kubernetes_manifest` | Preview a manifest with a server-side dry run |
| Cluster operations | `apply_kubernetes_manifest` | Server-side apply YAML |
| Cluster operations | `patch_kubernetes_resource` | Patch fields of an existing resource |
| Cluster operations | `delete_kubernetes_resource` | Delete a resource |
| Cluster operations | `install_flux_instance` | Install Flux from a manifest URL |
| Documentation | `search_flux_docs` / `read_flux_doc` | Search or read the Flux documentation |

This is the upstream list on 2026-12-29. The chart version floats, so the set
that a new deployment serves is the one of the release it resolves to.

### Deployed values

These are the load-bearing values of the HelmRelease `flux-operator-mcp`:

```yaml
# HelmRelease flux-operator-mcp (ns flux-system)
# spec: interval 30m, timeout 5m, serviceAccountName: flux-operator
transport: http
readonly: false             # write tools enabled (local dev cluster)
networkPolicy:
  create: true
  ingress:
    namespaces: [envoy-gateway]   # flux-mcp.duynh.me HTTPRoute is served
                                  # by the Envoy proxy fleet
rbac:
  create: true                    # cluster-admin for the MCP SA
resources:
  requests: { cpu: 10m, memory: 64Mi }
  limits: { cpu: 500m, memory: 512Mi }
securityContext:
  runAsNonRoot: true
  readOnlyRootFilesystem: true
  allowPrivilegeEscalation: false
  capabilities: { drop: ["ALL"] }
  seccompProfile: { type: "RuntimeDefault" }
```

Two ServiceAccounts are involved. helm-controller installs the release as
`flux-operator` (`spec.serviceAccountName`). The pod runs as
`flux-operator-mcp`, which the chart creates, and `rbac.create: true` binds
`cluster-admin` to that account. The NetworkPolicy allow-list means only the Envoy
proxy fleet and pods in `flux-system` can reach the pod over the pod network. In-cluster clients in other
namespaces are denied.

### Security posture

- **Write tools are on** (`readonly: false`). This is a local dev cluster. Set
  `readonly: true` to disable the reconcile, suspend, apply and delete tools.
- **Secret masking** is enabled by default (masks Secret values in responses).
- The gateway path adds the admin CIDR fence + rate limit on top of the
  NetworkPolicy.
- In-cluster deployment: kubeconfig context switching is disabled (single
  cluster only).

## Grafana MCP server

Grafana MCP was verified on a live Kind cluster on 2026-08-20. The
`GrafanaServiceAccount` CR reached `ServiceAccountSynchronized=True`, the
operator wrote a `glsa_…` token into `grafana-mcp-token`, the HelmRelease went
Ready, and the server answered an MCP handshake both in-cluster and through the
gateway. What it exposes was checked, not assumed: **59 tools, none of them
write tools**, and `list_datasources` returned the real datasource list.
[Two divergences from platform convention](#two-divergences-from-platform-convention)
still stand.

### What it does

Exposes Grafana's own APIs to AI assistants. This is the layer above the
individual datastores that the VM and VL MCPs speak to directly:

- **Search dashboards and datasources**, and read panel queries out of a board
- **Run datasource queries** (PromQL/MetricsQL against VMSingle, LogsQL against
  VictoriaLogs) through Grafana's datasource proxy, so the MCP inherits whatever
  datasources are provisioned
- **Read alert rules**
- **Read Sift investigations and incidents**
- **Query Pyroscope profiles** through the profiles datasource

The practical difference from the VM MCP: ask the VM MCP "what does this
MetricsQL return", ask the Grafana MCP "which dashboard panel produces this
number and what query is behind it".

### Deployed values

These are the load-bearing values of the HelmRelease `grafana-mcp`:

```yaml
# HelmRelease grafana-mcp (ns monitoring)
# spec: interval 30m, timeout 5m, install/upgrade remediation retries 3
# chartRef: OCIRepository grafana-mcp-oci (chart 0.20.0 → mcp-grafana 1.1.0)
grafana:
  url: "http://grafana-service.monitoring.svc:3000"
  apiKeySecret:                 # → env GRAFANA_SERVICE_ACCOUNT_TOKEN
    name: grafana-mcp-token
    key: token
disableWrite: true              # → chart-rendered --disable-write
command: ["/app/mcp-grafana"]   # replaces the image ENTRYPOINT
extraArgs:
  - --transport=streamable-http
  - --address=0.0.0.0:8000
  - --allowed-hosts=grafana-mcp.monitoring.svc.cluster.local:8000,grafana-mcp.monitoring.svc:8000,grafana-mcp:8000,grafana-mcp.duynh.me
service:
  type: ClusterIP
  port: 8000
resources:
  requests: { cpu: 10m, memory: 64Mi }
  limits: { cpu: 500m, memory: 256Mi }
livenessProbe:
  tcpSocket: { port: mcp-http }
readinessProbe:
  tcpSocket: { port: mcp-http }
metrics:
  enabled: false                # same reason as the VM MCP: no empty scrape pool
serviceMonitor:
  enabled: false
```

**Note:** `command` is overridden because the upstream image's ENTRYPOINT
hardcodes `--transport sse --address 0.0.0.0:8000`. Setting `extraArgs` alone
would append to that, leaving SSE as the transport. Replacing the entrypoint
with `/app/mcp-grafana` makes every flag above authoritative. `helm template`
confirms it: it renders our args after the chart's own `--disable-write` and
carries no `sse` flag.

### Why `--allowed-hosts`

mcp-grafana validates the HTTP `Host` header on **every** route (`/mcp`,
`/healthz`, `/metrics`), and the default allow-list is localhost only. Without
the flag, both in-cluster service-DNS traffic and gateway traffic arrive with a
non-localhost Host and get a flat **403**. That failure looks like a network or
policy problem and is neither. The list therefore enumerates the three
in-cluster names plus the gateway hostname.

**This couples two files.** `--allowed-hosts` and the `hostnames:` of the
`grafana-mcp` HTTPRoute must be edited together. Changing the route hostname
alone produces a 403 that no gateway config will explain. Both files carry a
comment saying so.

### Why `tcpSocket` probes

Kubelet sends the **pod IP** as the Host header, which is not in the allow-list
above, so an `httpGet` probe against `/healthz` would get 403 and the pod would
never go Ready. Upstream documents two ways out: a wildcard host list, or
probes that do not speak HTTP. This deployment takes the second: `tcpSocket` on
the `mcp-http` port. The cost is worth stating. The probes now prove only that
the listener is bound, not that the server can reach Grafana. A Grafana outage
or a revoked token shows up as failing tool calls, not as an unready pod.

### Read-only posture

Two independent controls, both narrower than the alternative:

1. **`--disable-write`** on the server. It refuses every write tool regardless
   of what the credential could do.
2. **`role: Viewer`** on the Grafana service account.

The second one changed meaning with [ADR-062](../decisions/adr/ADR-062-staff-groups-sso/).
When this section was written, Grafana ran anonymous with `org_role: Admin`,
so the Viewer token was a *downgrade* from what an unauthenticated caller
already had. Since ADR-062, anonymous is **Viewer** (set in the Grafana CR) and
Admin requires a staff SSO login. The MCP's Viewer token is now the
least-privilege machine identity it needs, equal to anonymous. The control that
matters is the explicit role pin, which survives any future change to the
anonymous policy.

Confirmed on the 2026-08-20 Kind run: `tools/list` returned 59 tools and
**not one** `create_*`/`update_*`/`delete_*` among them, so `--disable-write`
removes the capability and does not merely refuse it at call time.

### Token and Secret lifecycle

The token comes from a `GrafanaServiceAccount` CR, a Grafana Operator
**v5.20.0+** feature. That is why `grafana-operator-oci` moved off its floating
`>=5.0.0` range onto a hard `5.24.0` pin in the same change. A float resolving
to an older chart would drop the CRD and break this silently. The pin has moved
since: it is `5.26.0`. The 5.24.0 chart
was unpacked to confirm
`crds/grafana.integreatly.org_grafanaserviceaccounts.yaml` is present, instead
of trusting release notes.

Shape of the CR that matters:

- `role: Viewer`, `instanceName: grafana` (the Grafana CR in the same namespace).
- One token, `name: mcp`, with an explicit `secretName: grafana-mcp-token`.
  Without `secretName` the operator generates
  `<instance>-<cr>-<token>-<random>`, a name nothing in git could reference.
- `spec.name` is **immutable**, enforced by a CEL rule in the CRD itself.
  Adding or removing it later is rejected. Renaming means replacing the CR.
- `expires` is deliberately **unset**. An expiring token gets deleted and
  recreated by the operator, while the consumer reads it through env
  `secretKeyRef`, which does not hot-reload. The pod would sit on a revoked
  token until something restarted it.
- The token spec is `{name, expires, secretName}`. The upstream rendered API
  reference page still shows a `secondsToLive` field. That is stale relative to
  the CRD shipped in 5.24.0. Trust the CRD.

Operationally, the operator **owns** that Secret. Hand-edit it or delete it and
the operator prunes and recreates it. Delete the CR and the Secret is
garbage-collected with it. There is no `kubectl edit` path here.

### Two divergences from platform convention

Both are deliberate. Neither should be discovered later and mistaken for an
oversight.

**This is the first workload credential in the platform that a controller
mints instead of OpenBAO.** Every other workload secret is materialised by
External Secrets Operator out of OpenBAO. The Keycloak ExternalSecret has the
standard shape. This token is generated *inside* the cluster by the Grafana
Operator. The consequences are concrete: it is **not in OpenBAO**, it is
**not reproducible from `openbao-bootstrap`**, and a fresh cluster gets a
*different* token value, not the same one restored. There is nothing to
restore and nothing to rotate by hand, but also nothing to look up if you go
hunting in OpenBAO for it. The recovery procedure for a lost token is "let the
operator mint another", which is a different mental model from every other
secret documented in the [secrets guide](../security/secrets.md).

**There is no caller authentication on the MCP endpoint.** mcp-grafana
supports it (`MCP_GRAFANA_SERVER_TOKEN`, a bearer token every client must
present) and it is **off**. The server even logs a security warning when it
binds `0.0.0.0` with no caller auth configured. That warning is expected, not a
misconfiguration to chase. The admin CIDR fence is the only access control, and
the three pre-existing MCP servers are in exactly the same position, so this is
consistency, not a new hole. It is still a real gap worth naming: anything
inside the allowed private CIDRs can read every dashboard, datasource, and query
result this server can reach.

Closing it is viable. The Crush config schema (`https://charm.land/crush.json`)
**does** support a `headers` map on `http`/`sse` MCP entries, so a client could
send `Authorization` from a token stored in OpenBAO and delivered through ESO.
That would also put this credential back on the platform's normal secrets path.
Not done, not scheduled. It is recorded here so the choice is legible.

## History

| Date | Change |
|---|---|
| 2026-04-15 (v0.84.0) | Shipped: the first three HelmReleases, the `mcp-local` Kustomization, the OCIRepositories and routes on the Kong edge landed together. |
| 2026-07-17 | The alert-ruler audit set VM MCP `scrape.enabled: false`. |
| 2026-08-12/13 | Access moved from the Kong hostnames to the Envoy Gateway hostnames behind the admin CIDR fence. `.crush.json` followed on 2026-08-19. |
| 2026-08-20 | The Grafana MCP joins as the fourth server: chart `0.20.0` (mcp-grafana 1.1.0), a `GrafanaServiceAccount` minting its Viewer token, the `grafana-operator-oci` pin tightened from a floating `>=5.0.0` to `5.24.0` to guarantee that CRD, and the 4th HTTPRoute added to both edge policies. Verified by `helm template`, by unpacking the operator chart, and then **live on Kind** (CRD present, token minted, MCP handshake 200 in-cluster and through the edge, wrong-`Host` correctly 403). |
| 2026-08-21 | All four servers switched off. |

## On this platform

| Object | File |
|---|---|
| Kustomization `mcp-local` | [`kubernetes/clusters/local/mcp.yaml`](repo:homelab/kubernetes/clusters/local/mcp.yaml) |
| Cluster kustomization, where `- mcp.yaml` is commented out | [`kubernetes/clusters/local/kustomization.yaml`](repo:homelab/kubernetes/clusters/local/kustomization.yaml) |
| The four OCIRepositories | [`kubernetes/clusters/local/sources/oci/`](repo:homelab/kubernetes/clusters/local/sources/oci/) |
| MCP controllers directory and its `kustomization.yaml` | [`kubernetes/infra/controllers/mcp/`](repo:homelab/kubernetes/infra/controllers/mcp/) |
| Grafana configs kustomization, where the service account is commented out | [`kubernetes/infra/configs/observability/grafana/kustomization.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/kustomization.yaml) |
| Envoy Gateway configs kustomization, where the routes are commented out | [`kubernetes/infra/configs/envoy-gateway/kustomization.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/kustomization.yaml) |
| Hosts helper | [`scripts/setup-hosts.sh`](repo:homelab/scripts/setup-hosts.sh) |
| Parent controllers kustomization | [`kubernetes/infra/controllers/kustomization.yaml`](repo:homelab/kubernetes/infra/controllers/kustomization.yaml) |
| HelmRelease `victoria-metrics-mcp` | [`kubernetes/infra/controllers/mcp/victoria-metrics-mcp.yaml`](repo:homelab/kubernetes/infra/controllers/mcp/victoria-metrics-mcp.yaml) |
| HelmRelease `victoria-logs-mcp` | [`kubernetes/infra/controllers/mcp/victoria-logs-mcp.yaml`](repo:homelab/kubernetes/infra/controllers/mcp/victoria-logs-mcp.yaml) |
| HelmRelease `flux-operator-mcp` | [`kubernetes/infra/controllers/mcp/flux-operator-mcp.yaml`](repo:homelab/kubernetes/infra/controllers/mcp/flux-operator-mcp.yaml) |
| HelmRelease `grafana-mcp` | [`kubernetes/infra/controllers/mcp/grafana-mcp.yaml`](repo:homelab/kubernetes/infra/controllers/mcp/grafana-mcp.yaml) |
| The four HTTPRoutes | [`kubernetes/infra/configs/envoy-gateway/routes/mcp.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/mcp.yaml) |
| SecurityPolicy `admin-cidr-internal` | [`kubernetes/infra/configs/envoy-gateway/policies/security-admin-cidr.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/security-admin-cidr.yaml) |
| BackendTrafficPolicy `btp-admin` | [`kubernetes/infra/configs/envoy-gateway/policies/btp-admin.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/btp-admin.yaml) |
| `GrafanaServiceAccount` for the MCP token | [`kubernetes/infra/configs/observability/grafana/grafana-service-account-mcp.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/grafana-service-account-mcp.yaml) |
| Grafana CR, which sets anonymous access to Viewer | [`kubernetes/infra/configs/observability/grafana/grafana.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/grafana.yaml) |
| Keycloak ExternalSecret, the standard secret shape | [`kubernetes/infra/controllers/keycloak/external-secret.yaml`](repo:homelab/kubernetes/infra/controllers/keycloak/external-secret.yaml) |

## Limits

| Item | Limit |
|---|---|
| Rate limit on the MCP routes | 600 requests/minute per proxy replica (1200/min across the 2-replica fleet) |
| Caller authentication on the MCP endpoints | None. The admin CIDR fence is the only access control. |
| Grafana MCP probes | They prove only that the listener is bound, not that the server can reach Grafana. |
| Grafana MCP token | Not in OpenBAO and not reproducible from `openbao-bootstrap`. A fresh cluster gets a different value. |
| Flux MCP clusters | Single cluster only. Kubeconfig context switching is disabled. |

## Related

### On this site

- [Connect an AI client to the MCP servers](mcp-servers-connect.md): client configuration, the port-forward fallback, verification and troubleshooting.
- [ADR-062](../decisions/adr/ADR-062-staff-groups-sso/): the decision that made anonymous Grafana access Viewer.
- [Secrets](../security/secrets.md): the normal path of every other workload secret.

### External references

- [VictoriaMetrics MCP Docs](https://docs.victoriametrics.com/helm/victoria-metrics-mcp/)
- [VictoriaLogs MCP Docs](https://docs.victoriametrics.com/helm/victoria-logs-mcp/)
- [VM AI Tools Overview](https://docs.victoriametrics.com/ai-tools/)
- [Flux MCP Install Guide](https://fluxoperator.dev/docs/mcp/install/)
- [Flux MCP Tools Reference](https://fluxoperator.dev/docs/mcp/tools)
- [Flux MCP Helm Chart](https://fluxoperator.dev/docs/charts/flux-operator-mcp)
- [Flux MCP Configuration](https://fluxoperator.dev/docs/mcp/config)
- [Crush MCP Config Docs](https://charm.land/crush) (see MCP Servers section)
- [VictoriaMetrics MCP GitHub](https://github.com/VictoriaMetrics/mcp-victoriametrics)
- [VictoriaLogs MCP GitHub](https://github.com/VictoriaMetrics/mcp-victorialogs)
- [VM Agent Skills](https://github.com/VictoriaMetrics/skills)
- [Grafana MCP (mcp-grafana) GitHub](https://github.com/grafana/mcp-grafana)
- [Grafana Operator Docs](https://grafana.github.io/grafana-operator/)
