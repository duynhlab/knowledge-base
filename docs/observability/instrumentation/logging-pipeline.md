---
type: explanation
summary: "Go services and workers use the slogx facade to emit structured JSON events."
verified: ""
---

# Logging pipeline

This page explains how a log record travels from a Go service or worker, through the `logger/slogx` facade, to stdout and OTLP. The [application logging contract](logs.md) defines the JSON shape, levels and event names.

## How it works

### Shared logging through slogx

Every service and worker logs through the shared **`logger/slogx`** facade. It is a
context-first API over the standard library's `slog`. Each call builds **one**
record, redacts it **once**, and renders it to two sinks: the JSON envelope on
stdout and an OTLP log record (see [OpenTelemetry integration](#opentelemetry-integration)).

The same redacted record is exported over OTLP by the facade's second sink, and the
collector's `logs` pipeline writes it to **both** VictoriaLogs and ClickHouse. The two
are retention tiers, not a mistake: 7 days of LogsQL for ops, 90 days of SQL for
questions that cross days.

### The `slogx` logger

All services build the logger from the shared facade (`github.com/duynhlab/pkg/logger/slogx`):

- **JSON envelope** on stdout: `timestamp` (ISO8601, UTC, millisecond), `level`
  (lowercase: `trace|debug|info|warn|error|fatal`), `caller` (`<dir>/<file>.go:<line>`),
  `message`, then the record's attributes, then `trace_id` / `span_id` when the `ctx`
  carries a valid span.
- Level parsed from `LOG_LEVEL` (`debug|info|warn|error`; `trace` is accepted for local
  investigation); anything else means `info`.
- Every emission takes a `context.Context` (`Info(ctx, msg, attrs…)`); correlation
  comes from that `ctx`, never from bound fields.
- `slogx.FromContext` / `slogx.WithContext` carry a logger through code that receives
  only a context; `slogx.SetDefault` installs the configured logger as the fallback.
- `Logger.Slog()` hands the same handler chain (redaction, level gate, both sinks) to
  shared middleware and SDK bridges that need a `*slog.Logger`.
- `Logger.Fatal` is for bootstrap failures only: it writes the record, calls the
  configured `Flush`, and exits with status 1.

**Service wiring** (as built in the service `cmd/main.go` files; inventory mounts
`Logging` and `Recovery` but not `Tracing`, and only services that serve gRPC call
`grpcx.NewServer`, so user and checkout do not):

```go
logger := slogx.New(slogx.Config{Level: cfg.Logging.Level})
slogx.SetDefault(logger)

obs, err := obsx.SetupObservability(ctx, obsx.ConfigFromEnv())
if err != nil {
    logger.Warn(ctx, "Failed to initialize OpenTelemetry", slogx.Err(err))
} else {
    // The OTLP sink reads the global logger provider obsx installed; the
    // rebuild only wires Flush, so a Fatal record is exported before exit.
    logger = slogx.New(slogx.Config{Level: cfg.Logging.Level, Flush: obs.ForceFlush})
    slogx.SetDefault(logger)
}

r := gin.New() // not gin.Default: its logger and recovery bypass the facade
r.Use(httpmw.Tracing(serviceName))
r.Use(httpmw.Logging(logger.Slog()))
r.Use(httpmw.Recovery(logger.Slog()))

grpcSrv, _ := grpcx.NewServer(logger.Slog())
// order and checkout: temporalx.Dial(..., temporalx.WithLogger(logger.Slog()))
```

Business code logs through `slogx.FromContext(ctx)` or an injected `*slogx.Logger`,
always passing the request `ctx`.

### OpenTelemetry integration

- **One record, two sinks:** the facade's handler chain is redaction → one level gate → {JSON stdout, OTel slog bridge}. The bridge reads the global logger provider `pkg/obsx` installs, whose batching processor ships records over OTLP (`otlploghttp`) to the OpenTelemetry Collector. No service constructs a provider or exporter.
- **`OTEL_LOGS_ENABLED`** gates the exporter (enabled fleet-wide since RFC-0014 P4). With it off the global provider is a no-op and the OTLP sink is skipped. See [Application observability](./README.md#environment-variables).
- **Flush:** services pass `obs.ForceFlush` as `slogx.Config.Flush`, so a `Fatal` record is exported before exit, and write `process.stopped` before the OTel SDK shutdown (see [Graceful shutdown](../../services/graceful-shutdown.md)).
- App pods carry `platform.duynhlab.dev/otlp-logs=true` and are **excluded** from Vector. This is the double-ingest guard. Full pipeline: [Logging (platform)](../logging/README.md).

## On this platform

**Current status (RFC-0031 Phase 3, 2026-09-24):** all ten services, `order-worker`,
`checkout-worker` and `mockpay` pin `logger/slogx` v0.2.0, and no release image links
`go.uber.org/zap`, otelzap, `zerolog` or `clog`. `zapx`, `zerolog` and `clog` are
retired from `duynhlab/pkg` (their tags still resolve). The OTLP branch goes through the
global logger provider `obsx` installs to the OpenTelemetry Collector, which exports to
**two** stores: **VictoriaLogs** (7-day ops retention, LogsQL) and **ClickHouse**
`otel_logs` (90-day SQL, [ADR-023](../../decisions/adr/ADR-023-clickhouse-observability-olap/)).
Stdout is still emitted for `kubectl logs`.

The logger is `github.com/duynhlab/pkg/logger/slogx` v0.3.0 (fleet-wide since 2026-09-24,
RFC-0031 Phase 3; v0.3.0 train 2026-09-25; see
[ADR-070](../../decisions/adr/ADR-070-logging-facade-and-event-catalog/)). One redacted
record goes to the JSON envelope on stdout, and to OTLP logs when
`OTEL_LOGS_ENABLED=true` ([ADR-071](../../decisions/adr/ADR-071-telemetry-event-data-contract/)).
Correlation uses `trace_id` / `span_id` from the span in the `ctx` passed to each call.

Scope and shared bootstrap rules: [Application observability](./README.md).

### What changed for stored queries at the cutover

The six envelope keys (`timestamp`, `level`, `message`, `caller`, `trace_id`, `span_id`) are reserved. The
first five are what `zapx` emitted, so queries on them survived untouched; `span_id`
on stdout is new (the zap era wrote only `trace_id` there).
The error field changed: `zap.Error(err)` wrote one string field `error`;
`slogx.Err(err)` writes two flat fields, `error.type` (the Go type, the
low-cardinality label the span also carries) and `exception.message` (the text, redacted
and bounded; `error.message` until slogx v0.3.0, when the deprecated upstream key was
retired). A panel, alert or saved LogsQL filter matching `error` as a string must
use `exception.message`, or better `error.type`. The access record moved from
`method`/`path`/`status`/`duration`/`client_ip`/`user_agent` to the semconv keys in
[§ Access-log policy](logs.md#access-log-policy). Two levels joined the four: `trace`
(severity 1) and `fatal` (21); on OTLP the severity *number* is the field to filter,
because the bridge writes severity text with the standard library's spelling, which
has no name for those two.

### Migration history

RFC-0031 Phase 3 (2026-09-24) moved every service and worker from `zapx` to
`logger/slogx` in one release train and removed `zapx`, `zerolog` and `clog` from
`duynhlab/pkg`; stdout envelope keys were kept, the error and access-record fields
changed (see [What changed for stored queries at the cutover](#what-changed-for-stored-queries-at-the-cutover)).

Pre-P4 library migrations (RFC-0014 P4 converged the fleet on `zapx`, historical):

| Service | Logger | Was |
|---------|--------|-----|
| **auth** | zapx | zerolog |
| **cart** | zapx | clog |
| **product** | zapx | zap (reference impl) |
| **order** | zapx | zap |
| **review** | zapx | zap |
| **notification** | zapx | zap |
| **shipping** | zapx | zap |
| **user** | zapx | zap |
| **payment** | zapx | zap |
| **checkout** | zapx | zap |

Before RFC-0014 P4, three loggers coexisted (zap, clog, zerolog). The otelzap tee needed one uniform zap core. Converging removes field-shape divergence (`msg` vs `message`, Unix vs ISO8601 time).

## Related

- [Application logging](logs.md): log format, levels, record fields, event catalog and access-log policy
- [Logging (platform)](../logging/README.md): dual-path ingest (OTLP + Vector) into **two** stores, VictoriaLogs (7d, LogsQL) and ClickHouse `otel_logs` (90d, SQL)
- [Application observability](./README.md): middleware order, env, `obsx`
- [RFC-0014](../../decisions/rfc/RFC-0014/): observability standardization
- [RFC-0031](../../decisions/rfc/RFC-0031/) (Implemented 2026-09-25): logging and telemetry overhaul
- [ADR-070](../../decisions/adr/ADR-070-logging-facade-and-event-catalog/): slog facade, event catalog
- [ADR-071](../../decisions/adr/ADR-071-telemetry-event-data-contract/): access/event schema, privacy
