---
type: hub
summary: "Connect metrics, logs, traces and profiles, then turn them into objectives and alerts."
verified: "2026-12-30 homelab@95b11f43"
---

# Observability

Checkout latency doubled, but the error rate barely moved. How do you find where the time went? Follow one slow request from the first change on a dashboard to the span and code path that explain it.

## Chapters

Chapters 1 to 6 collect and read the signals. Chapters 7 to 9 decide which of them matter to a user.

1. [OpenTelemetry fundamentals](opentelemetry/fundamentals.md) — See how a trace ID follows a request across services.
2. [Telemetry pipeline](opentelemetry/collector.md) — Trace telemetry from the application to its storage backend.
3. [Metrics](metrics/README.md) — Narrow the slowdown to a service, route and time window.
4. [Logs](logging/README.md) — Find the events that occurred during that window.
5. [Traces](tracing/README.md) — Compare spans to locate the operation that took the most time.
6. [Profiles](profiling/README.md) — Find the function that used the time inside that operation.
7. [SLOs and error budgets](slo/fundamentals.md) — Define a good request and how many bad ones the service can afford.
8. [SLO rules with Sloth](slo/README.md) — See how an objective becomes recording rules on the platform.
9. [Alerting](alerting/README.md) — Decide which user impact warrants a notification.

When an alert fires, an assistant can help you [collect and check the evidence](../ai/investigate-an-incident.md).

## Follow one slow request

Start with the affected service and time window. Find a slow trace, then use its `trace_id` to read the relevant logs. If a database call accounts for most of the delay, check [query telemetry](../databases/postgresql/monitoring/query-telemetry.md). If the time is inside the application, compare a profile over the same interval.

## How much failure can the service absorb?

For a request-based target of 99.9% over 100,000 eligible requests, 100 can fail and still meet the target. If 80 have already failed, only 20 remain at that volume. A test that passes over a short interval cannot tell you how many failures occurred earlier in the window.

## Reference

### Stack

Follow the [signal paths](diagrams/README.md#signal-flow-and-retention) or check [retention](stack.md#the-four-pillars), [component versions](stack.md#component-inventory) and [correlation rules](stack.md#correlation-connecting-the-pillars). The [access commands](stack.md#quick-start-accessing-the-stack) and [telemetry checks](stack.md#verify-telemetry) confirm the example setup.

### SLOs and alerts

Compare the [service targets](slo/service-slos.md) with the [burn-rate alerts](alerting/slo-burn-rate-alerts.md), and read the [error budget policy](slo/error-budget-policy.md). For a firing alert, open the [alert catalog](alerting/alert-catalog.md).

## Hands-on labs

1. [Instrument a Go service](instrumentation/implement-in-go.md) — Send a request and check the telemetry it produces.
2. [Read a profile](profiling/investigate-profiles.md) — Identify which functions account for the observed cost.
3. [Set up an SLO](slo/getting-started.md) — Choose the good and total events for one service.
