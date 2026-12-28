---
type: reference
summary: "Cluster metrics expose resource utilization, saturation and errors across Kubernetes infrastructure."
verified: "2026-12-28 homelab@958176b6"
---

# Infrastructure metrics (USE)

The **infrastructure layer** of the metrics pillar: the health and resource
behaviour of the cluster itself (pods, nodes, workloads, network, and the API
server), measured with the **USE method** (Utilization, Saturation, Errors). For
methodology theory, the stack, and the other layers, start at the
[metrics hub](README.md).

## Infrastructure utilization, saturation and errors

| Item | Value |
|---|---|
| Source | kube-state-metrics, kubelet cAdvisor, the `up` synthetic metric, the API server and CoreDNS endpoints |
| Method | USE: Utilization, Saturation, Errors per resource |
| Scope | Pods, nodes, PVC/disk, network, workloads, API server |
| Rules | USE alerts + recording rules in VMAlert (see [Where it lives](#where-it-lives)) |
| Environment note | Some control-plane components are scoped out on Kind (see [Not covered](#not-covered-scoped-out-for-kind)) |

Infrastructure is resource-driven, so it is measured with **USE** rather than
RED: for each resource, *how much is in use* (Utilization), *how much demand is
queued/contended* (Saturation), and *what is failing* (Errors). These roll up
into the Four Golden Signals alongside the application RED metrics. Most series
come from **kube-state-metrics** (object state) and the **`up`** metric VMAgent
synthesizes per scrape target.

## Kubernetes metrics

| Metric | Type | Labels | Purpose |
|--------|------|--------|---------|
| `up` | Gauge | `job`, `app`, `namespace`, `instance` | Target reachability: `1` up / `0` down; `count()` for healthy instances |
| `kube_pod_container_status_restarts_total` | Counter | `exported_namespace`, `exported_pod`, `exported_container` | Container restarts: frequent restarts ⇒ OOM/crash |

The scrape sets `namespace`, `pod` and `container` to the kube-state-metrics pod
itself. The workload that a series describes is in the `exported_*` labels.

kube-state-metrics additionally exposes object-level series (pod phase, node
conditions, PVC capacity, HPA status, job state, deployment replicas) consumed by
the USE alerts below.

## USE method coverage

| Resource | Utilization | Saturation | Errors |
|----------|:-----------:|:----------:|:------:|
| **Pod CPU** | Yes: throttling % | Yes: CFS periods | Yes: OOMKill |
| **Pod Memory** | Yes: near-limit % | Yes: working set vs limit | Yes: OOMKill |
| **Node** | Yes: KSM conditions | Yes: pressure flags | Yes: NotReady |
| **PVC / Disk** | Rules deployed, no data on Kind | Rules deployed, no data on Kind | Rules deployed, no data on Kind |
| **Network** | Yes: RX/TX recording rules | n/a | Yes: error rate |
| **K8s Workloads** | Yes: replica status | Yes: HPA maxed | Yes: job failures, mismatch |
| **API Server** | Yes: CPU, memory | Yes: inflight requests | Yes: 5xx rate |
| **PostgreSQL** | Yes: connections, TPS, cache hit | Yes: connection saturation, locks | Yes: replication lag, offline |
| **Valkey / Redis** | Yes: memory ratio | Yes: evictions, connections | Yes: down, rejected |

**Note:** The backing alert/recording rules per resource (exact files + counts) are in
the [Alert Catalog](../alerting/alert-catalog.md). See
[Where it lives](#where-it-lives). Request-driven microservices use **RED**, not USE
(see [Application metrics (RED)](metrics-apps.md)); database and cache USE detail lives in
the [databases layer](../../databases/postgresql/monitoring/README.md).

## Go process vs container (cAdvisor) metrics

The microservices dashboard's memory panels show **Go process** metrics
(from the Go runtime), **not** Kubernetes container metrics. It has no CPU panel. For container-level
figures (full RSS, CPU vs limits, network, disk I/O), cAdvisor in the kubelet is
the source.

| Aspect | Go process metrics | Container metrics (cAdvisor) |
|--------|-------------------|------------------------------|
| **Source** | OpenTelemetry Go runtime instrumentation | cAdvisor in kubelet |
| **Scope** | Go process only | Whole container (app + OS) |
| **Memory** | All memory the Go runtime manages: heap, stacks and its own structures | Container RSS, cache, buffers |
| **CPU** | Not available | Container CPU vs limits |
| **Network / Disk I/O** | Not available | TX/RX, read/write bytes |

The "Total Network Traffic per Service" panel therefore measures HTTP body size
only (via `http_server_request_body_size_bytes` / `http_server_response_body_size_bytes`), missing TCP/HTTP
headers and TLS overhead.

## Where it lives

Infrastructure alert and recording rules are owned by the alerting docs. The
authoritative, per-domain index (exact files under the two folders below, with
counts and production impact) is the [Alert Catalog](../alerting/alert-catalog.md):

- [Kubernetes](../alerting/alert-catalog.md#kubernetes): nodes, workloads, pods, API server, control plane, network
- [Valkey cache](../alerting/alert-catalog.md#valkey-cache)

| Object | File |
|---|---|
| Kubernetes alert and recording rules (`prometheusrules/kubernetes/`) | [`kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/kubernetes/) |
| Valkey alert and recording rules (`prometheusrules/valkey/`) | [`kubernetes/infra/configs/observability/metrics/prometheusrules/valkey/`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/valkey/) |

Database manifests are indexed in the
[databases layer](../../databases/postgresql/monitoring/README.md); application RED manifests in
[Application metrics (RED)](metrics-apps.md#where-it-lives). Runbooks:
[Kubernetes runbooks](../../runbooks/kubernetes/README.md) and
[Valkey runbooks](../../runbooks/valkey/README.md).

## Limits

### Not covered (scoped out for Kind)

| Item | Limit |
|----------|--------|
| **etcd** | kubeadm binds its metrics to `127.0.0.1` on the node, so vmagent cannot reach them |
| **scheduler / controller-manager** | kubeadm binds both to `127.0.0.1` on the node, so vmagent cannot reach them |
| **node_exporter** | Kind nodes are Docker containers; KSM conditions used instead |
| **PVC usage** | The kubelet reports no volume statistics for Kind's local-path volumes, so the PVC alerts have no data |

These are tracked for a production cluster: node_exporter (real node CPU/mem/disk
I/O), etcd (leader elections, proposal latency, DB size) and
scheduler/controller-manager. The etcd alert rules are already deployed and have no
data here.

These are covered here: the kubelet through `VMNodeScrape` (cAdvisor container
metrics plus the volume-stats scrape), CoreDNS, the Envoy Gateway edge, and
cert-manager certificate expiry.
See the [Alert Catalog](../alerting/alert-catalog.md).

## Related

- [Metrics hub](README.md)
- [Application metrics (RED)](metrics-apps.md)
- [Database metrics](../../databases/postgresql/monitoring/README.md)
- [VictoriaMetrics Operator Stack](victoriametrics.md)
- [PromQL guide](promql-guide.md)
- [SLO Documentation](../../reliability/slo/README.md)
- [Grafana Dashboard Guide](../grafana/dashboard-reference.md)
