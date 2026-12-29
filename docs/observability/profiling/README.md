---
type: explanation
summary: "Explains how Pyroscope collects, stores and serves continuous profiles from the Go services, and how a profile is matched to a trace."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Continuous profiling with Pyroscope

Continuous, always-on profiling for the platform's Go services with **Grafana Pyroscope**, labelled to line up with traces (VictoriaTraces) and metrics (VictoriaMetrics) so a slow span can be matched to the flame graph of the code that ran during it. This page keeps the **platform view**: Pyroscope deployment, storage and Grafana. For service authors, [Application profiling](../instrumentation/profiling.md) is canonical for the client contract, and the procedures are in [Investigate profiles](investigate-profiles.md).

## Why it exists

### What continuous profiling measures

Profiling is the **fourth observability pillar** here, alongside metrics, logs, and
traces (see [Observability](../README.md)). Metrics tell you *that* a service is slow,
traces tell you *where* in the request path the time went, and **profiles tell you
*which line of code* burned the CPU or allocated the memory**. Every Go service pushes
pprof data to a central Pyroscope backend every 15 seconds. The data is queryable as
flame graphs in Grafana, can time-travel to any point in the retention window, and is
linked from traces: one click from a span, or by service and time window.

### Purpose

- **Attribute cost to code, in production.** Find the function/line responsible for CPU
  burn, heap growth, goroutine leaks, or lock contention, on live traffic and not a staged
  microbenchmark.
- **Close the trace → profile loop.** From a slow span, reach the flame graph of the
  code that executed during it. This is one click on most spans: see
  [Trace correlation](#trace-correlation-platform).
- **Catch regressions over time.** Because profiles are continuous and labelled, you can
  diff "today vs last week" or "version A vs version B" for a service. The same diffs
  serve cost analysis.
- **Keep durable history.** 7-day, S3-backed profiles survive pod restarts (no data loss like
  the old `emptyDir`). The metastore is PVC-backed.
- **Share one identity.** `OTEL_SERVICE_NAME` ties profiles to the same service's traces,
  logs, and metrics.
- **Budget overhead.** Profiling is sampling-based and is enabled continuously here.
  Its overhead has not been benchmarked on this platform: measure CPU and memory impact against the [application budget](../instrumentation/profiling.md#runtime-overhead)
  before claiming it is negligible for a workload.

## How it works

### Continuous profiling (concept)

Traditional profiling is *ad-hoc*: you reproduce a problem, attach a profiler, capture a
single snapshot, and analyze it offline. Continuous profiling adds two dimensions that
make it an observability signal rather than a debugging session:

- **Time**: data is collected continuously, so you can query the profile for *any past
  moment* (e.g. "CPU profile during yesterday's 14:05 latency spike"), not only now.
- **Metadata**: every profile is tagged with labels (`service_name`, namespace,
  environment, version), so you slice and compare the way you would a Prometheus query.

It is designed to run **always-on in production**, turning "profile when
something breaks" into "the profile is already there when something breaks."

The client side is in [Application profiling](../instrumentation/profiling.md): the
profile types table, `obsx.SetupProfiling()`, env vars, per-service wiring with the
`initProfiling` gate, mutex/block runtime sampling, and `pyroscope.profile.id` on spans.

### Architecture

Pyroscope uses a **push model**: each service's Go SDK sends pprof data directly to the
Pyroscope server every 15s. There is no scrape and no sidecar agent.

```mermaid
flowchart LR
    subgraph svc[Go services + 2 workers + mockpay]
      SDK["obsx.SetupProfiling<br/>pyroscope-go SDK"]
    end
    SDK -- "push pprof / 15s<br/>(service_name + labels)" --> PYRO["Pyroscope :4040<br/>(ns monitoring, single-binary)"]
    PYRO -- "profile blocks" --> S3[("RustFS S3<br/>pyroscope-profiles · 7d")]
    PYRO -- "v2 metastore (raft)" --> PVC[("PVC 10Gi")]
    PYRO --> GRAF["Grafana<br/>Explore Profiles"]
    TEMPO["VictoriaTraces<br/>(jaeger + tempo datasources)"] -- "Profiles for this span<br/>(tempo datasource, span selector)" --> PYRO
    PYRO -->|"ServiceMonitor /metrics"| VM["VictoriaMetrics<br/>(PyroscopeDown alert)"]
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef trace fill:#c5f6fa,color:#111,stroke:#0c8599;
    classDef profile fill:#f3d9fa,color:#111,stroke:#9c36b5;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class SDK service;
    class PYRO profile;
    class S3,PVC data;
    class GRAF platform;
    class TEMPO trace;
    class VM metric;
```

Pyroscope is deployed in **v2 single-binary mode** (one pod runs all components). The
chart also supports a microservices mode (separate distributor / segment-writer /
metastore / compaction-worker / query-frontend / query-backend deployments) for
horizontal scale, which is overkill for this platform. Profiles are stored as **blocks**
(Parquet tables + a TSDB index for series + a symbols table) on **object storage**; the
local PVC holds the v2 metastore (raft) and scratch. Persistent storage protects
committed state across ordinary pod replacement; it does not guarantee delivery
of every in-flight profile or survival of volume/object-store loss.

### Trace correlation (platform)

Grafana implements `tracesToProfiles` on the **Tempo** datasource type only. The
Jaeger type that VictoriaTraces is normally queried through supports
`tracesToLogsV2`, `tracesToMetrics`, `nodeGraph` and `traceIdTimeParams`, and
nothing else. Retiring Tempo ([RFC-0027](../../decisions/rfc/RFC-0027/README.md))
therefore removed the one-click link. It is back through a second datasource on
the same store:

| Datasource | uid | Type | Path | Role |
|---|---|---|---|---|
| VictoriaTraces | `victoriatraces` | `jaeger` | `/select/jaeger` | default trace view; logs and metrics links |
| VictoriaTraces (Tempo API) | `victoriatraces-tempo` | `tempo` | `/select/tempo` | **Profiles for this span**; logs link |

VictoriaTraces' Tempo HTTP API is **experimental** (v0.9.4 and later; the
platform runs v0.13.0). The Jaeger datasource stays the default, so a break in
that API costs only the profile link; row C17 of the local-stack gate probes it.

The link queries `process_cpu` for `service_name` with the span's
`pyroscope.profile.id` as span selector. Grafana shows the button only on spans that
carry `pyroscope.profile.id`: the root server span of the non-Temporal services and of `mockpay`.
The four Temporal identities (`order`, `order-worker`, `checkout`, `checkout-worker`)
and the memory, goroutine, mutex and block profiles need a pivot by hand. Both
procedures are in [Investigate profiles](investigate-profiles.md).

## On this platform

| Object | File |
|--------|------|
| Pyroscope HelmRelease | [`kubernetes/infra/controllers/profiling/pyroscope/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/profiling/pyroscope/helmrelease.yaml) |

### What this platform applies

Verified inventory of the actual deployment:

| Area | Applied |
|---|---|
| **Backend** | Grafana Pyroscope `2.5.1` (official Helm chart `2.5.1`), single-binary, v2 storage, `fullnameOverride: pyroscope`, ns `monitoring`; the chart's Alloy is off because every service pushes through its SDK |
| **Block storage** | RustFS S3 `rustfs-svc.rustfs.svc.cluster.local:9000`, bucket `pyroscope-profiles`, `force_path_style` + `insecure` (plain HTTP in-cluster), `limits.retention_period: 168h` (7d, matches VM/VictoriaTraces). On v2 storage the metastore drops partitions older than this, after a 6h cleanup grace. The v1 key `compactor_blocks_retention_period` has no effect on v2 and left the 31d default in force until this setting replaced it |
| **Metastore** | PVC `10Gi` (`standard`) for the v2 raft metastore; survives restarts |
| **Credentials** | `pyroscope-rustfs` `ClusterExternalSecret` → `pyroscope-rustfs-credentials` (from OpenBAO); bucket created at bring-up by the run-once `rustfs-setup-buckets-init` Job (idempotently kept present by the `*/30` RustFS bucket CronJob) |
| **Security** | `runAsNonRoot`, `runAsUser: 10001`, `allowPrivilegeEscalation: false`, drop `ALL` caps, `seccompProfile: RuntimeDefault` |
| **Self-monitoring** | `serviceMonitor.enabled: true`; `PyroscopeDown` alert: `up{job=~".*pyroscope.*"} == 0` for 5m |
| **Resources** | requests `100m` / `256Mi`, limit `512Mi` |
| **Access** | Grafana datasource `Pyroscope` (`uid: pyroscope`, type `grafana-pyroscope-datasource`, `http://pyroscope.monitoring.svc.cluster.local:4040`); the `pyroscope` HTTPRoute `pyroscope.duynh.me` |
| **Client** | `obsx.SetupProfiling()` (`duynhlab/pkg`, `pyroscope-go` SDK, push model) in every Go service, both workers and `mockpay`; **on by default** (`PROFILING_ENABLED=true`, `PYROSCOPE_ENDPOINT=http://pyroscope.monitoring.svc.cluster.local:4040`), in the cluster **and** in local-stack (`PROFILING_ENABLED=true`) |
| **local-stack** | `grafana/pyroscope:2.5.1` container + Grafana Pyroscope datasource; `PROFILING_ENABLED: "true"` in the `x-svc-env` anchor; storage is a named volume (`pyroscope-data`, removed by `down -v`), no S3, default 31d retention. Series carry only `service_name` and `deployment_environment=local`: compose sets no `service.namespace` or `service.version` (measured 2026-12-15) |
| **Correlation** | Per-span `pyroscope.profile.id` (`otel-profiling-go`) + matching `service_name` label. One-click **Profiles for this span** through the `victoriatraces-tempo` datasource (VictoriaTraces' Tempo API): see [Trace correlation](#trace-correlation-platform) |

Per-service env vars and the `PROFILING_ENABLED` toggle are in
[Application profiling § Configuration](../instrumentation/profiling.md#configuration).

### Migration history

The deployment was migrated from a hand-vendored raw manifest (`pyroscope/pyroscope:latest`, `emptyDir`
with 24h TTL so profiles vanished on restart, an unmounted legacy ConfigMap, no
`securityContext`, no `ServiceMonitor`) to the official Helm chart with durable S3
storage, a persistent metastore, PSS-restricted security, and self-monitoring.

## Limits

| Item | Limit |
|------|-------|
| The Temporal identities | They have no `span_name` and no `pyroscope.profile.id`: obsx cannot wrap their replay-safe tracer provider ([Application profiling § Trace correlation](../instrumentation/profiling.md#trace-correlation-app-side)). Pivot on `service_name` and the time window only. |
| `pyroscope.profile.id` on a span | It is evidence, not proof. The tracer wrapper stamps it whenever the profiling flag is on, even if the profiler never started. mockpay's spans carried it while Pyroscope had no `mockpay` series at all, until payment v2.4.1 started its profiler. |
| VictoriaTraces' Tempo HTTP API | Experimental. A break in that API costs only the profile link. |
| Retention | 7 days in the cluster, default 31d in local-stack. |
| Durability | Persistent storage does not guarantee delivery of every in-flight profile or survival of volume/object-store loss. |

## Alternatives

### Traditional (ad-hoc) profiling

| | Traditional (pprof on demand) | Continuous (Pyroscope) |
|---|---|---|
| When | Reproduce, then capture a snapshot | Always-on, every 15s |
| History | Only "now" | Query any point in the 7d window |
| Context | Bare profile | Labelled (`service_name`, ns, env, version) |
| Correlation | Manual | One click from a span (span selector), labels match traces |
| Prod use | Risky / manual | Designed for it; overhead not benchmarked here |

### eBPF auto-instrumentation

The platform uses SDK push.

| | SDK push (pyroscope-go) | eBPF agent (Grafana Alloy) |
|---|---|---|
| Setup | Import the SDK, set 2 env vars | DaemonSet, kernel privileges |
| Granularity | Rich Go runtime profiles (alloc/mutex/block/goroutine) | CPU, for the languages the profiler supports |
| Code change | Yes (one helper) | Zero |
| Fit here | Yes: Go-only fleet, already wired via `obsx` | Better for polyglot / unowned binaries |

**ClickHouse needs neither.** It is a C++ server that ships its own
sampling profiler, writing per-`query_id` CPU and memory stacks to
`system.trace_log`. An eBPF agent cannot give that attribution. How to read it:
[Profiling ClickHouse](../../databases/clickhouse/profiling.md).

### Microservices mode

The platform runs single-binary (one pod, simplest to operate). Microservices mode
scales the read/write paths independently and is the choice once ingest or query volume
outgrows one pod.

## Related

### On this site

- [Investigate profiles](investigate-profiles.md): open a flame graph from a span, choose a profile type, and find missing profiles.
- [Application profiling](../instrumentation/profiling.md): the client contract for service authors.
- [Profiling ClickHouse](../../databases/clickhouse/profiling.md): the sampling profiler that ClickHouse ships.

### External references

- [Grafana Pyroscope docs](https://grafana.com/docs/pyroscope/latest/)
- [Pyroscope v2 architecture & deployment modes](https://grafana.com/docs/pyroscope/latest/reference-pyroscope-v2-architecture/)
- [Available profile types](https://grafana.com/docs/pyroscope/latest/configure-client/profile-types/)
- [pyroscope-go SDK](https://github.com/grafana/pyroscope-go)
- [otel-profiling-go (span profiles)](https://github.com/grafana/otel-profiling-go)
- [Traces to profiles](https://grafana.com/docs/grafana/latest/datasources/pyroscope/configure-traces-to-profiles/)
