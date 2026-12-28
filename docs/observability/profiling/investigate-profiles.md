---
type: how-to
summary: "Open the flame graph behind a slow span, choose the profile type that answers a symptom, and find out why profiles are missing."
verified: "2026-12-28 homelab@958176b6"
---

# Investigate profiles

Go from a trace to the flame graph of the code that ran, or read profiles by service and time window. This page is for anyone who investigates a slow or leaking Go service. How Pyroscope is deployed and why the link exists are in [Continuous profiling with Pyroscope](README.md).

## Steps

One click from a span works on spans that carry `pyroscope.profile.id`: the root
server span of the non-Temporal services and of `mockpay`. For the four Temporal identities and
for non-CPU profile types, use the [manual pivot](#manual-pivot-temporal-non-cpu-types).

1. Open the trace through **VictoriaTraces (Tempo API)**: Explore, or a trace
   ID pasted into that datasource.
2. Expand the service's **root server span** and select **Profiles for this
   span**. The link queries `process_cpu` for `service_name` with the span's
   `pyroscope.profile.id` as span selector, so the flame graph is **that
   request's** CPU, not every request in the window.

## Manual pivot (Temporal, non-CPU types)

For the four Temporal identities (`order`, `order-worker`, `checkout`,
`checkout-worker`) and for memory, goroutine, mutex or block profiles, pivot by
hand (verified on Kind 2026-09-24):

1. In the trace, read the root server span's `service.name`, name and time range.
2. Explore → **Pyroscope** → profile type **process_cpu** → filter
   `service_name="<service>", span_name="<span name>"` and set the time range to
   **at least one upload interval around the span** (profiles are pushed in 15s
   chunks, so use ±30s; a window as short as the span usually matches nothing).
   The result is the CPU of **every request to that endpoint** in that window.
3. For the other profile types, drop `span_name`: only `process_cpu` carries it.

The Temporal identities have no `span_name` and no `pyroscope.profile.id`. Pivot on
`service_name` and the time window only.

## Viewing profiles

- **Grafana → Explore → Profiles** (Drilldown): all-services overview → service → flame
  graph → diff/comparison → top functions. The primary tool.
- **Direct UI**: `kubectl port-forward -n monitoring svc/pyroscope 4040:4040` →
  http://localhost:4040, or https://pyroscope.duynh.me through the edge (the `pyroscope` HTTPRoute).
- **local-stack**: http://localhost:4040 (Pyroscope) and Grafana's Explore → Pyroscope;
  every service pushes profiles every 15s without traffic, and a checkout adds CPU samples
  only for the services it reaches.

## Which profile answers what

| Symptom that brings you here | Profile type (Pyroscope) | What to read | Usual next step |
|---|---|---|---|
| p95/p99 latency up, CPU up | `process_cpu` (+ `span_name` for one endpoint) | the widest self-time frames; compare with a quiet window (diff view) | the hot function, then the trace of a slow request through it |
| memory climbs until OOMKilled or restart | `memory:inuse_space` / `inuse_objects` | who *holds* live bytes now; a frame that only grows is the leak | diff two windows an hour apart |
| GC CPU high, latency jittery, memory flat | `memory:alloc_space` / `alloc_objects` | who *allocates* most, even if freed: churn, not leak | cut the allocation in the hottest frame |
| goroutine count keeps rising, requests hang | `goroutine` | stacks piling up at one point: a channel nobody reads, a lock, a call with no deadline | fix the missing timeout/cancel on that stack |
| throughput flat while CPU stays low | `mutex:delay` (then `contentions`) | which lock goroutines wait on and for how long | shrink the critical section or shard the lock |
| same, but no lock shows up | `block:delay` (then `contentions`) | time parked on channels, `select`, `sync.Cond`, I/O | the producer/consumer on the other side |

Mutex and block are sampled (fraction and rate set centrally by `obsx`), so they
show *where* contention is and its share, not an exact count. Every type is
labelled with the same four identity labels, so a question can start from the
**Business** or **RED** board, move to the trace, and land here without renaming
anything.

## Verify

The flame graph that the link opens is **that request's** CPU. Verified on local-stack
2026-12-15 (Grafana 13.3.2, VictoriaTraces v0.13.0, Pyroscope 2.5.1): a `product`
server span opened a 20 ms CPU flame graph for span `679c3758a641110c`.

## Troubleshooting

| Symptom | Cause and fix |
|---------|---------------|
| No **Profiles for this span** button | Grafana shows it only on spans that carry `pyroscope.profile.id`. Use the [manual pivot](#manual-pivot-temporal-non-cpu-types). |
| Empty graph on a fast request | See [Empty graph on a fast request](#empty-graph-on-a-fast-request). |
| Empty graph, and `pyroscope.profile.id` is on the span | The ID is evidence, not proof: it is stamped even if the profiler never started. Check the series exists. |
| No profiles for a service | See [Profiles not appearing](#profiles-not-appearing). |

### Empty graph on a fast request

An empty graph is common on fast requests. The Go CPU profiler samples at
100 Hz, one sample per 10 ms of CPU. A request that burns less than that
usually gets no sample, even though the link is right: on local-stack (2026-12-15) a 1.3 ms
`product` request returned 0 samples and a 50 ms one returned one 10 ms sample.
For a fast endpoint, use the [manual pivot](#manual-pivot-temporal-non-cpu-types),
which sums every request in the window.

### Profiles not appearing

1. **Flag on?** Check the service env `PROFILING_ENABLED` and its startup log
   `Profiling initialized`. Upload failures are not in the JSON log stream:
   `obsx` prints them with the standard `log` package as plain
   `pyroscope: …` lines on stderr. Search the container output for them.
2. **Backend healthy?**
   ```bash
   kubectl get pods -n monitoring -l app.kubernetes.io/name=pyroscope
   kubectl logs  -n monitoring -l app.kubernetes.io/name=pyroscope --tail=100
   ```
3. **Endpoint reachable?** `PYROSCOPE_ENDPOINT` is `http://pyroscope.monitoring.svc.cluster.local:4040`.
4. **Storage/creds?** Secret `pyroscope-rustfs-credentials` exists in `monitoring`
   (ClusterExternalSecret `pyroscope-rustfs`) and the `pyroscope-profiles` bucket exists on RustFS
   (created at bring-up by the run-once `rustfs-setup-buckets-init` Job in namespace `rustfs`;
   the `*/30` RustFS bucket CronJob only keeps it present thereafter).
5. **Datasource healthy?** Grafana `Pyroscope` (Connections → Data sources).
6. **Alert**: `PyroscopeDown` fires when `up{job=~".*pyroscope.*"} == 0` for 5m.

## Related

- [Continuous profiling with Pyroscope](README.md): the deployment, the storage and the trace correlation behind these steps.
- [Application profiling](../instrumentation/profiling.md): the client contract, the labels and the `PROFILING_ENABLED` toggle.
- [PyroscopeDown](../../runbooks/observability/PyroscopeDown.md): the runbook for the alert.
