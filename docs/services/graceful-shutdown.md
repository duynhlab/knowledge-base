---
type: explanation
summary: "Go HTTP services drain requests and release resources when Kubernetes or Compose asks them to stop."
verified: ""
---

# Graceful shutdown

Graceful shutdown is the cross-service contract for how every Go HTTP service drains, cleans up and exits when Kubernetes or Compose tells it to stop. The code lives in the service repositories and this page owns the shared behavior, as the [instrumentation policy](../observability/instrumentation/README.md) does for telemetry. It is for anyone who writes or reviews the `main` of a service, and it leaves out the Temporal workers, which follow a worker-specific lifecycle ([Limits](#limits)).

## Why it exists

Graceful shutdown ensures data integrity, prevents request loss and keeps the user experience seamless during deployments and scaling operations. All microservices implement one consistent shutdown pattern with modern Go idioms. It gives the platform three things:

- No request loss during rolling updates.
- Predictable resource cleanup (HTTP server, then database, then tracer).
- Zero-downtime deployments in Kubernetes.

## How it works

The contract applies to the 10 Go HTTP services. It follows an **in-process orchestration pattern**: signal handling, shutdown coordination and resource cleanup all happen inside the main process of each microservice.

```mermaid
flowchart TB
    subgraph K8sPod["Kubernetes Pod"]
        subgraph GoApp["Go Application Process"]
            SignalHandler["Signal Handler - signal.NotifyContext"]
            ShutdownOrch["Shutdown Orchestrator - Context + Timeout"]
            CleanupMgr["Cleanup Manager - Sequential Cleanup"]
            HTTPServer["HTTP Server - stop accepting"]
            Database["Database - close connections"]
            Tracer["OpenTelemetry - flush spans"]
            SignalHandler -->|ctx.Done| ShutdownOrch
            ShutdownOrch -->|Coordinate| CleanupMgr
            CleanupMgr -->|1. Shutdown| HTTPServer
            CleanupMgr -->|2. Close| Database
            CleanupMgr -->|3. Shutdown| Tracer
        end
    end
    K8s["Kubernetes SIGTERM"] -->|Sends signal| SignalHandler
```

The full order is: fail `/ready`, drain delay, HTTP server, gRPC server, DB, `process.stopped`, OTel SDK flush.

### Readiness drain

The services follow the VictoriaMetrics approach to avoid new traffic during shutdown: **fail readiness first**, wait for propagation, then shut down the HTTP server. The article is the primary reference and is linked under [External references](#external-references).

| Probe | Endpoint | When it fails | Purpose |
|-------|----------|----------------|---------|
| **Liveness** | `GET /health` | Never (always 200) | Tells Kubernetes the process is alive. Kubernetes restarts the pod only on a crash. |
| **Readiness** | `GET /ready` | Returns 503 when `isShuttingDown` is true | Tells Kubernetes to stop sending new traffic. The pod is removed from the Service endpoints. |

Kubernetes uses readiness to remove the pod from EndpointSlices. Once `/ready` returns 503, load balancers and kube-proxy get time to stop routing new requests to this pod.

### Drain delay

After SIGTERM the service does three things:

1. It sets `isShuttingDown = true` so `/ready` returns 503.
2. It **sleeps for `READINESS_DRAIN_DELAY`** (default 5s) so the readiness change propagates (EndpointSlices update, LB refresh).
3. It calls `srv.Shutdown(ctx)` to wait for in-flight requests.

Without the drain delay, the pod can still receive new requests between "readiness failed" and "server actually stopping". That can lead to connection errors or retries.

### Cleanup order

The cleanup sequence is **critical**:

1. **HTTP server.** Stop accepting new connections first. This prevents new work.
2. **gRPC server.** `GracefulStop()` on services that serve internal gRPC.
3. **Database.** Close connections after the servers stop, so there are no new queries.
4. **`process.stopped`.** The lifecycle event (`outcome`: `graceful` | `error`) is written while the OTLP log provider can still export it. See the [event catalog](../observability/instrumentation/logs.md#event-catalog).
5. **OTel SDK.** Flush spans, metrics and logs last, which captures the shutdown events. Any record written after this reaches stdout only.

### Internal shutdown sequence

```mermaid
sequenceDiagram
    participant K8s as Kubernetes
    participant Signal as Signal Handler
    participant Orchestrator as Shutdown Orchestrator
    participant Server as HTTP Server
    participant DB as Database
    participant Tracer as OpenTelemetry Tracer

    K8s->>Signal: SIGTERM signal
    Signal->>Orchestrator: ctx.Done() (signal received)
    Orchestrator->>Orchestrator: Create shutdown context (timeout from env)
    
    Orchestrator->>Server: Shutdown(shutdownCtx)
    Server->>Server: Stop accepting connections
    Server->>Server: Wait for in-flight requests
    Server-->>Orchestrator: Shutdown complete
    
    Orchestrator->>DB: Close()
    DB->>DB: Close all connections
    DB-->>Orchestrator: Close complete
    
    Orchestrator->>Tracer: Shutdown(shutdownCtx)
    Tracer->>Tracer: Flush pending spans
    Tracer-->>Orchestrator: Shutdown complete
    
    Orchestrator->>Orchestrator: Log "Graceful shutdown complete"
    Orchestrator->>K8s: Process exits (code 0)
```

### Kubernetes termination flow

```mermaid
sequenceDiagram
    participant K8s as Kubernetes
    participant Pod as Pod Container
    participant App as Go Application
    participant LB as Load Balancer

    Note over K8s: Rolling Update / Scale Down
    K8s->>Pod: Set Pod to "Terminating" state
    K8s->>LB: Remove Pod from EndpointSlices
    Note over LB: Stop routing traffic to Pod
    
    alt preStop Hook Defined
        K8s->>Pod: Execute preStop hook
        Pod-->>K8s: preStop completes
    end
    
    K8s->>App: Send SIGTERM signal
    Note over App: Application starts graceful shutdown
    
    App->>App: Stop accepting new connections
    App->>App: Wait for in-flight requests (up to timeout)
    App->>App: Close database connections
    App->>App: Flush tracing spans
    App->>App: Cleanup resources
    
    alt Shutdown completes within grace period
        App-->>K8s: Process exits (exit code 0)
        K8s->>Pod: Remove Pod
    else Shutdown exceeds grace period
        Note over K8s: terminationGracePeriodSeconds expires
        K8s->>App: Send SIGKILL signal
        App-->>K8s: Process killed (no cleanup)
    end
```

### Kubernetes termination lifecycle

The state diagram shows the same termination as pod states.

```mermaid
stateDiagram-v2
    [*] --> Running: Pod Started
    Running --> Terminating: K8s decides to terminate
    Terminating --> PreStop: Execute preStop hook (if defined)
    PreStop --> Sigterm: preStop completes
    Terminating --> Sigterm: No preStop hook
    Sigterm --> GracefulShutdown: Application receives SIGTERM
    GracefulShutdown --> StopAccepting: Stop accepting new connections
    StopAccepting --> WaitRequests: Wait for in-flight requests
    WaitRequests --> Cleanup: Close resources
    Cleanup --> Completed: Shutdown complete
    Completed --> [*]: Exit (code 0)
    
    GracefulShutdown --> ForceKill: Timeout exceeded
    WaitRequests --> ForceKill: Timeout exceeded
    Cleanup --> ForceKill: Timeout exceeded
    ForceKill --> [*]: SIGKILL sent
```

### Timeline

```mermaid
gantt
    title Kubernetes Pod Termination Timeline (terminationGracePeriodSeconds: 30s)
    dateFormat HH:mm:ss
    axisFormat %H:%M:%S
    
    section Termination
    Pod marked Terminating :00:00:00, 1s
    Removed from EndpointSlices :00:00:01, 1s
    preStop hook (if any) :00:00:02, 3s
    SIGTERM sent :00:00:05, 1s
    Graceful shutdown :00:00:06, 10s
    SIGKILL (if timeout) :00:00:30, 1s
```

What to read from the timeline:

- Endpoint removal is **not instantaneous**. The pod is marked Terminating, and the EndpointSlice consumers (kube-proxy, the gateway) converge asynchronously. This propagation window is why the [drain delay](#drain-delay) exists.
- The graceful shutdown implementation handles the flow from SIGTERM through GracefulShutdown to Cleanup.
- If shutdown exceeds `terminationGracePeriodSeconds` (30s), Kubernetes sends SIGKILL.
- The configurable shutdown timeout (default 10s) ensures that shutdown completes well within the grace period.

### Architecture decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| **Signal handling** | `signal.NotifyContext` (context-based) | Modern Go pattern, testable, integrates with the context ecosystem |
| **Shutdown timeout** | Configurable through the `SHUTDOWN_TIMEOUT` env var | Allows per-service tuning. The default of 10s maintains current behavior |
| **Readiness drain** | `/ready` + `READINESS_DRAIN_DELAY` | Fail readiness first, wait for propagation, then shut down the HTTP server |
| **Cleanup sequence** | Explicit sequential (HTTP, then DB, then Tracer) | Predictable order, easier to debug, follows industry best practices |
| **K8s grace period** | `terminationGracePeriodSeconds: 30` | Provides a buffer (10s shutdown + 20s buffer) to prevent SIGKILL |
| **Error handling** | Log errors, continue cleanup | Non-blocking approach ensures every resource gets a cleanup attempt |
| **Backward compatibility** | Same external behavior | No breaking changes, only an internal implementation improvement |

## Configuration

### Environment variables

| Variable | Default | Max | Description |
|----------|---------|-----|-------------|
| `SHUTDOWN_TIMEOUT` | `10s` | `60s` | Go duration string for the shutdown timeout |
| `READINESS_DRAIN_DELAY` | `5s` | `30s` | Delay after readiness flips to 503, before HTTP shutdown |

Example values:

| Value | Use |
|-------|-----|
| `10s` | Default, suitable for most services |
| `30s` | For services with long-running requests |
| `5s` | For lightweight services |

### Kubernetes configuration

```yaml
# In Helm values or deployment manifest
spec:
  terminationGracePeriodSeconds: 30  # shutdown_timeout (10s) + buffer (20s)
  containers:
    - name: app
      env:
        - name: SHUTDOWN_TIMEOUT
          value: "10s"
        - name: READINESS_DRAIN_DELAY
          value: "5s"
```

### Interaction with terminationGracePeriodSeconds

Keep the sum within the pod grace period:

- `READINESS_DRAIN_DELAY` + `SHUTDOWN_TIMEOUT` + buffer ≤ `terminationGracePeriodSeconds`
- Example: 5s + 10s + 15s = 30s, so there is no SIGKILL under normal shutdown.

The rule, as one expression: keep `READINESS_DRAIN_DELAY + SHUTDOWN_TIMEOUT + buffer <= terminationGracePeriodSeconds`.

### Current configuration

The contract values are **uniform defaults, not per-service pins**. `READINESS_DRAIN_DELAY=5s` and `SHUTDOWN_TIMEOUT=10s` are the services' own defaults. The pod budget, `terminationGracePeriodSeconds`, is the `duynh` chart default (30s) in `duynhlab/helm-charts`. **No platform manifest overrides any of the three**, and the Compose stack sets none of them. A service that needs different numbers owns that override in its repository or chart values. The budget rule above is what a reviewer checks, not a table.

The order worker is the one exception to the *provenance*, not to the value. Since ADR-054 it is a raw pod template rather than a chart render, so its budget is the Kubernetes 30s default. That is the same number as the explicit 30s of the `duynh` chart, from a different source.

## Code pattern

All services follow this pattern in each service repository (`<service>-service/cmd/main.go`):

```go
var isShuttingDown atomic.Bool

// Liveness: always 200
r.GET("/health", func(c *gin.Context) {
    c.JSON(http.StatusOK, gin.H{"status": "ok"})
})

// Readiness: flips to 503 during shutdown drain
r.GET("/ready", func(c *gin.Context) {
    if isShuttingDown.Load() {
        c.JSON(http.StatusServiceUnavailable, gin.H{"status": "shutting_down"})
        return
    }
    c.JSON(http.StatusOK, gin.H{"status": "ok"})
})

ctx := context.Background() // records after the signal must not use the cancelled sigCtx

// Start server in goroutine — a serve failure is logged, not Fatal:
// Fatal is for bootstrap failures only
go func() {
    if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
        logger.Error(ctx, "Failed to start server", slogx.Err(err))
    }
}()

logger.ProcessStarted(ctx, slogx.ComponentAPI) // event: process.started

// Context-based signal handling — a separate sigCtx, so the logging ctx
// above is never the one that gets cancelled
sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
defer stop()

// Wait for shutdown signal
<-sigCtx.Done()
logger.Info(ctx, "Shutdown signal received")

// Fail readiness first and wait for propagation (VictoriaMetrics pattern)
isShuttingDown.Store(true)
drainDelay := cfg.GetReadinessDrainDelayDuration()
time.Sleep(drainDelay)

// Configurable timeout from config
shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.GetShutdownTimeoutDuration())
defer cancel()

// Explicit cleanup sequence (order matters!)
// 1. HTTP Server - stop accepting new connections first
outcome := slogx.OutcomeGraceful
if err := srv.Shutdown(shutdownCtx); err != nil {
    outcome = slogx.OutcomeError
    logger.Error(ctx, "HTTP server shutdown error", slogx.Err(err))
} else {
    logger.Info(ctx, "HTTP server shutdown complete")
}

// 2. gRPC server (services that serve one)
if grpcSrv != nil {
    grpcSrv.GracefulStop()
    logger.Info(ctx, "gRPC server shutdown complete")
}

// 3. Database - close after the servers stop
pool.Close()
logger.Info(ctx, "Database pool closed")

// 4. process.stopped BEFORE the OTel SDK shuts down — a record emitted
//    after it is dropped rather than exported
logger.ProcessStopped(ctx, slogx.ComponentAPI, outcome)

// 5. OTel SDK - flush spans, metrics and logs last
if tp != nil {
    if err := tp.Shutdown(shutdownCtx); err != nil {
        logger.Error(ctx, "OpenTelemetry shutdown error", slogx.Err(err))
    } else {
        logger.Info(ctx, "OpenTelemetry shutdown complete")
    }
}

logger.Info(ctx, "Graceful shutdown complete") // stdout only: the OTLP provider is already shut down
```

## Common failure modes

| Problem | Cause | Solution |
|---------|-------|----------|
| **SIGKILL during shutdown** | `terminationGracePeriodSeconds` too small | Increase to `shutdown_timeout + 20s` |
| **Long-running requests time out** | `SHUTDOWN_TIMEOUT` too short | Increase the timeout or optimize request handling |
| **Leaked database connections** | DB not closed in the shutdown sequence | Ensure an explicit `pool.Close()` in shutdown |
| **Missing trace spans** | Tracer not flushed | Call `tp.Shutdown()` before exit |
| **Requests during shutdown** | EndpointSlice update delay | Add a `preStop` hook with a small sleep |

## Verification

### Manual testing

A developer runs one service locally and stops it with SIGTERM. The `kill` command sends SIGTERM to the local process that matches `cmd/main.go`.

```bash
# 1. Run the service locally (any service repo)
cd user-service
go run cmd/main.go

# 2. Send SIGTERM (simulates Kubernetes)
kill -SIGTERM $(pgrep -f "cmd/main.go")

# 3. Check logs for shutdown sequence
# Expected output:
# {"level":"info","msg":"Shutdown signal received"}
# {"level":"info","msg":"HTTP server shutdown complete"}
# {"level":"info","msg":"Database closed"}
# {"level":"info","msg":"Tracer shutdown complete"}
# {"level":"info","msg":"Graceful shutdown complete"}
```

### Kubernetes testing

An operator restarts one Deployment and watches its pods terminate. The `kubectl rollout restart` command replaces every pod of the `user` Deployment in the `user` namespace, so run it on a cluster where that restart is acceptable.

```bash
# Watch pod termination
kubectl get pods -n user -w

# Trigger rolling update
kubectl rollout restart deployment user -n user

# Check events (should NOT see SIGKILL)
kubectl describe pod <pod-name> -n user | grep -i kill
```

## On this platform

| Object | File |
|--------|------|
| Shutdown code of each service | `<service>-service/cmd/main.go` in each service repository |
| `terminationGracePeriodSeconds` default (30s) | The `duynh` chart in `duynhlab/helm-charts` |
| Service manifests, where nothing sets the three values | [`kubernetes/apps/`](repo:homelab/kubernetes/apps/) |
| Compose stack, where nothing sets the three values | [`local-stack/compose.yaml`](repo:homelab/local-stack/compose.yaml) |

## Limits

| Item | Limit |
|------|-------|
| Temporal workers (`checkout-worker`, `order-worker`) | Not described by this contract yet. They follow a worker-specific lifecycle: task-slot draining, not HTTP draining. |
| `mockpay`, the SPA and the back-office portal | Out of scope of this contract. |

## Related

### On this site

- [Service communication](./communication.md): service endpoints and architecture.
- [Application logging](../observability/instrumentation/logs.md): JSON log format and levels.
- [Tracing architecture](../observability/tracing/architecture.md): OpenTelemetry integration.
- [Instrumentation policy](../observability/instrumentation/README.md): the sibling contract for telemetry.

### External references

- [Graceful Shutdown in Go (VictoriaMetrics)](https://victoriametrics.com/blog/go-graceful-shutdown/): the readiness drain and propagation delay pattern (primary reference).
- [Go signal.NotifyContext documentation](https://pkg.go.dev/os/signal#NotifyContext)
- [Kubernetes Pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)
- [Kubernetes EndpointSlices documentation](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/)
- [Gin framework graceful shutdown](https://github.com/gin-gonic/gin#graceful-shutdown)
