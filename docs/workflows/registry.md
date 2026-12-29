---
type: reference
summary: "The workflow registry lists each Temporal workflow with its purpose, owner, worker and task queue, and gives the naming rules for a new one."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Temporal workflow registry

This page is the index of every Temporal workflow on the platform: what each one is for, who owns it, and where the detail lives. It is the canonical owner of the index, the ownership map and the naming rules. The behaviour of each workflow (steps, compensation, retry policy and the diagrams that explain them) belongs to [Temporal workflows](./temporal.md), and the role of each service is in the `## Temporal participation` section of its service page.

## Registry

Three workflows and two workers are implemented. All of them run in local-stack and in the cluster. The Temporal namespace is `mop`. The `peerdb` namespace on the same server holds PeerDB's own workflows, which are not listed here.

| Workflow | Purpose | Owner | Worker | Task queue | Detail |
|----------|---------|-------|--------|------------|--------|
| `OrderFulfillmentWorkflow` | Turn a committed order into money taken, stock committed and a shipment created, or undo all of it | order | `order-worker`, **versioned** as `order/order-fulfillment`, `Pinned` (ADR-030 model, ADR-054 mechanism) | `order-fulfillment` | [temporal.md § OrderFulfillmentWorkflow](./temporal.md#orderfulfillmentworkflow) |
| `CancellationWorkflow` | Give back what a cancelled order took, and park loudly when it cannot | order | `order-worker` (same worker) | `order-fulfillment` | [temporal.md § CancellationWorkflow](./temporal.md#cancellationworkflow) |
| `AbandonedCheckoutWorkflow` | Expire a checkout session the shopper walked away from | checkout | `checkout-worker`, **versioned** as `checkout/checkout-abandon`, `Pinned` (ADR-064) | `checkout` | [temporal.md § AbandonedCheckoutWorkflow](./temporal.md#abandonedcheckoutworkflow) |

## Work layer topology

The diagram below is the whole topology of the work layer: who starts each workflow, which queue carries it, which worker serves that queue, and what owns the lifecycle of that worker. It does not show how a workflow behaves step by step, or how a task finds the build its execution was stamped with. Those belong to [Temporal workflows](./temporal.md), and this page links them and does not restate them.

```mermaid
flowchart TD
  subgraph starters["Starters — who begins a workflow"]
    OAPI["order-service API<br/>+ start outbox (ADR-031)"]
    CAPI["checkout-service API<br/>every session mutation signals"]
  end

  subgraph wf["Workflows"]
    OFW["OrderFulfillmentWorkflow<br/>Pinned"]
    CW["CancellationWorkflow<br/>Pinned"]
    ACW["AbandonedCheckoutWorkflow<br/>Pinned (ADR-064)"]
  end

  subgraph srv["Temporal — namespace mop"]
    TS[("frontend · matching<br/>history · visibility")]
    QF["task queue<br/>order-fulfillment"]
    QC["task queue<br/>checkout"]
  end

  subgraph ctl["Lifecycle owners"]
    WC["Temporal Worker Controller<br/>derives build id · ramps · sunsets"]
  end

  subgraph run["Workers"]
    OWc["order-worker · Current build<br/>takes new workflows"]
    OWd["order-worker · draining build<br/>serves only its pinned work"]
    CKW["checkout-worker · Current build<br/>1–3 replicas, scaled by KEDA"]
  end

  subgraph down["What activities reach"]
    DS["inventory · shipping<br/>payment · notification · cart"]
    CDB[("checkout DB<br/>its own rows only")]
  end

  KEDA["KEDA + one ScaledObject per version<br/>scales on task-queue backlog<br/>ADR-055 — installed 2026-09-05"]

  OAPI --> OFW
  OAPI --> CW
  CAPI --> ACW
  OFW --> QF
  CW --> QF
  ACW --> QC
  QF -.->|"tasks, matched by build id"| OWc
  QF -.->|"tasks, matched by build id"| OWd
  QC -.-> CKW

  WC -->|"creates one Deployment<br/>per build id"| OWc
  WC --> OWd
  WC -->|"sets Current / Ramping<br/>via the Temporal API"| TS
  WC -->|"creates one Deployment<br/>per build id (ADR-064)"| CKW

  OWc --> DS
  OWd --> DS
  CKW --> CDB

  KEDA -->|"backlog per build id<br/>(gRPC :7233)"| TS
  KEDA -->|"replicas 1–3"| OWc
  KEDA -->|"replicas 1–3"| CKW
  KEDA -.->|"floor 1 while draining"| OWd

  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
  classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
  class OAPI,CAPI,OFW,CW,ACW service
  class OWc,OWd,CKW worker
  class WC platform
  class TS,DS,CDB data
  class QF,QC external
  class KEDA platform
```

| Colour or line | Meaning |
|---|---|
| Cyan | Application code |
| Orange | Running worker pods |
| Purple | What owns the lifecycle of a worker |
| Green | Temporal and the stores that activities write to |
| Grey | Task queues, drawn inside the Temporal subgraph because the server owns them |
| Dotted edge | Task dispatch (the server chooses the worker; nothing pushes), and the one-replica floor that KEDA keeps under a draining build |

### Build and scaling detail

The Draw.io view below answers the same question one level down, for the build and scaling detail that the Mermaid map summarises:

- the Progressive rollout that the Worker Controller runs per build;
- the ScaledObject that KEDA runs per version, and the backlog it reads from the frontend;
- the persistence of the server in `platform-db`;
- the services that the activities call.

[![Temporal work layer and KEDA autoscaling: starters, the Temporal server, the two WorkerDeployments, the Worker Controller and KEDA](diagrams/temporal-keda.svg)](diagrams/temporal-keda.svg)
Source: [`workflows/temporal-keda.drawio`](diagrams/temporal-keda.drawio) · [PNG](diagrams/img/temporal-keda.png)

### One release across its builds

The companion view answers how one release moves through its builds: the rollout and the per-build scaling for order-fulfillment mid-ramp. The canonical explanation is [`temporal.md` § Worker Deployment Versioning](temporal.md#worker-deployment-versioning-as-built).

[![One worker release: build A Current and build B Ramping, each with its own Deployment and ScaledObject, the Worker Controller setting Ramping and Current on the server, and KEDA scaling each build on its own backlog](diagrams/temporal-worker-versions.svg)](diagrams/temporal-worker-versions.svg)
Source: [`workflows/temporal-worker-versions.drawio`](diagrams/temporal-worker-versions.drawio) · [PNG](diagrams/img/temporal-worker-versions.png)

### The topology in plain terms

There are three workflows, two queues and two workers. Since [ADR-064](../decisions/adr/ADR-064-all-workers-under-controller/) there is ONE lifecycle: the Temporal Worker Controller owns both workers. Until 2026-08-27 checkout-worker was a plain HelmRelease, and that asymmetry was the thing to carry away. The cost ledger retired it: every checkout tag move owed a hand-written replay-safety essay, and four of them had accumulated in its manifest.

Both order workflows share **one** queue and therefore one worker, so a build that refuses one of them refuses both. Each worker exists in the plural. The Current build takes new workflows while a draining build keeps serving only the executions stamped with it. A controller, not a person, decides when the draining build may go.

`AbandonedCheckoutWorkflow` sits alone on its own queue and touches nothing but its own rows. A run ends when its session is confirmed, cancelled or expired, which is normally within about 30 minutes of the last activity. So an old build drains soon after shoppers stop touching the sessions it watches. Only a run with 500 resets rolls over with Continue-As-New, and the new run stays on the same pinned build.

KEDA runs since 2026-09-05 ([ADR-055](../decisions/adr/ADR-055-keda-worker-autoscaling/)). The controller renders one `ScaledObject` per running build id from a `WorkerResourceTemplate`. The `temporal` scaler of KEDA polls the frontend for the backlog of that version every 15 s. Replicas go 1 → 3 at five queued tasks per replica, and never below 1 while a build may still hold pinned workflows. The state of the Kind audit is in [Limits](#limits).

## What each workflow is for

### Order fulfillment

**`OrderFulfillmentWorkflow`** starts when an order row commits and the shopper has been told the order is being processed. It authorises payment, reserves stock, creates the shipment, captures the money and confirms the order. Failure before the pivot undoes every completed step. Failure after it does not roll back. Participants: inventory, shipping, payment, notification, cart.

### Order cancellation

**`CancellationWorkflow`** starts when a cancel request is accepted. It reads what the order actually took (shipment, payment state, reservation state) and returns each of them, then completes the cancellation. The state of the order carries the outcome, and anything that will not converge parks in `manual_review` with a reason an operator can act on. The run itself fails only when that park cannot be written. Participants: shipping, payment, inventory, notification.

### Abandoned checkout

**`AbandonedCheckoutWorkflow`** is signalled by every session mutation and started by the first one. When its timer fires it asks the database whether the deadline of the session has really passed, and expires the row only if it has. It touches no other service and holds nothing. The deadline on the row is the only clock, so a lost signal delays an expiry and does not cause a wrong one.

## Workers

Both workers run in local-stack and in the cluster on namespace `mop`. Since ADR-064 each is **one** manifest for the same reason: one `WorkerDeployment` per worker, forever. A release edits the image tag line. The files are in [Where it lives](#where-it-lives).

The order worker is **versioned**, and its lifecycle belongs to the Temporal Worker Controller (ADR-054). A single `WorkerDeployment` declares the worker. The controller derives a build id from the image tag and the pod template, creates one Deployment per version, ramps traffic onto it, and deletes a version an hour after the server reports it drained. A release edits the image tag and nothing else.

The determinism contract is unchanged and is still the point. Phase 4 of [RFC-0021](../decisions/rfc/RFC-0021/) removed the branch that kept stock at product-service, in order 1.13.0. Every build since then **refuses** a history from before it and does not re-route it. Such a saga, left with no poller, would stall holding stock and an authorization. That is why retirement waits on `drainedSince` and not on the judgement of a person.

The checkout worker follows the same mechanism since [ADR-064](../decisions/adr/ADR-064-all-workers-under-controller/): it is a `WorkerDeployment` (`checkout-abandon`, Pinned) with the same Progressive rollout. [RFC-0026](../decisions/rfc/RFC-0026/) originally left it unversioned.

## Standard roles

| Role | Meaning | In service doc |
|------|---------|----------------|
| **None** | No Temporal | Table 1 row `Temporal: None` + 3-line section |
| **Orchestrator** | Owns workflow + worker | Table 1 Worker + Temporal rows; full `## Temporal participation` |
| **Client** | StartWorkflow / SignalWithStart only | Table 1 Temporal row; section explains detached context |
| **Participant (gRPC)** | RPC called by an activity | Table 1 `Temporal: Participant`; gRPC table **Saga** column |
| **Participant (side-effect)** | REST/internal call from an activity | Table 1 `Temporal: Participant`; HTTP route + best-effort note |

## Per-service snapshot

| Service | Temporal role | Detail |
|---------|---------------|--------|
| user, review, analytics | **None** | |
| shipping, payment, notification, inventory | **Participant (gRPC)** | Order saga |
| product | **None** | Former participant. `ReserveStock`/`ReleaseStock` left the contract in pkg v0.33.0 / product 1.7.0. It serves `BatchGetCurrentPrices` to checkout, which is not a saga step |
| cart | **Participant (side-effect)** | `ClearCart` activity, over REST |
| order | **Orchestrator** | `OrderFulfillmentWorkflow` + `CancellationWorkflow` |
| checkout | **Orchestrator** | `AbandonedCheckoutWorkflow` |

## Naming rules (new workflows)

| Concept | Pattern | Current examples |
|---------|---------|------------------|
| Workflow type | `{Domain}{Process}Workflow` | `OrderFulfillmentWorkflow`, `AbandonedCheckoutWorkflow` |
| Task queue | kebab-case, one queue per worker pool | `order-fulfillment`, `checkout` |
| Workflow ID | `{process-kebab}-{business-key}` | `order-fulfillment-<orderID>`, `order-cancellation-<orderID>-v<epoch>` |
| Worker | `{owner-service}-worker` (same image, `args: ["worker"]`) | `order-worker`, `checkout-worker` |
| `WorkerDeployment` object | the process it runs, in kebab-case | `order-fulfillment`, `checkout-abandon` |
| Activity | `{Verb}{Noun}` in orchestrator repo | `ReserveInventory`, `ExpireIfDue`, `ClearCart` |
| Participant contract | gRPC/HTTP doc in **owning service** | `PaymentService.Authorize` → [payments.md](../services/api/payments.md) |

A workflow ID carries a version suffix only when the same business key may legitimately run the process more than once. `order-cancellation-…-v<epoch>` is the one case today, because an order can re-enter cancellation after an operator resolves it.

## Adding a workflow

1. Add a row to this registry **before** shipping code, with a Purpose that says what it is for and not what it is called.
2. Add a section to [temporal.md](./temporal.md) in the same shape as the existing three: what it is for, what starts it, what it guarantees, its steps, and how it ends. Include at least one diagram.
3. Orchestrator service doc: write the full `## Temporal participation` section.
4. Each participant doc: update the gRPC/HTTP table and the **Saga** column on the relevant RPC or route.
5. Do **not** paste step tables into the participant service docs. They link the deep dive.

## Where it lives

| Object | File |
|---|---|
| Order worker `WorkerDeployment`, with the image tag line a release edits | [`kubernetes/apps/order-worker.yaml`](repo:homelab/kubernetes/apps/order-worker.yaml) |
| Checkout worker `WorkerDeployment`, with the image tag line a release edits | [`kubernetes/apps/checkout-worker.yaml`](repo:homelab/kubernetes/apps/checkout-worker.yaml) |
| Both workers in local-stack | [`local-stack/compose.yaml`](repo:homelab/local-stack/compose.yaml) |

## Limits

| Item | Limit |
|---|---|
| Kind audit of the KEDA scaler (ADR-055), 2026-09-05 | 11 of its 12 rows were verified. The delete of a drained build was not observed, because it needs a `drainedSince + 1h` wait. |

## Related

- [Temporal workflows](./temporal.md): the three workflows as built, plus saga theory and operations.
- [Service contracts](../services/README.md#service-contracts): the platform deployment rollup.
- [ADR-030](../decisions/adr/ADR-030-temporal-workflow-versioning/): the versioning model.
- [ADR-054](../decisions/adr/ADR-054-temporal-worker-controller/): the worker lifecycle.
- [ADR-031](../decisions/adr/ADR-031-fulfillment-start-outbox/): the start outbox.
- [RFC-0021](../decisions/rfc/RFC-0021/): a design record.
