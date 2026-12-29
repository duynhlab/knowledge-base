---
type: hub
summary: "Investigate a slow checkout by connecting metrics, logs, traces and profiles."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Observability

Checkout latency doubled, but the error rate barely moved. How do you find where the time went? Follow one slow request from the first change on a dashboard to the span and code path that explain it.

## Chapters

1. [Signals and context](opentelemetry/fundamentals.md) — See how a trace ID follows a request across services.
2. [Collector pipelines](opentelemetry/collector.md) — Trace telemetry from the application to its storage backend.
3. [Metrics](metrics/README.md) — Narrow the slowdown to a service, route and time window.
4. [Logs](logging/README.md) — Find the events that occurred during that window.
5. [Traces](tracing/README.md) — Compare spans to locate the operation that took the most time.
6. [Alerting](alerting/README.md) — Decide which user impact warrants a notification.

## Follow one slow request

Start with the affected service and time window. Find a slow trace, then use its `trace_id` to read the relevant logs. If a database call accounts for most of the delay, check [query telemetry](../databases/postgresql/monitoring/query-telemetry.md). If the time is inside the application, compare a profile over the same interval.

## Reference

### Architecture

Follow the [signal paths](diagrams/README.md#signal-flow-and-retention) or check [retention](stack.md#the-four-pillars), [component versions](stack.md#component-inventory) and [correlation rules](stack.md#correlation-connecting-the-pillars).

### Deployment

Use the [delivery checklist](stack.md#deployment), [access commands](stack.md#quick-start-accessing-the-stack) and [telemetry checks](stack.md#verify-telemetry) to confirm the example setup.

### Dashboards and alerts

The [stack directory](stack.md#index-counts-and-scope) links to dashboards and runbooks. For a firing alert, open the [alert catalog](alerting/alert-catalog.md).

## Hands-on labs

1. [Instrument a Go service](instrumentation/implement-in-go.md) — Send a request and check the telemetry it produces.
2. [Read a profile](profiling/investigate-profiles.md) — Identify which functions account for the observed cost.
