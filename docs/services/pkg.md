---
type: explanation
summary: "The pkg modules provide reusable logging, middleware, telemetry and database support for Go services."
verified: ""
---

# Shared Go library `pkg`

`pkg` is twelve independently tagged Go modules that carry the logging facade, middleware, observability wiring, database helpers and versioned east-west protobuf contracts of the platform. A service pins only the modules it imports, and each module moves on its own release line. This page is the platform-side summary for anyone who imports, bumps or releases a module: the tag ledger is in the [pkg release history](./pkg-releases.md), and the authoritative detail of each package is in the README and `AGENTS.md` of the `duynhlab/pkg` repository.

## Why it exists

`pkg` exists so that the services do not each carry their own copy of JWT verification, OTel wiring, gRPC hardening or idempotency semantics.

## How it works

The `duynhlab/pkg` repository holds **12** modules, one per package, each imported as `github.com/duynhlab/pkg/<module>` (counted with `find . -name go.mod`). There is **no root `go.mod`**, and one must never be re-created. `logger/zapx`, `logger/zerolog` and `logger/clog` left the tree on 2026-09-24 (pkg #108). Their tags still resolve: see [which logger each tag line belongs to](./pkg-releases.md#which-logger-each-tag-line-belongs-to).

The consumers are the Go services. The frontend SPA does not use `pkg`, and `auth-service` is archived.

Two rules shape the library:

1. **Contracts live here, generated stubs are committed.** A service imports `proto/<svc>/v1` at the version it pins. There is no protoc at build time, and a contract change is visible as an ordinary version bump.
2. **One module per package, one tag per module.** A service pins only what it imports, so a change to `temporalx` cannot force a release on the services that never touch Temporal.

### Why the split, concretely

The security round released as `v0.36.1` bumped gRPC and `golang.org/x`. Under the old single module, that would have moved every consumer of every package. Per module, it touched **nine** of the thirteen modules that the split created. `flagx`, `logger/zapx`, `logger/zerolog` and `logger/clog` (the three loggers since retired) carried no such dependency, so they stayed at `v0.36.0`. `httpmw` and `logger/slogx` came later, and the three loggers left, which gives the 12 modules of today. Different newest tags across modules is the normal state, not drift.

### Layering

Modules sit in strict layers, and **a module may only import a lower layer**. Same-layer imports are forbidden even when they would not create a cycle, because they create hidden tag-ordering constraints.

```mermaid
flowchart TD
  L2["<b>Layer 2 — terminal</b><br/>obsx · dbx · migratex · temporalx<br/><i>no module may import these</i>"]
  L1["<b>Layer 1 — building blocks</b><br/>httpx · grpcx · httpmw · authmw · idempotency"]
  L0["<b>Layer 0 — foundation</b><br/>proto · logger/slogx · flagx<br/><i>zero internal dependencies</i>"]
  L2 -->|may import| L1
  L1 -->|may import| L0
  L2 -->|may import| L0

  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  class L2 platform;
  class L1 service;
  class L0 data;
```

`depguard` in the `.golangci.yml` of the repository enforces the part about Layer 2: no module may import `obsx`, `dbx`, `migratex` or `temporalx`. It also confines the OTel **SDK** to `obsx`, with one exemption for `temporalx`, which names an SDK type when it re-exports the replay-safe provider (ADR-063). The rule against same-layer imports is held in review. Today no module imports another at all. The layers state what is *allowed*, so the constraint is cheap to keep and expensive to recover once broken.

The rule that bites: **`obsx` is Layer 2, so no shared module can call it.** A shared HTTP middleware that wants trace context must build the field from the OpenTelemetry **API**, which Layer 1 may import. [ADR-038](../decisions/adr/ADR-038-shared-http-middleware/) works that through, and the Layer 1 and Layer 2 adapters live the consequence:

- `grpcx` inlined its trace-id helper at the split.
- Since `httpmw` v0.2.0, `grpcx` v0.37.0 and `temporalx` v0.40.0, the adapters import `log/slog` only, never the `logger/slogx` facade. They write each record with the context of the call, so the handler of the facade stamps `trace_id`/`span_id` from the active span without a cross-module edge.

The 2026-08-07 telemetry audit measured the failure class this prevents: per-repo middleware copies got trace binding wrong in 9 of 10 HTTP services. The details are preserved in the references of [ADR-038](../decisions/adr/ADR-038-shared-http-middleware/).

## RFC-0031 as built

RFC-0031 is as-built on 2026-09-24. This is what shipped in this module set:

1. **`logger/slogx`** is the Layer-0 logging facade. It has its own `go.mod` and links the OTel **API** and the OTel slog bridge only, never `obsx`. **Every service logs through it** since the Phase 3 release train ([Adoption](#adoption), [ADR-070](../decisions/adr/ADR-070-logging-facade-and-event-catalog/)). `v0.2.0` added `ProcessStarted`/`ProcessStopped` for the `process.started`/`process.stopped` events of the catalog ([event catalog](../observability/instrumentation/logs.md#event-catalog)).
2. **`obsx` v0.45.0** is the breaking release. `ZapCore`, `TraceContext` and the `otelzap` dependency are gone and `ForceFlush` is new, so the FATAL path of the facade exports its record before the process exits. The SDK-typed fields had already left in `v0.39.x`, which leaves `TracerProviderConfig.SDKOptions` as the one allowlisted SDK seam ([ADR-072](../decisions/adr/ADR-072-telemetry-clean-cutover/)).
3. The transport and worker adapters take a `*slog.Logger`: `httpmw` v0.2.0, `grpcx` v0.37.0 and `temporalx` v0.40.0 onward.
4. **`logger/zapx`, `logger/zerolog` and `logger/clog` are retired** (pkg #108, 2026-09-24). They are removed from the tree and get no new releases, and their published tags still resolve. No service binary links `go.uber.org/zap`, `otelzap`, zerolog or clog (checked with `go version -m` on all ten release images).

Two checks hold the result in place, and both are live:

- **Machine enforcement of the version floor.** ADR-072 says that a service runs at most one minor behind any module it imports. The fleet lint policy in the shared workflows (`.github/lint/golangci-policy.yml`, a second `check.yml` lint pass behind the `policy-lint` input) encodes a floor for the five telemetry modules with `gomodguard_v2`, and it runs **blocking** in every service since 2026-09-25. The floor is a number that someone moves by hand with each release (see the releasing section of the pkg README). It still holds the values of 2026-09-25, for example `obsx` `v0.46.0`, so it admits more lag than the rule does. Review covers the difference, and the modules that the policy does not list. `pkg` itself calls `check.yml` with lint off and lints each module inside `make test`.
- **The Weaver registry** ([ADR-076](../decisions/adr/ADR-076-semantic-convention-registry/), RFC-0031 Task 4.5, shipped 2026-09-24/25). `semconv/registry/` declares every platform name. The `slogx`/`temporalx` key and event constants are generated from it. The event-catalog table in [application logging](../observability/instrumentation/logs.md) is held to it in CI, and `weaver registry live-check` is row C22 of the compose gate.

## Packages

| Module | Layer | Purpose |
|---------|:---:|---------|
| `authmw` | 1 | Fail-closed Gin middleware that verifies RS256 JWT bearer tokens locally against a cached JWKS (issuer and audience pinned). JWT-only since RFC-0009 P5. |
| `dbx` | 2 | pgx pools pre-wired with OTel (otelpgx tracing + pool-stat metrics), transaction-pooler-safe defaults, bounded connect and ping times, eviction of dead connections at acquire, password-file credential hot-reload. |
| `flagx` | 0 | Startup-validated env flags for migration modes (RFC-0021): enum flags + bounded percent flag. Values are safe as metric labels. |
| `grpcx` | 1 | East-west gRPC server/client helpers: OTel, panic recovery, health, reflection, keepalive, round-robin over headless Services, machine-readable error reasons, access-log interceptor (the level follows the status class). |
| `httpmw` | 1 | The shared Gin middleware every service mounts on `gin.New()`: `Tracing(serviceName, extraSkipRoutes...)` (otelgin server span + `http.server.*` metrics), `Logging(logger, extraSkipRoutes...)` (access record) and `Recovery(logger)`, plus `LoggerFrom` and `TraceID`. `Transport(base)` and `Handler(h, operation)` do the same for a plain net/http client or handler. `inventory` mounts `Logging` and `Recovery` without `Tracing`. One `DefaultSkipRoutes` map feeds `Tracing` and `Logging`, so the trace and log skip lists cannot drift apart. Matching is exact on the Gin route pattern (`c.FullPath()`), so a probe on a path nobody registered is traced as a 404 instead of vanishing. Successful probes are skipped and failing ones are kept. otelgin and otelhttp are imported here and nowhere else in `pkg` (ADR-038). |
| `httpx` | 1 | Shared HTTP envelope: additive error shape (`error` + stable `code`) and list pagination. |
| `idempotency` | 1 | Postgres-backed idempotency store, Stripe-style: claim → first response replays verbatim → mismatch is a conflict. In-flight locks with stale-lock takeover. The caller owns the table. |
| `logger/slogx` | 0 | **The logging facade (RFC-0031 / ADR-070). Every service logs through it since the 2026-09-24 release train.** The details are in [the logging facade](#the-logging-facade). |
| ~~`logger/zapx`, `logger/zerolog`, `logger/clog`~~ | none | **Retired** (pkg #108, 2026-09-24): removed from the tree once every service moved to `logger/slogx`, with no new releases. The last tags are `logger/zapx/v0.36.1`, `logger/zerolog/v0.36.2` and `logger/clog/v0.36.2`. They still resolve through the module proxy, so an old pin builds. No per-module tag of `zerolog` or `clog` ever had a consumer (in the single-module era cart used `clog` and auth used `zerolog`). |
| `migratex` | 2 | Embedded golang-migrate runner (`Run(fsys, dir, dsn)`). It always runs against the DIRECT DB host, never a transaction pooler (DDL is unsafe through PgBouncer/PgDog). |
| `obsx` | 2 | The single OTel SDK wiring point (RFC-0014 P0): traces/metrics/logs over OTLP, one `Shutdown`, the logger provider installed as the OTel global (where `logger/slogx` reads it), Pyroscope profiling. |
| `temporalx` | 2 | Temporal client/worker bootstrap that mirrors grpcx/obsx. It carries the OTel **v2 plugin** (replay-safe tracing + monotonic SDK RED metrics, ADR-063), with `NewReplaySafeTracerProvider`/`Tracer` re-exported so services never import the experimental contrib module. SDK logs go through the service slog logger: `WithLogger(*slog.Logger)` since v0.40.0, where the service passes the `Slog()` of the facade (v0.39.x took a `*zap.Logger`). It also carries Worker Deployment Versioning. |
| `proto/<svc>/v1` | 0 | Versioned contracts + committed stubs for `cart`, `inventory`, `notification`, `order`, `payment`, `product`, `review`, `shipping`. |

### The logging facade

`logger/slogx` works as follows:

- **Construction.** A service builds it with `slogx.New(slogx.Config{Level: ..., Flush: obs.ForceFlush})` after `obsx.SetupObservability`, so FATAL exports its record before exit. The service hands `Slog()` to the adapters.
- **Context first.** It is a context-first API over `log/slog`. Every emission takes a `context.Context`, so `trace_id`/`span_id` come from the active span instead of a field the caller remembers to add.
- **Two renderings.** One record is redacted once and rendered twice: the unchanged platform JSON envelope on stdout, and OTLP through the OTel slog bridge, which reads the provider that `obsx` installs in the global. The module links the OTel **API** and the bridge, never the SDK. An `api_surface_test.go` fails the build if an exported signature names one.
- **Levels and helpers.** Six levels on the RFC severity table (`trace` 1 … `fatal` 21). `Event` writes catalog records with a validated name. `Err` writes the `error.type` + `exception.message` shape.
- **Redaction.** The redaction boundary cannot be switched off. The platform deny list is matched on normalised keys wherever they appear (struct field, map key, `LogValuer` output). Value scanners cover Bearer/Basic, JWTs, denied `key=value` pairs, URL userinfo and Luhn-valid card numbers. The bounds are 64 attributes / depth 4 / 4 KiB.

### Version notes

Each row is one version of one module and what it changed in the contract of the module.

| Module | Version | What it changed |
|--------|---------|-----------------|
| `authmw` | **v0.37.0** (RFC-0024 P3) | Verifies the Keycloak realm through an explicit `Config` that each service fills from its environment: `OIDC_ISSUER` (default `https://id.duynh.me/realms/duynhlab`), `OIDC_AUDIENCE` (default `duynhlab-platform`), optional `OIDC_JWKS_URL` (empty derives `<issuer>/protocol/openid-connect/certs`). Normalizes `realm_access.roles`. `user_id` is the `sub` string. The pre-P3 `AUTH_JWKS_URL`/`JWT_ISSUER`/`JWT_AUDIENCE` env names are gone. |
| `grpcx` | **v0.37.0** (RFC-0031 Phase 2) | `NewServer(*slog.Logger, ...)`. The access record carries only the canonical keys that the pinned otelgrpc puts on the server span, so a record joins its span: `rpc.system.name`, `rpc.method` (`package.Service/Method`), `rpc.response.status_code` (spec spelling, for example `NOT_FOUND`), and `error.type` only for the codes that span marks as Error. No peer address or duration. A recovered panic is one structured record with a stack bounded to 4 KiB instead of free text on stderr. |
| `httpmw` | **v0.2.0** (RFC-0031 Phase 2) | Takes a `*slog.Logger` and no longer links zap. The access record (`HTTP request`) carries `http.request.method` (non-standard methods as `_OTHER`), `http.route` (omitted when nothing matched, never replaced by the raw path), `http.response.status_code` and `error.type` for a 5xx. It carries no raw path, query, client address, User-Agent or duration. Correlation comes from the request context, so `LoggerWithTraceID` and the otelzap carrier field are gone. `Recovery` is new: one structured panic record and a 500, which replaces the text output of gin that printed the raw path and client address. |
| `idempotency` | **v0.37.0** | `UserID` is `string` (Keycloak `sub`, ADR-042). It was `int64`. |
| `logger/slogx` | `v0.1.0` (2026-09-23) | First release of the facade. |
| `logger/slogx` | `v0.2.0` (2026-09-24) | Adds `ProcessStarted(ctx, component)` / `ProcessStopped(ctx, component, outcome)` for the `process.started` / `process.stopped` events of the catalog. Component and outcome are bounded to the sets of the catalog, and an error shutdown is written at Error. |
| `logger/slogx` | `v0.3.0` (2026-09-24) | `Err` writes `exception.message`. It wrote `error.message` until this tag, and the upstream conventions deprecated it. The same tag publishes the registry-generated key and event constants: `KeyEvent`, `KeyComponent`, `EventProcessStarted`, …. |
| `obsx` | **v0.45.0** (RFC-0031 Task 1.1c-B, breaking) | `ZapCore`, `TraceContext` and the `otelzap` dependency are removed. A service that bumps `obsx` without moving to the facade stops compiling instead of quietly losing its OTLP logs. `ForceFlush(ctx)` exports the buffer of every built provider without stopping it, logs first (reverse construction order, like `Shutdown`), and must run before `Shutdown`. It is what `slogx.Config.Flush` wires to. `v0.44.x` stays the patch line for a service still on the zap bridge (`v0.44.1`, 2026-09-23, is the last). |
| `obsx` | **v0.44.0** (RFC-0031 Phase 1, Tasks 1.2 to 1.5) | The W3C propagator is installed whether or not tracing is enabled. One `resourceAttributes` function is the single identity source for traces, metrics, logs *and* the Pyroscope labels, so `deployment_environment` and `service_version` stop being empty. One dispatching View gives the fleet bucket boundaries to every histogram whose unit is `s`, including those of the Temporal SDK and gRPC. `RecordError` sets `error.type` from the concrete type of the cause, with one bounded exception event and no stacktrace. `RecordOutcome` records a business rejection under `outcome` with the span status left unset. |
| `obsx` | **v0.39.2** (Task 1.1c-A) | The exported surface speaks OTel **API** types only. `Enabled() Signals` replaces nil-checks on the (now unexported) SDK providers. `TracerProvider()/MeterProvider()/LoggerProvider()` return API interfaces. `WithTracerProviderFactory` takes `func(TracerProviderConfig) ShutdownTracerProvider`, whose `SDKOptions()` is the single allowlisted SDK type (forwarded variadically, so the caller imports no SDK package). `obsx/api_surface_test.go` fails the module if any other exported signature names `sdktrace`/`sdkmetric`/`sdklog`/`resource`/`zap`/`zapcore`. `ZapCore` and `TraceContext` stayed until the slogx facade (Task 1.1c-B, `v0.45.0` above). |
| `obsx` | **v0.37.1** | Also owns the span helpers that services used to copy: `Tracer`, `StartSpan`, `AddSpanAttributes`, `AddSpanEvent`, `RecordError`, `SetSpanStatus`. The instrumentation `scope` they take is a package path (`github.com/duynhlab/user-service/internal/logic/v1`), never the service name, which already rides as `service.name` on the Resource. |
| `temporalx` | **v0.40.0 to v0.43.0** (RFC-0031 Phase 2 and the event catalog) | v0.40.0 wires the structured logger of the SDK straight to slog. Replay safety stays with the SDK: a test replays a recorded history and sees the line of the workflow written zero times. v0.41.0: `WithLogger` also installs a client interceptor that writes `temporal.workflow.started` for an unambiguous `ExecuteWorkflow` (not for the `USE_EXISTING` conflict policy, where the server answers success for a run already going), and `WorkflowFailed` writes `temporal.workflow.failed` for a run that a caller observed ending failed, terminated or timed out. v0.42.0: `WorkflowEvent(ctx workflow.Context, ...)` writes catalog events decided in workflow code through the replay-aware logger of the SDK, so a replayed history writes nothing. v0.43.0: the own poll and activity errors of the SDK, logged under a raw `Error` key, are rewritten to `error.type` (the application-error type when there is one, else the Go type) + `error.message`, the shape `slogx.Err` writes. |
| `temporalx` | v0.44.0 | That key becomes `exception.message` with the facade, and the Temporal keys and the two workflow event names are imported from the registry-generated constants. |
| `temporalx` | **v0.37.0** | Reads the `TEMPORAL_DEPLOYMENT_NAME` of Temporal itself (the invented `TEMPORAL_WORKER_DEPLOYMENT_NAME` of the platform is gone), so an identity injected by the Temporal Worker Controller needs no manifest help. `Versioning`/`MustVersioning`/`WithDefaultVersioningBehavior` are removed. `VersioningFromEnv`/`MustVersioningFromEnv` are the only entry points, half a config still exits 1, and an unset behaviour still resolves to `Pinned`. |
| `proto/<svc>/v1` | **v0.37.0** | `user_id` is `string` everywhere. Notification (was `int32`) and payment (was `int64`) joined the already-string contracts (ADR-042). |

## Consumer matrix

The matrix shows which modules each service imports. It comes from the Go imports at the commit that the platform pinned for each service on 2026-12-29, and each `go.mod` requires exactly the same modules. No `pkg` module is `// indirect`. The column `n` is the number of modules, and `proto` counts as one.

| Service | n | authmw | dbx | flagx | grpcx | httpmw | httpx | idempotency | logger/slogx | migratex | obsx | temporalx | proto |
|---------|:-:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|-------|
| user | 7 | ✓ | ✓ | no | no | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | none |
| inventory | 9 | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | inventory |
| product | 9 | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | inventory, product, review |
| shipping | 9 | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | shipping |
| cart | 9 | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | cart |
| review | 9 | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | review |
| notification | 9 | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | ✓ | ✓ | ✓ | no | notification |
| payment | 10 | ✓ | ✓ | no | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | no | payment |
| order | 11 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | no | ✓ | ✓ | ✓ | ✓ | inventory, notification, order, payment, shipping |
| checkout | 11 | ✓ | ✓ | no | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | cart, inventory, order, product, shipping |
| analytics | 5 | ✓ | no | no | no | ✓ | ✓ | no | ✓ | no | ✓ | no | none |

Five modules are common to **every** service: `authmw httpmw httpx logger/slogx obsx`. The ten services with a PostgreSQL database add `dbx` and `migratex`. `analytics` reads ClickHouse, so it needs neither. `inventory` differs from the rest only in mounting `httpmw` without `Tracing`. `user` and `analytics` have no `grpcx` and no `proto`.

## Adoption

Every active service is off the frozen root module (`auth` is archived and not counted). `inventory` was the last to move (2026-08-08).

The module pins of the fleet on 2026-12-29. Every service builds on Go 1.27.5, and the `go.mod` of each module still says `go 1.27.1`:

| Modules | Pinned at |
|---------|-----------|
| `obsx` | `v0.49.0`, every service |
| `logger/slogx` | `v0.4.0`, every service |
| `httpmw` | `v0.5.0`, every service (`inventory` mounts `Logging` + `Recovery` only) |
| `authmw` | `v0.39.0`, every service |
| `httpx` | `v0.38.0`, every service |
| `dbx` | `v0.40.1`, every service except `analytics` |
| `migratex` | `v0.39.0`, every service except `analytics` |
| `grpcx` | `v0.39.0`, every service except `user` and `analytics` |
| `proto` | `v0.38.0`, every service except `user` and `analytics` |
| `temporalx` | `v0.46.0`, order and checkout. The ADR-063 rule: both Temporal services pin the SAME version. A future split must record its reason here, and re-buys the dual-metric-name problem that #921 measured. |
| `idempotency` | `v0.38.0`, payment and checkout |
| `flagx` | `v0.37.0`, order |

These are the newest tags of all 12 modules ([newest tags](./pkg-releases.md#newest-tags)). The `go.mod` of a service is the authority for which versions it pins. This table records the state of the fleet on its date, not a per-service guarantee. The platform deploys a service by commit: `image_tag` in its service manifest names the commit, not a release tag.

### History

**Fleet pins on 2026-10-01 (Go 1.27.1, homelab #1107 G2; historical).** Every service moved to Go 1.27.1 against the Go 1.27.1 line of every module it requires:

`user v2.5.1`, `product v1.16.1`, `inventory v0.9.1`, `cart v2.4.1`, `order v2.10.1` (API + order-worker), `review v2.4.1`, `shipping v1.9.1`, `notification v2.4.1`, `payment v2.6.1` (API + mockpay), `checkout v0.13.1` (API + checkout-worker).

The `.0` tags of the same day carry the same code but no GitHub Release, because the release job still pinned Go 1.26. The cluster ran the `.1` tags.

**Fleet pins on 2026-09-24 (RFC-0031 Phase 3 release train; historical).** Every service moved to `logger/slogx`, `obsx` v0.45.0 and the slog adapters in one train, per the ADR-072 one-release cutover:

`user v2.3.0`, `product v1.14.0`, `inventory v0.7.0`, `cart v2.2.0`, `order v2.8.0` (API + order-worker), `review v2.2.0`, `shipping v1.7.0`, `notification v2.2.0`, `payment v2.4.0` (API + mockpay; `v2.4.1` later the same day starts the profiler of mockpay), `checkout v0.11.0` (API + checkout-worker).

The cluster pointed at them from homelab #1088 on.

**Fleet floor on 2026-09-18 (RFC-0031 Phase 1, ADR-072 prerequisite; historical, superseded by the 2026-09-24 pins above).** Every module a service imported was pinned at its current tag, in every service, after the ten `chore/pkg-floor-2026-09` pull requests merged and shipped as patch releases (`user v2.2.2`, `product v1.13.2`, `inventory v0.6.1`, `cart v2.1.2`, `order v2.7.1`, `review v2.1.2`, `shipping v1.6.2`, `notification v2.1.2`, `payment v2.3.2`, `checkout v0.10.1`). The ADR-072 rule from here on: a service may run at most **one minor version behind** the current release of any module it imports. [RFC-0031 as built](#rfc-0031-as-built) says how it is enforced.

At the floor, the modules sat at these versions:

| Modules | Version at the floor |
|---------|----------------------|
| `obsx` | `v0.39.2` everywhere. It was set at `v0.38.0` that morning and moved the same day by the Task 1.1c-A wave. Before the floor it sat at three versions: `v0.36.1`/`v0.37.x`/`v0.38.0`. |
| `temporalx` | `v0.39.0` in order and checkout |
| `httpmw` | `v0.1.1` on nine services (not `inventory`) |
| `flagx logger/zapx` | `v0.36.1` |

The same floor moved every service to `go 1.26.7` (the version the pkg modules declare). It moved the eight services still building on `golang:1.26.6-alpine` to `golang:1.26.7-alpine`, which matches order and checkout.

The Task 1.1c-A wave followed (`user v2.2.3`, `product v1.13.3`, `inventory v0.6.2`, `cart v2.1.3`, `order v2.7.2`, `review v2.1.3`, `shipping v1.6.3`, `notification v2.1.3`, `payment v2.3.3`, `checkout v0.10.2`). It moved `obsx` to `v0.39.2` and removed the last `go.opentelemetry.io/otel/sdk/*` import from every `cmd/main.go`.

## Operations

- **Bumping.** Per module: `go get github.com/duynhlab/pkg/<module>@vX.Y.Z && go mod tidy`, build + tests, and a PR to `dev` that touches `go.mod` + `go.sum` only. Dependabot groups all `github.com/duynhlab/pkg/*` into one PR per service, so a fleet round is one PR per service, not one per module.
- **A stale root require must be deleted, never version-edited.** Editing `require github.com/duynhlab/pkg v0.35.0` to a `v0.36.x` points at a tag that does not exist. Mixing the root require with a per-module one fails immediately with `ambiguous import`.
- **Releasing.** `make release-<module> VER=x.y.z`, with **no `v` prefix** in `VER`. It tags `<module>/vx.y.z`. Nested modules encode `/` as `:`, so `logger/slogx` is `make release-logger:slogx`. The target refuses a dirty tree or a HEAD that is not an ancestor of `origin/main`.
- **A pushed tag is immutable.** The module proxy caches it, so a mistake is superseded by a new patch, never corrected in place.
- **Order matters when modules depend on each other.** Tag the dependency first, then the dependents. No module imports another today, so this is currently theoretical. It stops being theoretical the first time it is not.
- **Contract compatibility.** Removals are staged as RFC-0021 P4 did: callers migrate off first (evidence, not assumption), then the RPC leaves the contract in a minor release.

## On this platform

The library lives outside the platform repository, so the File column names a location in plain text.

| Object | File |
|--------|------|
| The 12 modules, one `go.mod` each | The `duynhlab/pkg` repository |
| Layer enforcement (`depguard`) | `.golangci.yml` in `duynhlab/pkg` |
| Fleet lint policy with the version floor (`gomodguard_v2`) | `.github/lint/golangci-policy.yml` in `duynhlab/gha-workflows` |
| Weaver registry | `semconv/registry/` in `duynhlab/pkg` |
| The pinned commit of each service | `image_tag` in [`kubernetes/apps/services/`](repo:homelab/kubernetes/apps/services/) |

## Related

### On this site

- [pkg release history](./pkg-releases.md): the newest tags, the logger era of each tag line and what every release carried.
- [ADR-038](../decisions/adr/ADR-038-shared-http-middleware/): layering and `httpmw`, and why a shared middleware module must build trace context from the OTel API, not `obsx`.
- [Request filtering](../observability/instrumentation/tracing.md#request-filtering-automatic): the skip-list contract that `httpmw` enforces.
- [gRPC runtime model](./communication.md#grpc-runtime-model): how services use grpcx at runtime.
- [Instrumentation policy](../observability/instrumentation/README.md): the obsx contract every service follows.
- [Service contracts](./contracts.md#service-contracts): the per-service contracts.
- [RFC-0014](../decisions/rfc/RFC-0014/): obsx.
- [RFC-0017](../decisions/rfc/RFC-0017/): dbx and TraceContext.
- [RFC-0021](../decisions/rfc/RFC-0021/): flagx and the inventory/product contracts.
- **[RFC-0031](../decisions/rfc/RFC-0031/)**: accepted 2026-09-17, as-built 2026-09-24. The seven ADRs below follow from it.
- [ADR-070](../decisions/adr/ADR-070-logging-facade-and-event-catalog/): the slog facade and the event catalog.
- [ADR-071](../decisions/adr/ADR-071-telemetry-event-data-contract/): the privacy boundary.
- [ADR-072](../decisions/adr/ADR-072-telemetry-clean-cutover/): the one-release cutover and the version floor.
- [ADR-073](../decisions/adr/ADR-073-application-metrics-contract/): metrics.
- [ADR-074](../decisions/adr/ADR-074-continuous-profiling-contract/): profiling.
- [ADR-075](../decisions/adr/ADR-075-application-tracing-contract/): tracing.
- [ADR-076](../decisions/adr/ADR-076-semantic-convention-registry/): the Weaver registry.

### External references

- [`duynhlab/pkg`](https://github.com/duynhlab/pkg): the repository, with the README (packages) and `AGENTS.md` (layering).
- [`README`, modules](https://github.com/duynhlab/pkg#modules): the authoritative per-package detail.
