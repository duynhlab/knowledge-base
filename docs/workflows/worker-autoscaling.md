---
type: explanation
summary: "This page explains how a versioned Temporal worker gets its replica count from KEDA and the task-queue backlog, and the mechanics that a Kind drill exposed."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Worker autoscaling

This page explains how a **versioned Temporal worker** gets its replica count, why a plain HorizontalPodAutoscaler cannot do the job, and the non-obvious mechanics that showed up only when the design ran on a real cluster and was not only read about. It is for anyone who changes a worker, its scaler or an alert on either. The tasks (add a scaler, verify it, tune it, pause it, upgrade KEDA) are in [Operate worker autoscaling](worker-autoscaling-operations.md).

## Why it exists

A Temporal worker is not a web server. A web server is scaled on a signal that it *emits*: CPU, request rate, latency. A worker is scaled on a signal that lives **somewhere else entirely**: the depth of the task queue on the Temporal server. The worker itself looks perfectly idle while a thousand tasks wait for it.

Every decision on this page follows from that single fact, and most of the traps do too.

There is a second complication. This platform runs **versioned** workers (ADR-030). Several builds of the same worker can be alive at once. Each is pinned to the workflows that started on it, and each has its own Kubernetes Deployment that a controller creates and destroys. So "scale the worker" really means "scale *this version* of the worker, on the share of the backlog that belongs to *this version*, for as long as this version exists".

## How it works

The signal is the Temporal task-queue backlog. KEDA polls it from the frontend API every 15 s and drives an HPA for one versioned Deployment. The Temporal Worker Controller renders the scaler: one `ScaledObject` per *worker version*, from a `WorkerResourceTemplate`. It creates the scaler with the version and deletes it with the version.

The autoscaler owns the replica count. `spec.replicas` is **absent** from both `WorkerDeployment` objects. The deployed versions and bounds are in [On this platform](#on-this-platform).

```mermaid
flowchart LR
  subgraph temporal["Temporal server"]
    tq[("Task queue<br/>order-fulfillment")]
    fe["Frontend API"]
  end
  subgraph k8s["Kubernetes"]
    wc["Worker Controller<br/>renders one ScaledObject<br/>per live version"]
    keda["KEDA operator<br/>polls every 15s"]
    hpa["HPA<br/>min 1 / max 3"]
    dep["Deployment<br/>order-fulfillment-(build id)"]
  end
  tq -->|backlog| fe
  fe -->|DescribeWorkerDeploymentVersion| keda
  keda --> hpa --> dep
  wc -.->|creates, and deletes<br/>with the version| hpa
  dep -->|polls for tasks| tq
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  class wc,keda,hpa platform
  class fe,dep service
  class tq data
```

**Note:** The measurements on this page come from the ADR-055 drill on a from-scratch Kind cluster on 2026-09-05. The drill ran KEDA 2.20.2 and Worker Controller 1.9.0. They are historical observations, not measurements of the current version pins.

## Two writers on one replica field

The most expensive bug in this design is also the most boring: **two controllers that write `Deployment.spec.replicas`.**

The Temporal Worker Controller can manage replicas itself. One optional field on the `WorkerDeployment` object decides whether it does. The source of Worker Controller v1.9.0, in `api/v1alpha1/workerdeployment_types.go`, describes the field in these words:

```text
Number of desired pods. When set, the controller manages replicas for all active
worker versions. When omitted (nil), the controller creates versioned
Deployments with nil replicas and never calls UpdateScale on active versions —
following the Kubernetes-recommended pattern for HPA and other external
autoscalers.
```

Version 1.15.0, the deployed one, keeps the meaning. It deprecates `spec.replicas` in favour of `spec.deployment.replicas`, so both must stay unset.

So `replicas: 1` is not a harmless default. If it stays set, every reconcile writes the version back down while KEDA writes it up. The autoscaler renders correctly, validates, passes CI, and moves nothing.

The rule: whenever you hand a workload to an autoscaler, find the field that says who owns the replica count and *remove* it. This is not specific to Temporal. It is the same reason the Kubernetes docs tell you to drop `replicas` from a Deployment manifest once an HPA targets it. A GitOps repository makes it worse, because the manifest keeps re-asserting the value forever.

The validation script fails `make validate` if either `WorkerDeployment` carries `spec.replicas`. A guard is cheaper than remembering. It does not check the newer `spec.deployment.replicas`.

### How to see the fight

There is no error for this. Both writers behave correctly. The signature is in the events and the controller log:

```bash
# healthy: one line per genuine scaling decision
kubectl -n order get events --field-selector reason=ScalingReplicaSet \
  --sort-by=.lastTimestamp

# the fight: "scaling deployment" lines from the controller interleaved with
# HPA events on the same Deployment, at the reconcile interval
kubectl -n temporal logs deploy/temporal-worker-controller-manager | grep "scaling deployment"
```

Measured on the drill (2026-09-05), the healthy shape is exactly three events for a whole load cycle: `0 → 1` on create, `1 → 3` under load, and `3 → 1` after the cooldown. There are **zero** `scaling deployment` lines.

## Polling the API compared with reading a metric

The obvious way to autoscale on a queue is to scrape the queue depth into Prometheus, put an adapter in front of it, and let the HPA read it. Upstream even recommends that path for continuously loaded queues.

The drill produced an accidental, very clean measurement of what that costs.

| Time (UTC) | Event |
|---|---|
| 12:11:44 | KEDA scales the Deployment `1 → 3` |
| 12:12:00 | `approximate_backlog_count` first reads non-zero in VictoriaMetrics |
| 12:12:01 | the 30-second load test ends |

KEDA acted **16 seconds before the metric existed anywhere a query could see it.** The reason is not that KEDA is clever. KEDA asks the Temporal frontend directly, while the metric path has to wait for a 30-second scrape.

```mermaid
sequenceDiagram
    participant Q as Task queue
    participant KEDA
    participant SM as ServiceMonitor scrape (30s)
    participant VM as VictoriaMetrics
    Q->>KEDA: DescribeWorkerDeploymentVersion (poll 15s)
    KEDA->>KEDA: backlog = 24 → scale 1→3
    Note over KEDA: 12:11:44 — acted
    Q->>SM: /metrics
    SM->>VM: sample
    Note over VM: 12:12:00 — first non-zero sample
```

The lesson that generalises: a scraped metric is never "now". Its floor latency is the scrape interval, and anything that reacts to it inherits that floor. When the thing you react to is shorter-lived than the scrape interval, the metric path cannot see it at all. That is a *measurement* problem long before it is an autoscaling problem (see [Two ways a counter can mislead](#two-ways-a-counter-can-mislead)).

## Reading the backlog metric

`approximate_backlog_count` looks like one number per queue. It is not. On the drill **one application task queue carried 17 series**:

| Label | Values | What it means |
|---|---|---|
| `partition` | `0`, `1`, `2`, `3`, `__sticky__` | Temporal shards a task queue; the real depth of the queue is the **sum** |
| `task_type` | `Workflow`, `Activity` | two separate pools, with separate worker slots |
| `worker_version` | the build id, or `__unversioned__` | different populations, not duplicates |
| `taskqueue` | `order_fulfillment` | **no underscore in the label name, underscores in the value** |

Two wrong answers are easy to reach:

- `max by (taskqueue)` reads **one partition's share**. With four partitions a queue needs roughly 4× the backlog before a threshold trips.
- `sum by (taskqueue)` adds Workflow to Activity and the live version to `__unversioned__`. That number describes nothing.

The correct shape keeps `task_type` and `worker_version` apart and sums the rest, which is mainly `partition`:

```promql
sum by (taskqueue, task_type, worker_version) (approximate_backlog_count)
```

That mirrors what the scaler itself does. With a versioned template, KEDA calls `DescribeWorkerDeploymentVersion` and sums `ApproximateBacklogCount` across the task queues of the version, already aggregated over partitions.

There is one deliberate difference. KEDA does **not** split `task_type` (the `queueTypes` metadata is unset, so no type filter applies) and scales on Workflow + Activity combined. The alert splits them so that a page can name the starved pool. In a mixed-load incident the alert therefore trails the scaler and does not lead it. That is the correct direction for a rule whose message is *"the scaler is not coping"*.

### The SDK label

Do not trust the SDK label. The server emits `taskqueue`. The Go SDK emits `task_queue`, and its values use hyphens (`order-fulfillment`) where the server uses underscores (`order_fulfillment`). A dashboard panel grouped a server metric by the SDK label for weeks and never split: no error, no empty panel, one flat line that looked plausible.

## A scrape target that disappeared

`up == 0` cannot see a target that disappeared. This one cost a rule, and it is the most transferable lesson on the page.

A natural way to alert on a dead component is `up{job="x"} == 0`. That works when the process is down but the **scrape target still exists**: a pod that is failing its endpoint. It does **not** work when the target itself goes away. Scale the Deployment to zero and the Service loses its endpoint, so Prometheus has nothing to scrape and `up` for that job is **absent**, not `0`. `== 0` then matches nothing and the alert is silent.

Measured on the drill:

```text
up{job=~".*keda.*metrics-apiserver.*"}                       → no series
up{job=~".*keda.*metrics-apiserver.*"} == 0                  → no series  (cannot fire)
... == 0 or absent(up{job=~".*keda.*metrics-apiserver.*"})   → 1          (fires)
```

At the same time `kubectl -n order describe hpa` was already reporting `ScalingActive=False` / `FailedGetExternalMetric`. The component was unambiguously broken, and the alert written to catch it could not fire.

The rule: any "X is down" alert needs a second half that covers *X stopped being scraped at all*. Use either `absent(up{...})` on the same selector, or `absent(<a series only X emits>)`. Pick the second when the component has a signature metric. `KedaOperatorDown` uses `absent(keda_build_info)` and was therefore never vulnerable.

This is the same family as three earlier defects on the platform: an alert whose expression is syntactically perfect, evaluates without error, reports healthy, and matches nothing. `vmalert` shows `health=ok` for a rule that can never fire. **The only proof is to break the thing and watch the alert.**

## Two ways a counter can mislead

**A counter that gets deleted.** `DeleteScalerMetrics` in KEDA wipes `keda_scaler_detail_errors_total` whenever KEDA reconciles the `ScaledObject`. On the drill, 15 real trigger errors were logged in a 15-second window and the counter still read `0` afterwards, because the reconcile that fixed the problem also erased the evidence. A *sustained* failure keeps incrementing and alerts fine. This hides only transients.

**A counter you sampled too rarely.** `make e2e-load` reported `Backlog peak 0` while KEDA's own value peaked at 24. The harness samples a 30-second-scrape metric during a 30-second run, so it read zeros for the whole test (see [Polling the API compared with reading a metric](#polling-the-api-compared-with-reading-a-metric)). Its own hint, that the label must be wrong, sent the reader in the wrong direction entirely.

The rule: when a measurement disagrees with reality, check the *sampling* before you doubt the *query*. When a test asserts on a scraped metric, the run has to outlast the scrape interval by a comfortable margin.

## Retirement delays and the replica floor

A drained worker version is retired in two steps: the controller scales it to zero after `scaledownDelay`, then deletes the Deployment. The trap is the deletion condition:

```text
time.Since(drainedSince) > scaledownDelay + deleteDelay   AND   spec.replicas == 0   AND   no active pods
```

The delays **add**. Setting them equal to close the gap does not close it. With `24h / 24h` the zero happens at 24 h and the delete at 48 h, so the window gets *longer*.

The window mattered on the drill for this reason. In Worker Controller 1.9.0 the `ScaledObject` of the version stayed attached between the zero and the delete, and the executor in KEDA raises any target below `minReplicaCount` back to 1 on every poll. The controller re-zeroed it. That was a 0↔1 flap for the entire window. It is **KEDA**, not the HPA, that does the raise: a plain HPA refuses to act on a target that sits at 0, which is exactly why KEDA exists.

The fix was `deleteDelay: 0s`. The reconcile that observes the zero also deletes the Deployment, and nothing is left to raise.

Worker Controller 1.15.0, the deployed version, closes the window itself: it deletes the `ScaledObject` of a version as soon as it holds that version at zero. `deleteDelay: 0s` stays in both manifests. It now only removes an empty Deployment sooner.

Two tempting alternatives were both wrong:

| Option | Why it fails |
|---|---|
| `minReplicaCount: 0` / `idleReplicaCount: 0` | Stops KEDA raising the *drained* version, but now an idle **Current** version also drops to 0, and the controller floors the rollout target at 1. Same flap, on the version that matters |
| `autoscaling.keda.sh/paused-scale-in` | Also sets the scale-down policy of the HPA to `Disabled`, so 3 → 1 never happens after a load spike |

One more detail makes the delete fast enough. `Deployment.status.replicas` counts only **active** pods, and a pod with a `DeletionTimestamp` is not active. So the count reaches 0 the moment the pod is *marked*, not when its 30-second grace period expires. That is comfortably inside one 15-second KEDA poll.

## Rollouts, rollbacks and retirement

Nothing here needs a human step, but three interactions are worth knowing:

- **A new build id gets its own `ScaledObject`** as soon as its Deployment exists, and the old one keeps its own. That is the entire reason the scaler is a *template*: a hand-attached HPA would keep pointing at the outgoing Deployment.
- **A draining version keeps `minReplicaCount: 1`** until the server reports it drained. Do not "clean it up" by hand.
- **Retirement is `scaledownDelay: 1h` then an immediate delete** (`deleteDelay: 0s`). The controller removes the `ScaledObject` when it scales the version to zero, then the Deployment once no pod is active. [Retirement delays and the replica floor](#retirement-delays-and-the-replica-floor) explains the choice.

## Signals

Labels to expect on `keda_*` series: KEDA stamps its own `namespace` (the namespace of the `ScaledObject`), and the ServiceMonitor scrape stamps the namespace of the target. So the label from KEDA becomes **`exported_namespace`**. Dashboards and alerts filter on that, not on `namespace`.

| Where | What |
|---|---|
| Dashboard | Kubernetes → **KEDA — Worker Autoscaling** (`uid: keda`) |
| The health of KEDA itself | [KEDA autoscaling alerts](../observability/alerting/alert-catalog.md#keda-autoscaling), with [runbooks](../runbooks/keda/README.md) |
| Whether scaling is *working* | `TemporalTaskQueueBacklogGrowing` and `TemporalScheduleToStartLatencyHigh`, in the [Temporal alerts](../observability/alerting/alert-catalog.md#temporal--pyroscope--watchdog). These fire when the scaler is at its ceiling, not rendered, or failing its poll |
| The only proof an alert can fire | Break the thing and watch ([A scrape target that disappeared](#a-scrape-target-that-disappeared)) |

## On this platform

| Item | Deployed value |
|---|---|
| Autoscaler | KEDA `2.21.2`, namespace `keda`, Flux wave `keda-local` |
| Signal | Temporal task-queue backlog, polled from the frontend API every 15 s |
| Who renders the scaler | Temporal Worker Controller `1.15.0` (chart `0.34.0`): one `ScaledObject` per *worker version*, from a `WorkerResourceTemplate` |
| Bounds | `minReplicaCount: 1`, `maxReplicaCount: 3`, `targetQueueSize: 5`, `pollingInterval: 15`, `cooldownPeriod: 120` (both in seconds) |
| Who owns `replicas` | The autoscaler. `spec.replicas` is **absent** from both `WorkerDeployment` objects |
| Alerts | The [KEDA autoscaling alerts](../observability/alerting/alert-catalog.md#keda-autoscaling) and the two Temporal capacity rules in the [Temporal alerts](../observability/alerting/alert-catalog.md#temporal--pyroscope--watchdog) |

| Object | File |
|---|---|
| Scaler template for the order-fulfillment worker | [`kubernetes/apps/order-fulfillment-scaler.yaml`](repo:homelab/kubernetes/apps/order-fulfillment-scaler.yaml) |
| Scaler template for the checkout-abandon worker | [`kubernetes/apps/checkout-abandon-scaler.yaml`](repo:homelab/kubernetes/apps/checkout-abandon-scaler.yaml) |
| Validation script that refuses `spec.replicas` on a `WorkerDeployment` | [`scripts/flux-validate.sh`](repo:homelab/scripts/flux-validate.sh) |

## Related

### On this site

- [Operate worker autoscaling](worker-autoscaling-operations.md): add a scaler, verify it, tune it, pause it and upgrade KEDA.
- [ADR-055: KEDA worker autoscaling](../decisions/adr/ADR-055-keda-worker-autoscaling/): the decision, and the drill results in § As-built.
- [ADR-054: Temporal Worker Controller](../decisions/adr/ADR-054-temporal-worker-controller/): who owns the version lifecycle.
- [Alert catalog, KEDA autoscaling](../observability/alerting/alert-catalog.md#keda-autoscaling) and the [KEDA runbooks](../runbooks/keda/README.md).
- [RFC-0026](../decisions/rfc/RFC-0026/) and its [`research.md`](../decisions/rfc/RFC-0026/research.md): the proposal this page is distilled from. This page is the domain spin-off of that RFC (§ Observability & SLO impact, and § Autoscaling mechanics of the research, which is the `WorkerResourceTemplate` deep dive), plus what the Kind drill added.
- [Temporal workflows](temporal.md): worker versioning from the application side.

### External references

- [KEDA Temporal scaler](https://keda.sh/docs/latest/scalers/temporal/)
