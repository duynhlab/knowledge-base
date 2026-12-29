---
type: reference
summary: "Look up the tags of the shared Go modules: the newest tag of each module, the logger era of each tag line and what every release carried."
verified: ""
---

# Release history of `pkg`

This page is the tag ledger of the shared Go library `pkg`: the newest tag of each module, which logger each tag line pairs with, and what every release carried. It is for anyone who pins, bumps or audits a module version. What the modules do, who imports them and how to release one are in [Shared Go library `pkg`](./pkg.md).

## Conventions

There are two tag sequences, not one. The single-module line ended when the repository split. Per-module numbering continues from it, which is why the first per-module tag is `v0.36.0` rather than `v0.1.0`.

| Sequence | Module path | State |
|----------|-------------|-------|
| Per-module tags | `github.com/duynhlab/pkg/<module>` | Live. Each module moves on its own release line. |
| Single-module line | `github.com/duynhlab/pkg` | Frozen at `v0.35.0` (2026-08-06). **No plain `v0.36.x` tag exists.** |

In the tables, a tag line that lists several versions lists its modules in the same order. Rows run from the newest release to the oldest. Dates are ISO dates.

## Newest tags

The newest tag of each module on 2026-12-29:

| Module | Newest tag | Note |
|--------|------------|------|
| `obsx` | `v0.49.0` | pyroscope-go v1.5.0 |
| `temporalx`, `httpmw`, `grpcx` | `v0.46.0`, `v0.5.0`, `v0.39.0` | Workload profile labels |
| `authmw` | `v0.39.0` | None |
| `dbx` | `v0.40.1` | None |
| `migratex` | `v0.39.0` | None |
| `httpx` `idempotency` `proto` | `v0.38.0` | None |
| `flagx` | `v0.37.0` | None |
| `logger/slogx` | `v0.4.0` | None |

The last tag common to all 12 modules is the **Go 1.27.1 line** of 2026-10-01 (see [Per-module tags](#per-module-tags)).

**Note:** `obsx` `v0.39.1` is a mis-tag identical to `v0.39.0`. Never pin it.

## Which logger each tag line belongs to

The logging cutover split several modules into a zap-era and a slog-era tag line. Every tag below still resolves through the module proxy, so an old service pin keeps building. It builds only against modules of the same era: a zap-era adapter needs a `*zap.Logger`, and the zap bridge it relies on (`obsx.ZapCore`, `obsx.TraceContext`) exists only up to `obsx` v0.44.x.

| Module | Zap era, pairs with `logger/zapx` | Slog era, pairs with `logger/slogx` |
|--------|------------------------------------|--------------------------------------|
| `obsx` | up to `v0.44.1` (`ZapCore`, `TraceContext(ctx) zap.Field`, `otelzap`) | `v0.45.0` onward (`ForceFlush`, no zap) |
| `httpmw` | `v0.1.0` to `v0.1.2` (`Logging(*zap.Logger, ...)`) | `v0.2.0` onward |
| `grpcx` | up to `v0.36.3` (`NewServer(*zap.Logger, ...)`) | `v0.37.0` onward |
| `temporalx` | `v0.39.0` to `v0.39.2` (`WithLogger(*zap.Logger)`; earlier tags have no `WithLogger`) | `v0.40.0` onward |
| `logger/zapx` | `v0.36.0` to `v0.36.1` (retired) | None |
| `logger/zerolog`, `logger/clog` | `v0.36.0` to `v0.36.2` (retired; no per-module tag ever had a consumer) | None |
| `logger/slogx` | None | `v0.1.0` onward |

Before the split, the zap logger lived in the single module (`zapx` since `v0.5.0`). Those `github.com/duynhlab/pkg` tags resolve too.

## Per-module tags

| Tag line | Modules | Date | What it carried |
|-----|---------|------|-----------------|
| `v0.46.0`, `v0.5.0`, `v0.39.0` | `temporalx`, `httpmw`, `grpcx` | 2026-12-15 | Workload profile labels (pkg #137, ADR-074 amendment): `temporalx.NewWorker` runs each activity under the pprof label `temporal_activity`. `httpmw.Tracing` and `grpcx.NewServer` copy the baggage member `k6.test_run_id` into `k6_test_run_id` when `PROFILING_K6_RUN_LABEL=true`. `httpmw.Transport` now drops every baggage member before a provider call (ADR-075). |
| `v0.49.0` | `obsx` | 2026-12-15 | pyroscope-go v1.3.1 → v1.5.0 and otel-profiling-go v0.6.0 → v0.7.0 (pkg #136). The goroutine profile is uploaded as `goroutine`, so its Pyroscope type ID becomes `goroutine:goroutine:count:goroutine:count` and the old `goroutines` series stops at deploy. The `otel.scope.*` / `process.runtime.*` labels of the SDK (added in v1.4.0) stay out of the stored series on Pyroscope 2.5.1 (probe on local-stack, 2026-12-15). Takes `klauspost/compress` v1.20.2 (CVE-2026-116591). |
| `v0.39.0` | `authmw` | 2026-10-23 | 401 responses carry code `UNAUTHORIZED` and 503 responses `AUTH_UNAVAILABLE`, which matches the shared error envelope ([service communication](./communication.md)). |
| `v0.39.0` → `v0.40.1` | `dbx` | 2026-10-21 → 2026-10-22 | `v0.39.0` evicts dead connections at acquire (pkg #125). `v0.40.0` bounds connect time and pool health checks (#126). `v0.40.1` peeks the socket without the read lock of the descriptor: `v0.39.0` to `v0.40.0` could hang an acquire behind the background reader of pgconn (#127). Pin `v0.40.1` or later. |
| `v0.38.0` → `v0.39.0` | `migratex` | 2026-10-06 → 2026-10-12 | `v0.38.0` added `WithSetRole` (#120). `v0.38.1` kept the password out of DSN parse errors (#121). `v0.39.0` removes `WithSetRole` again (breaking, #123): the jobs of the platform and pgroles own the role switch of the migrator, and `Run` returns to its v0.37 signature. |
| `v0.48.0`, `v0.45.0`, `v0.38.0`, `v0.37.0`, `v0.4.0` | all 12 (`obsx`; `temporalx`; `authmw dbx grpcx httpx idempotency proto`; `flagx migratex`; `httpmw logger/slogx`) | 2026-10-01 | **The Go 1.27.1 line** (pkg #116): every `go.mod` moves to `go 1.27.1` and lints with golangci-lint v2.14.0, with no API change. `encoding/json` runs on the json/v2 engine from Go 1.27. A probe of struct, map, syntax-error and type-mismatch cases gave the same error strings and bytes as 1.26.7, and the full local-stack gate on the payloads of the fleet passed the same day. |
| `v0.37.0` | `dbx` | 2026-09-30 | Bounds the ping that pgxpool sends before it hands out an idle connection (pkg #115). `NewPool` sets a 2s timeout, so a half-open TCP connection is replaced instead of holding `Acquire`. `WithPingTimeout` changes the bound, and 0 removes it. Moves to pgx 5.11.0. |
| `v0.3.0` | `httpmw` | 2026-09-25 | `Transport(base)` and `Handler(h, operation)` wrap otelhttp for a plain net/http client or handler, so no service links contrib instrumentation itself (the fleet lint policy is blocking from this day). |
| `v0.47.0` | `obsx` | 2026-09-24 | `db.connection_string` joins the span privacy deny list. |
| `v0.3.0` + `v0.44.0` | `logger/slogx` `temporalx` | 2026-09-24 | `Err` writes `exception.message` instead of the deprecated `error.message` (temporalx reshapes the `Error` of the SDK the same way). Key and event constants generated from the registry (`semconv/`, ADR-076) replace the hand-written strings. |
| `v0.46.0` | `obsx` | 2026-09-24 | Span privacy at the source: an exporter wrapper under the batcher drops `client.address`, `network.peer.address`/`port` and `user_agent.original` from every span, which covers a factory-built provider too. |
| No tag | `logger/zapx logger/zerolog logger/clog` | 2026-09-24 | **Retired** (pkg #108): the three logger modules leave the tree once every service logs through `logger/slogx`. The repository drops from 15 to 12 modules. Their published tags (`zapx` `v0.36.1`, `zerolog` and `clog` `v0.36.2` last) still resolve. Nothing new is released from them. |
| `v0.43.0` | `temporalx` | 2026-09-24 | The own poll and activity errors of the SDK, logged under a raw `Error` key the facade does not know, are rewritten to `error.type` + `error.message` (the `slogx.Err` shape). Panic-free on a typed nil or a panicking `Error()`. |
| `v0.42.0` | `temporalx` | 2026-09-24 | `WorkflowEvent`: catalog events decided in workflow code go through the replay-aware logger of the SDK, so a replayed history writes nothing. Invalid names are bounded the way the facade bounds them. |
| `v0.2.0` + `v0.41.0` | `logger/slogx` `temporalx` | 2026-09-24 | The lifecycle events that `pkg` owns. `slogx`: `ProcessStarted`/`ProcessStopped` (`process.started`/`process.stopped`). `temporalx`: `WithLogger` installs a client interceptor that writes `temporal.workflow.started` for an unambiguous start (none for `USE_EXISTING`), and `WorkflowFailed` writes `temporal.workflow.failed`. |
| `v0.45.0` | `obsx` | 2026-09-23 | RFC-0031 Task 1.1c-B, **breaking**: `ZapCore`, `TraceContext` and `otelzap` removed. `ForceFlush` added (logs first, before `Shutdown`), which closes the gap where a FATAL record died in the batch processor. `v0.44.x` stays the patch line for unmigrated services. |
| `v0.2.0` + `v0.37.0` + `v0.40.0` | `httpmw` `grpcx` `temporalx` | 2026-09-23 | RFC-0031 Phase 2 (Tasks 2.1 to 2.2): the adapters take a `*slog.Logger` and no longer link zap. Access records carry only the canonical semantic-convention keys (no raw path, query, client address, User-Agent, peer or duration). Correlation moves from a bound `trace_id` field to the context. `httpmw.Recovery` added. A recovered gRPC panic is one structured record. `temporalx` wires the SDK logger straight to slog. |
| `v0.37.2` / `v0.44.1` / `v0.39.2` | `proto idempotency` / `obsx` / `temporalx` | 2026-09-23 | Advisory-only dependency bumps: gRPC to v1.83.2 (proto direct, obsx/temporalx indirect), OTel SDK v1.46.0 in the test dependency of idempotency, protobuf aligned with grpcx. No module code moves. |
| `v0.1.0` | `logger/slogx` | 2026-09-23 | RFC-0031 Task 1.1: the facade published. Context-first API, redaction boundary, `Event`, `Err` (flat `error.type` + `error.message`), API-surface and no-SDK-import tests, the migration guide. |
| `v0.41.0` to `v0.44.0` | `obsx` | 2026-09-18 | RFC-0031 Tasks 1.2 to 1.5, one tag each. `v0.41.0`: propagator installed whether or not tracing is on + one resource-identity function. `v0.42.0`: the fleet seconds-histogram View for every histogram in `s`. `v0.43.0`: `RecordError`/`RecordOutcome` follow the tracing contract (bounded exception event, no stacktrace). `v0.44.0`: profile labels derived from the shared resource. |
| `v0.40.0`, `v0.36.3`, `v0.1.2`, `v0.39.1`, `v0.36.2` | `obsx`; `dbx grpcx`; `httpmw`; `temporalx`; `logger/zerolog logger/clog` | 2026-09-18 | RFC-0031 Phase 1 slice 0: every module that imports OpenTelemetry moves together to OTel v1.46.0 / log v0.22.0 (contrib v0.71.0). The semconv pin is unchanged. |
| `v0.39.2` | `obsx` | 2026-09-18 | Drops the `Deprecated:` marker that `v0.39.0` had put on `ZapCore`. Every service still tees through it, and staticcheck SA1019 failed their Lint on the first `chore/obsx-v0.39` branch. **`v0.39.1` is a mis-tag** that points at the `v0.39.0` commit (a failed fast-forward slipped past `make release`). It is proxy-cached and must not be pinned. |
| `v0.39.0` | `obsx` | 2026-09-18 | RFC-0031 Task 1.1c-A (ADR-072). Breaking: the `Observability.TracerProvider/MeterProvider/LoggerProvider/Resource/GlobalTracerProvider` fields are removed in favour of `Enabled() Signals` and API-typed `TracerProvider()/MeterProvider()/LoggerProvider()`. `WithTracerProviderFactory` takes `func(TracerProviderConfig) ShutdownTracerProvider` (`SDKOptions()` forwards the assembled options). `setupOption` → `SetupOption`. Behaviour unchanged, and `api_surface_test.go` pins the rule. The fleet moved the same day (ten patch releases after a full local-stack audit): no service `cmd/main.go` imports `otel/sdk/*`. |
| `v0.39.0` | `temporalx` | 2026-08-27 | Phase-4 conformance wave. Additive `DialOption` variadic on `Dial` with one option, `WithLogger(*zap.Logger)`: the own log lines of the SDK (poller lifecycle, task failures, worker shutdown) leave the default plain-text stderr logger and ride zap core → `zapslog` → `slog` → `log.NewStructuredLogger`, the same JSON shape + OTLP path as every other line. `WithLogger(nil)` fails Dial with an actionable error. New deps: `go.uber.org/zap` + `zap/exp` (zapslog). |
| `v0.38.0` | `obsx` `temporalx` | 2026-08-27 | ADR-063. `temporalx`: Dial swaps the v1 interceptor + metrics handler for the `contrib/opentelemetry-v2` plugin (corrected span parenting, `UseMonotonicCounters`, replay-safe in-workflow spans through the new `Tracer` re-export). Dial now REQUIRES the global tracer provider to be `ReplaySafeTracerProvider` and returns an actionable error otherwise. `obsx`: additive `WithTracerProviderFactory` seam + `GlobalTracerProvider` field. The otelpyroscope wrapper is skipped under a factory (recorded trade-off). Measured effect: SDK counters renamed with `_total` on the OTLP→Prometheus path. |
| `v0.37.2`, `v0.36.2`, `v0.36.1`, `v0.1.1`, `v0.37.1`, `v0.37.2` | `authmw`; `dbx grpcx migratex`; `flagx logger/zapx logger/zerolog logger/clog`; `httpmw`; `httpx idempotency proto`; `obsx` | 2026-08-25 | Dependabot CVE round (indirect dependencies only: `golang.org/x/crypto`, `moby/go-archive`, `quic-go`) and the go directive `1.26.0` → `1.26.7` in every module. temporalx has its own row below. |
| `v0.37.1` | `temporalx` | 2026-08-25 | Go directive `1.26.0` → `1.26.7` only. The CVE fixes in this wave touched other modules, and temporalx has none of those deps. |
| `v0.37.0` | `temporalx` | 2026-08-21 | **Breaking: the first per-module tag to remove exported API.** Reads the `TEMPORAL_DEPLOYMENT_NAME` of Temporal itself. The invented `TEMPORAL_WORKER_DEPLOYMENT_NAME` is retired, so a worker still given the old name exits 1 rather than polling unversioned. `Versioning`, `MustVersioning` and `WithDefaultVersioningBehavior` are deleted: a fleet-wide grep found no caller. Landed with homelab RFC-0026 / ADR-054. |
| `v0.36.2` | `temporalx` | 2026-08-21 | Temporal SDK `v1.44.1` → `v1.48.0`. Additive across v1.45 to v1.48. Nothing touches `DeploymentOptions` or `VersioningBehavior`. |
| `v0.37.0` | `httpx` | 2026-08-19 | `ITEM_NOT_ORDERABLE` error code (ADR-053): a basket SKU with no inventory balance row answers 409, not a retryable 503. |
| `v0.37.1` | `obsx` | 2026-08-16 | The tracer scope is the package path of the code that creates the span, not the service name. |
| `v0.1.0` + `v0.37.0` | `httpmw` `obsx` | 2026-08-16 | `httpmw` itself (ADR-038): the shared Gin `Tracing` + `Logging` pair lifted out of the per-service `middleware/` copies, with one skip list behind both and exact matching on the Gin route pattern. `obsx` took the span helpers in the same release. Its `v0.37.0` is this wave, not the 2026-08-12 line below that carries the same number for other modules. |
| `v0.37.1` | `authmw` | 2026-08-12 | Reads the standard `preferred_username` claim before the legacy `username`, so the handle is no longer empty after the Keycloak cutover. |
| `v0.37.0` | `authmw idempotency proto` | 2026-08-12 | RFC-0024 P3 identity cutover (ADR-041/042). authmw verifies the Keycloak realm through `Config` + `OIDC_ISSUER`/`OIDC_AUDIENCE`/`OIDC_JWKS_URL` (old `AUTH_JWKS_URL`/`JWT_*` names removed) and normalizes `realm_access.roles`. idempotency `UserID` → `string`. notification/payment protos `user_id` → `string`. |
| `v0.36.1` | `authmw dbx grpcx httpx idempotency migratex obsx proto temporalx` | 2026-08-08 | gRPC and `golang.org/x` security bumps, and test-coverage gaps closed. The four modules without those dependencies stayed at `v0.36.0`. |
| `v0.36.0` | all 13 | 2026-08-07 | The split itself: one module per package, Go 1.26, per-module release tooling. `grpcx` inlined its trace-id helper to drop the `obsx` call that the new layering forbids. |

## Single-module line

Every release of the original module, `github.com/duynhlab/pkg`, which is frozen at `v0.35.0`. `v0.12.1` was never published: the sequence jumps `v0.12.0` → `v0.12.2`.

| Tag | Date | What it carried |
|-----|------|-----------------|
| `v0.35.0` | 2026-08-06 | `CheckAvailability` reports unknown SKUs (`unknown_sku_ids`) |
| `v0.34.0` | 2026-08-05 | product.v1 becomes a price-only contract |
| `v0.33.0` | 2026-08-05 | product.v1 loses its stock write RPCs |
| `v0.32.0` | 2026-08-01 | `refund_request_id` on payment.v1 `RefundRequest` |
| `v0.31.0` | 2026-07-30 | grpcx access-log level follows the class of the status code |
| `v0.30.0` | 2026-07-28 | temporalx Worker Deployment Versioning options |
| `v0.29.0` | 2026-07-23 | product `BatchGetCurrentPrices` price-only RPC |
| `v0.28.0` | 2026-07-23 | inventory.v1 east-west contract |
| `v0.27.0` | 2026-07-23 | grpcx machine-readable error-reason convention |
| `v0.26.0` | 2026-07-23 | `delivery_key` on notification `SendEmailRequest` |
| `v0.25.0` | 2026-07-20 | dbx password-file credential hot-reload |
| `v0.24.0` | 2026-07-16 | DB-scale bucket View for `db.client.operation.duration` |
| `v0.23.0` | 2026-07-15 | dbx pool helper + obsx `TraceContext` (RFC-0017 W0) |
| `v0.22.0` | 2026-07-13 | promo discount carried through `CreateOrder` |
| `v0.21.0` | 2026-07-13 | shipping.v1 `GetQuote` for checkout totals |
| `v0.20.0` | 2026-07-12 | order.v1 `CreateOrder` contract (RFC-0015 P2) |
| `v0.19.0` | 2026-07-12 | cart.v1 `GetCart`, product `GetProducts`, checkout httpx codes (RFC-0015 P1) |
| `v0.18.1` | 2026-07-09 | gRPC interceptor order fixed so panics are logged |
| `v0.18.0` | 2026-07-09 | gRPC access-log interceptor in `NewServer` |
| `v0.17.0` | 2026-07-09 | Prometheus bridge removed; OTel metrics default on |
| `v0.16.1` | 2026-07-09 | obsx setup hardened from canary review findings |
| `v0.16.0` | 2026-07-08 | obsx `SetupObservability`, the OTel SDK wiring seam |
| `v0.15.1` | 2026-07-05 | `refunded_minor` on the payment snapshot |
| `v0.15.0` | 2026-07-05 | payment.v1 `GetPayment` read RPC |
| `v0.14.0` | 2026-07-04 | payment.v1 contract + shared idempotency package |
| `v0.13.0` | 2026-07-03 | httpx payment error codes (RFC-0010) |
| `v0.12.2` | 2026-07-02 | version-note docs follow-up |
| `v0.12.0` | 2026-07-02 | authmw goes JWT-only |
| `v0.11.1` | 2026-07-01 | unknown-kid/bad-alg JWTs classified 401, not 503 |
| `v0.11.0` | 2026-07-01 | authmw local RS256 JWT verification |
| `v0.10.0` | 2026-06-26 | Temporal SDK workflow/activity metrics in temporalx |
| `v0.9.0` | 2026-06-25 | `SetupProfiling` hardened; README refactor |
| `v0.8.0` | 2026-06-25 | obsx `SetupProfiling`, shared Pyroscope profiling |
| `v0.7.0` | 2026-06-15 | temporalx + product/shipping saga gRPC contracts |
| `v0.6.0` | 2026-06-14 | grpcx hardening |
| `v0.5.0` | 2026-06-13 | httpx + zapx |
| `v0.4.0` | 2026-06-09 | migratex, the embedded golang-migrate runner |
| `v0.3.0` | 2026-06-02 | obsx: gRPC OTel metrics bridged to Prometheus (bridge later removed in `v0.17.0`) |
| `v0.2.0` | 2026-05-31 | module renamed to `github.com/duynhlab/pkg` |
| `v0.1.3` | 2026-05-31 | shared fail-closed authmw gRPC middleware |
| `v0.1.2` | 2026-05-31 | auth/review/notification protos + gRPC auth/deadline helpers |
| `v0.1.1` | 2026-03-16 | Go 1.25.8 vulnerability fixes |
| `v0.1.0` | 2026-02-05 | initial library (logger) |

## Related

- [Shared Go library `pkg`](./pkg.md): what each module does, the layering, the consumer matrix, the fleet pins and how to bump or release a module.
- [Application logging](../observability/instrumentation/logs.md): the event catalog that the lifecycle and workflow events belong to.
