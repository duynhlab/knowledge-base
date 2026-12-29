---
type: explanation
summary: "Temporal coordinates cross-service transactions with retries and compensating actions."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Temporal workflows

Three Temporal workflows make the platform's cross-service transactions durable, retryable, observable and compensatable, and one of them exists only to notice when a shopper stopped. This page is for anyone who needs to learn why an order needs compensation, trace fulfillment, cancellation or checkout expiry, or run the workers and investigate an alert. The one-line index of every workflow is the [workflow registry](./registry.md).

## Why it exists

### Why orders need a saga

One order touches independent order, inventory, shipping, and payment databases, plus an external payment provider. A normal database transaction cannot cover all of them. The platform therefore uses an orchestrated Saga: each service commits locally, Temporal records durable progress, and failures before the pivot trigger compensating actions in reverse.

That saga is the biggest of the three workflows here, but not the only one. This page is the deep dive for all three: the order fulfilment saga, the cancellation unwind that gives back what it took, and the checkout timer that expires an abandoned session.

| Before Temporal | With the current Saga |
|-----------------|-----------------------|
| Post-commit side effects could be lost after a pod restart | Workflow history resumes from durable state |
| Stock reservation was incomplete | Inventory reserves and releases stock idempotently |
| Partial work had no automatic undo | Shipping, stock, and payment have compensations |
| A caller could not inspect in-flight work | Temporal UI, traces, logs, and metrics expose execution |
| Request latency could depend on every downstream | Checkout confirm returns **201**; order row is **`pending`**; fulfillment continues asynchronously |
| A crash between committing the order and starting the workflow stranded it `pending` forever | The order and the intent to start commit **together**; a dispatcher retries what the inline start could not do ([ADR-031](../decisions/adr/ADR-031-fulfillment-start-outbox/)) |

```mermaid
flowchart LR
    Checkout -->|"confirm → gRPC CreateOrder"| Order["order-service"]
    Order -->|"start workflow"| Temporal
    Temporal --> Worker["order-worker"]
    Worker --> Inventory
    Worker --> Shipping
    Worker --> Payment
    Worker --> Notification
    Worker -.->|"internal REST clear (by design)"| Cart

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class Checkout,Order,Inventory,Shipping,Payment,Notification,Cart service;
    class Worker worker;
    class Temporal platform;
```

### Why Temporal

Before Temporal, `order-service` committed the `orders` row and then, on **detached contexts**, made best-effort calls to notification (gRPC) and cart-clear (REST). The consequences:

- **No durability and no retry.** If a downstream call failed, or the pod restarted mid-flight, the side effect was **lost**: logged and forgotten. There was no record that it still needed doing.
- **Inventory was a TODO.** Stock was never decremented at checkout.
- **No shipment** was created proactively.
- **No compensation.** A partial failure (say, stock taken but shipment failed) left the system in an inconsistent state with no automatic rollback.

These are the textbook problems a **workflow engine** solves. Temporal gives the platform **durable execution**. Workflow and activity state is persisted at every step, so a crash resumes exactly where it left off. Activities retry under a policy. The saga pattern (append a compensation as each step succeeds, run them in reverse on failure) is expressed as ordinary, testable Go. The full rationale and the rejected alternatives (transactional outbox, message-queue choreography, hand-rolled orchestration) are in **[ADR-001](../decisions/adr/ADR-001-adopt-temporal-for-order-fulfillment/)**.

### When to use Temporal

Temporal is powerful but not free. It adds an operational dependency and a programming model. Reach for it deliberately.

| Reach for Temporal when… | Don't. Use a plain call or handler when… |
|---|---|
| A unit of work spans **multiple services/steps** and must be **all-or-nothing** with compensation (the order saga). | It's a single-service CRUD or read. A normal HTTP/gRPC handler is simpler. |
| Steps must **survive process restarts** and be **retried** until they succeed (or are compensated). | The operation is naturally idempotent and a client retry is acceptable. |
| The flow is **long-running** (waits, timers, human-in-the-loop, polling an external system). | It's a synchronous, **low-latency hot path** where the caller needs the result now. |
| You need **visibility** into in-flight/stuck executions and their history. | Fire-and-forget with at-most-once semantics is genuinely acceptable. |
| You want **exactly-once effects** via idempotency keys + durable de-dup. | A message queue + idempotent consumer already covers it and you don't need orchestration. |

Rule of thumb: **orchestration of stateful, multi-step, must-not-be-lost work goes to Temporal. Stateless request/response does not.**

## How it works

The theory comes first: why a workflow engine at all, why not a distributed transaction, and what a saga guarantees. Everything in this section is general. The platform-specific implementation follows from [the three workflows](#the-three-workflows) onward.

### The distributed transaction problem

A single ACID transaction gives all-or-nothing across everything it touches, but only *within one database*. The platform's checkout spans separate databases owned by separate services. That is deliberate: each service owns its data.

```mermaid
flowchart LR
    Checkout["Checkout (one business action)"]
    Checkout --> O[("order DB")]
    Checkout --> P[("inventory DB<br/>stock")]
    Checkout --> S[("shipping DB")]
    Checkout --> Pay[("payment DB")]
    Checkout --> Prov["external card provider<br/>(not a database)"]
```

`BEGIN … COMMIT` in the order database can't roll back a stock reservation in the inventory database or a charge at the card provider. The platform needs atomicity *across* resources, which is exactly what 2PC was designed for.

### How two-phase commit works

2PC makes a write atomic across multiple resources using a **coordinator** and two rounds. In round 1 (**prepare**), the coordinator asks every participant "can you commit?". Each participant does the work, locks the rows, writes to its log, and votes yes or no, but does **not** commit yet. In round 2 (**commit**), if *all* voted yes, the coordinator tells everyone to commit. If *any* voted no (or timed out), it tells everyone to abort.

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant A as Participant A
    participant B as Participant B
    Note over C,B: Phase 1 — prepare
    C->>A: prepare
    C->>B: prepare
    A-->>C: vote yes (rows locked, not committed)
    B-->>C: vote yes (rows locked, not committed)
    Note over C,B: Phase 2 — commit
    C->>A: commit
    C->>B: commit
    A-->>C: ack
    B-->>C: ack
```

Guarantee: **atomic + immediately consistent** across all participants. This is real and useful inside one DB engine, or across XA resources in a single trust domain (some RDBMS + message brokers).

### Why 2PC does not fit this platform

- **No XA across independent service databases.** 2PC needs every participant to speak a distributed-transaction protocol under one coordinator. The platform's services expose HTTP/gRPC APIs, not XA resource managers. There is nothing to enlist.
- **Blocking coordinator = availability hit.** Between prepare and commit, every participant holds locks. If the coordinator or *one* participant stalls, the others stay locked, waiting. This is the CAP tradeoff in the flesh: 2PC chooses consistency over availability. A checkout path that locks stock + payment rows until a slow participant answers is exactly the stall the platform can't afford.
- **The card provider isn't a transactional resource.** An external payment API can't "prepare" a charge and hold it in a coordinator's transaction. It has its own auth/capture model. No amount of 2PC reaches across that boundary.
- **Tight temporal coupling.** 2PC assumes all participants are up *together* for the whole exchange. Microservices deploy and restart independently. A saga survives a participant being briefly down: the step retries later.

The blocking problem, drawn out. One slow participant freezes everyone:

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant A as Participant A
    participant B as Participant B
    C->>A: prepare
    A-->>C: vote yes, rows LOCKED and holding
    C->>B: prepare
    Note over B: stalls — GC pause, restart, network...
    Note over A: still holding its locks,<br/>waiting for phase 2
    Note over C: can't commit (needs all votes)<br/>can't abort cleanly either
    Note over A,B: everyone blocked until B answers<br/>or a timeout fires → availability lost
```

Compare that to a saga: if payment is briefly down, the `AuthorizePayment` step **retries later**, and nothing else is holding a lock in the meantime.

So the atomic-distributed-transaction route is closed. The platform gives up "all writes commit together, instantly" and designs for **eventual consistency** instead.

### The saga pattern

A **saga** is a sequence of *local* transactions. Each step commits in its own service's database immediately. If a later step fails, the saga runs a **compensating** transaction for each completed step, in reverse. This is a *semantic* undo, not a rollback: the original commit already happened and may be visible.

```mermaid
sequenceDiagram
    participant Orch as Orchestrator
    participant S1 as Service A
    participant S2 as Service B
    participant S3 as Service C
    Orch->>S1: step 1 (local commit)
    Orch->>S2: step 2 (local commit)
    Orch->>S3: step 3 — FAILS
    Note over Orch,S3: run compensations in reverse
    Orch->>S2: compensate step 2
    Orch->>S1: compensate step 1
```

**Orchestration vs choreography.** A saga can be *choreographed* (each service reacts to the previous one's events, with no central brain) or *orchestrated* (one component drives the steps and compensations explicitly). This platform chose **orchestration via Temporal**. Durable execution makes the orchestrator itself crash-proof, and the flow is readable in one place. See [ADR-001](../decisions/adr/ADR-001-adopt-temporal-for-order-fulfillment/) for why orchestration beat choreography and a hand-rolled outbox here.

### Saga properties: compensation, idempotency, and pivot

- **Eventual consistency.** Between steps the system is *temporarily inconsistent* (stock reserved but order not yet confirmed). It converges: either the saga completes forward, or compensations return it to a consistent state.
- **Compensation ≠ rollback.** You can't `ROLLBACK` a committed local transaction from another service. You issue a *new* transaction that undoes its effect semantically. Money makes this vivid: undoing an authorized-but-uncaptured hold is a **void**, and undoing a *captured* charge is a **refund**. They are different operations, because the money already moved.
- **Idempotency is mandatory.** Steps and compensations *will* be retried (network timeout, worker crash, orchestrator replay). Each must be safe to run more than once, or a retry double-charges or double-reserves. This is enforced by storage design, not hope (see [As-built notes and roadmap](#as-built-notes-and-roadmap)).
- **The pivot (point of no return).** One step flips the saga from "still-compensatable" to "must-complete-forward". Before the pivot, failures compensate backward. After it, the business outcome is not rolled back, and remaining work proceeds forward according to its retry policy.

The two halves of a saga, split by the pivot:

```mermaid
flowchart TD
    Start([Start]) --> S1[Step 1]
    S1 --> S2[Step 2]
    S2 --> S3[Step 3]
    S3 --> Pivot{{"PIVOT<br/>point of no return"}}
    Pivot --> S4[Step 4]
    S4 --> Done([Done])
    S1 -. on failure .-> Comp["compensate<br/>backward → mark failed"]
    S2 -. on failure .-> Comp
    S3 -. on failure .-> Comp
    S4 -. on failure .-> Retry["retry forward<br/>per policy"]
    Retry --> S4
    subgraph before ["Before pivot — safe to undo"]
        S1
        S2
        S3
    end
    subgraph after ["After pivot — only go forward"]
        S4
    end
```

Why a pivot exists: some step commits the business outcome (here, confirming the order after money is captured). Past that point, undoing would be worse than finishing. The current workflow therefore never rolls back a confirmed order. Notification, receipt, and cart clearing use bounded retries and are logged if they still fail.

### 2PC vs saga tradeoffs

| Dimension | Two-phase commit | Saga (the platform's choice) |
|---|---|---|
| Consistency | Immediate, atomic across all | **Eventual** (converges via compensations) |
| Availability | Low: blocking coordinator holds locks | High: steps are independent, retryable |
| Coupling | Tight: all participants up together | Loose: survives a participant being down |
| Failure model | Abort → everyone rolls back | Compensate completed steps in reverse |
| External services | Can't enlist a non-XA card API | First-class: a step is an API call |
| Complexity cost | Coordinator + XA plumbing | Compensations + idempotency + orchestration |
| Visibility | Opaque coordinator state | Every step/compensation is a durable event |

### When 2PC is the better choice

Sagas aren't universally "better". They are the right tool when data is spread across independent services. Reach for a single ACID transaction or 2PC when:

- All the data lives in **one database**. Use a normal transaction: no saga needed, no eventual consistency to reason about.
- You have genuinely **XA-capable resources in one trust domain** (for example an RDBMS + an XA message broker) and need strict immediate consistency.
- The cost of temporary inconsistency is unacceptable *and* the availability hit of blocking is acceptable. That is rare in user-facing paths, and sometimes true in back-office batch systems.

A quick decision aid:

```mermaid
flowchart TD
    Q1{"All data in<br/>ONE database?"}
    Q1 -->|yes| T["Single ACID transaction<br/>(no saga, no 2PC)"]
    Q1 -->|no| Q2{"All participants<br/>XA-capable in one<br/>trust domain?"}
    Q2 -->|"yes + need strict<br/>immediate consistency"| TPC["Two-phase commit<br/>(accept the blocking cost)"]
    Q2 -->|"no — separate services<br/>or an external API"| SAGA["Saga<br/>local txns + compensations"]

    classDef pick fill:#dcfce7,color:#14532d,stroke:#16a34a;
    class SAGA pick;
```

If you're crossing service boundaries or touching a third-party API, the saga is almost always the answer (the green path). That is why it's the shape of every cross-service business action on this platform.

## The three workflows

Three workflows run on this platform. Two belong to order-service and share a task queue. One belongs to checkout-service and shares nothing. Each gets its own section below with the same shape: what it is for, what starts it, what it guarantees, what it does step by step, and how it ends. The machinery they have in common follows.

| | `OrderFulfillmentWorkflow` | `CancellationWorkflow` | `AbandonedCheckoutWorkflow` |
|---|---|---|---|
| **Owner** | order-service | order-service | checkout-service |
| **Task queue** | `order-fulfillment` | `order-fulfillment` (same worker) | `checkout` |
| **Started by** | the order row committing | a cancel request being accepted | every session mutation, via Signal-With-Start |
| **Workflow ID** | `order-fulfillment-<orderID>` | `order-cancellation-<orderID>-v<epoch>` | `checkout-abandon-<sessionID>` |
| **Shape** | ten forward steps around a pivot, compensating in reverse | a one-shot unwind that only moves forward | a timer and two signals in a loop |
| **Talks to** | payment, inventory, shipping, notification, cart | payment, inventory, shipping, notification | nothing: one table in its own database |
| **Ends as** | `confirmed` · `failed` · `compensated` · `manual_review` | `cancelled` · `manual_review` | `expired` · `gone` · finalized |
| **Versioned** | **Pinned** (ADR-030) | **Pinned** (ADR-030) | **Pinned** (ADR-064) |

The contrast in that last row is worth understanding before reading further. The two order workflows hold money and stock while they run, so they are pinned to the worker build that started them. A rolling replacement would hand a half-finished saga to code that may disagree about what it already did. The checkout timer holds nothing. Its only authority is a timestamp in a database row, which is why it could run unversioned until 2026-08-27. Since [ADR-064](../decisions/adr/ADR-064-all-workers-under-controller/) it is Pinned under the controller anyway. A rolling deploy did not become unsafe. The reason is that "safe" had to be re-argued by hand in the manifest on every tag move, and Pinned routing plus the replay corpus replaced those essays with machinery.

```mermaid
flowchart LR
    Shopper["shopper"] -->|"creates or edits a session"| CO["checkout-service"]
    CO -.->|"Signal-With-Start on every mutation"| ACW["AbandonedCheckoutWorkflow<br/>queue: checkout"]
    CO -->|"confirm → CreateOrder"| ORD["order-service"]
    ORD -->|"after the order row commits"| OFW["OrderFulfillmentWorkflow<br/>queue: order-fulfillment"]
    Shopper -->|"asks to cancel an order"| ORD
    ORD -->|"one run per cancel episode"| CW["CancellationWorkflow<br/>queue: order-fulfillment"]

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    class CO,ORD service;
    class ACW,OFW,CW worker;
    class Shopper external;
```

The dotted edge is the only one that is not a direct call: the session workflow is signalled, and started if it is not already running, by the same request that mutated the session.

## OrderFulfillmentWorkflow

**What it is for.** An order row exists and the shopper has been told "we are processing it". This workflow is what makes that true. It takes the money, holds the stock, creates the shipment, and confirms the order. If any of that fails before the point of no return, it undoes everything it did and leaves the order `failed` with no money moved.

**What starts it.** The order row committing. The start is deliberately *not* inside that transaction, because Temporal cannot join a PostgreSQL transaction. The commit also writes an outbox row, and a dispatcher guarantees the workflow eventually starts even if the process dies in between. See [how the saga gets started](#how-the-saga-gets-started).

**What it guarantees.** Exactly one saga per order, enforced by the workflow ID. Before the pivot, either everything succeeds or every completed step is compensated. After the pivot, nothing is rolled back: the order is confirmed and the remaining steps are best-effort. When a compensation itself cannot converge, the order parks in `manual_review` rather than being reported as cleanly failed.

### Steps and compensation

| # | Forward step | Service | Compensation if a later pre-pivot step fails |
|---|--------------|---------|-----------------------------------------------|
| 0 | `AuthorizePayment` | Payment | `VoidPayment` after authorization succeeds, or when its outcome is in doubt |
| 1 | `ReserveInventory` | Inventory | `ReleaseInventory` |
| 2 | `CreateShipment` | Shipping | `CancelShipment` |
| 3 | `CapturePayment` | Payment | `RefundPayment` if the following pivot fails |
| 4 | `ConfirmOrder` | Order | **Pivot**: failure compensates; success commits the business outcome |
| 5 | `SendNotification` | Notification | None; post-pivot best-effort |
| 6 | `SendReceipt` | Notification | None; post-pivot best-effort |
| 7 | `ClearCart` | Cart | None; post-pivot best-effort REST exception |
| 8 | `CommitInventory` | Inventory | None; **mandatory forward**. A confirmed order retries it until it converges, and a reservation left uncommitted is the reconciler's job |
| 9 | `Complete` | Order | None; best-effort `confirmed → completed` ladder write (RFC-0021 P5). Failure is counted, never compensated |

`CommitInventory` runs *after* the customer-visible tail, and the order matters. Putting it first would mean that during an inventory degradation the shopper gets no confirmation email and keeps a full cart, re-checks out, and receives a second order id that workflow-ID deduplication cannot catch. The shopper would be charged twice for one purchase.

Stage boundaries also write the `order_processing_projection` row (best-effort, ~7 s budget) so `/details` can render progress. A lost write self-heals at the next boundary.

The actual execution order is important: authorize early, capture late, then confirm the order. This fails a declined payment before reserving inventory and keeps captured money as close as possible to the pivot.

A Temporal worker drives the order-fulfillment saga. Payment is an unconditional part of every run (the `PAYMENT_ENABLED` rollout flag was removed in P3.exit):

```mermaid
sequenceDiagram
    participant W as Order Saga
    participant Pay as payment
    participant Inv as inventory
    participant Ship as shipping
    W->>Pay: AuthorizePayment (hold)
    Note over Pay: declined? → order failed,<br/>nothing else touched
    W->>Inv: ReserveInventory
    W->>Ship: CreateShipment
    W->>Pay: CapturePayment (take the money)
    W->>W: ConfirmOrder  ← PIVOT
    Note over W: after pivot: SendNotification, SendReceipt, ClearCart,<br/>then CommitInventory (forward-only)
```

**Authorize-early / capture-late** ([ADR-009](../decisions/adr/ADR-009-saga-authorize-early-capture-late/)): authorize first so a declined card fails fast before the saga reserves stock or creates a shipment. Capture only immediately before the pivot, once fulfillment is secured. Compensations are **state-dependent**:

| Failure point | Compensations (reverse order) |
|---|---|
| AuthorizePayment fails | A decline → FailOrder only, because no hold exists. Any other failure may have placed the hold → VoidPayment → FailOrder |
| ReserveInventory fails | VoidPayment → FailOrder. An `INSUFFICIENT_STOCK` or `SKU_NOT_FOUND` reserve took nothing, so no release is attempted; any other failure is ambiguous and releases first |
| CreateShipment fails | CancelShipment (the call may have landed) → ReleaseInventory → VoidPayment → FailOrder |
| CapturePayment fails | CancelShipment → ReleaseInventory → VoidPayment → FailOrder |
| ConfirmOrder (pivot) fails | **RefundPayment** → CancelShipment → ReleaseInventory → FailOrder |

The captured-but-confirm-failed window is the reason a **refund** compensation exists at all. Capture happens one step before the pivot, so there is a small window where money moved but the order didn't confirm.

**Compensation in action**, as a concrete failure walkthrough. Say stock is reserved and shipment created, then `CapturePayment` fails. The saga undoes the completed steps in reverse and lands the order in `failed`:

```mermaid
sequenceDiagram
    participant W as Order Saga
    participant Pay as payment
    participant Inv as inventory
    participant Ship as shipping
    W->>Pay: AuthorizePayment ✓ (hold placed)
    W->>Inv: ReserveInventory ✓
    W->>Ship: CreateShipment ✓
    W->>Pay: CapturePayment ✗ FAILS
    Note over W: compensate completed steps, in reverse
    W->>Ship: CancelShipment (undo step 2)
    W->>Inv: ReleaseInventory (undo step 1)
    Note over Pay: the authorized hold is explicitly voided — no money moved
    W->>W: FailOrder → status "failed"
```

Read it top-to-bottom: three steps succeeded, the fourth failed, and each success got a matching undo in the opposite order. Because capture never completed, **no money moved**. The workflow explicitly voids the hold, so this is a *void* situation, not a refund.

### Retry and timeout policy

Four policies, not one. Which activity gets which is the difference between a saga that gives up safely and one that leaves money in limbo.

| Policy | Applies to | Settings | Why these numbers |
|--------|-----------|----------|-------------------|
| Forward | every pre-pivot step, the pivot, and the best-effort notification, receipt and cart steps | `StartToClose` 30s · 1s initial, ×2, max 30s · **5 attempts** | Business rejections come back as non-retryable application errors, so a declined card or a genuine shortage fails immediately rather than burning five attempts |
| Commit | `CommitInventory` only | `StartToClose` 30s · heartbeat 10s · **`ScheduleToClose` 30 min** · **unlimited attempts** · max interval 1 min | Past the pivot the reservation *must* converge, so attempts are unbounded. The **elapsed** bound is the load-bearing half: a panicking inventory handler surfaces as a retryable `Internal`, so without it a deterministic bug would retry forever, the workflow would park permanently, and the breach metric and log would never be reached |
| Compensation | `VoidPayment`, `RefundPayment`, `ReleaseInventory`, `CancelShipment`, `FailOrder`, `MarkManualReview`, plus `Complete` and every step of `CancellationWorkflow` | `StartToClose` 30s · max interval 1 min · **10 attempts** | A forward step that gives up merely fails the saga; a compensation that gives up leaves money held or stock reserved with nothing left to drive it |
| Projection | `RecordProcessingStage` | `StartToClose` **3s** · max interval 2s · **2 attempts** (~7s worst case) | The tightest budget in the saga, because it runs synchronously *ahead of* money-bearing compensations. A slow projection must never delay a refund |

Transport retries and Temporal activity retries do not replace idempotency. Every activity may have committed even when its response was lost.

The workflow's terminal writes map onto the order FSM ([order.md § Order status FSM](../services/api/order.md#order-status-fsm) owns the full seven-state diagram):

- Pre-pivot exhaustion with **all** compensations converged → `failed`.
- Any compensation exhaustion → `manual_review` (`COMPENSATION_INCOMPLETE`), the alert-backed parked state.
- A successful fulfillment tail records `confirmed → completed` best-effort.

If even the manual-review park cannot land, the workflow fails and the order stays `pending`, deliberately keeping the starts-without-outcomes alert firing.

### Payment state and idempotency

**Note:** Payment behaviour (the money FSM, the idempotency claim lifecycle, the provider contract and reconciliation) is owned by [payments.md](../services/api/payments.md). It is repeated here because the compensation logic above is unreadable without it. If the two ever disagree, payments.md wins.

**Payment state machine.** This is why "undo" means different things at different points. The stored payment status decides whether a compensation is a void or a refund:

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> authorized: Authorize (hold)
    pending --> failed: declined
    authorized --> captured: Capture
    authorized --> voided: Void (pre-capture undo)
    captured --> refunded: Refund (post-capture undo)
    voided --> [*]
    refunded --> [*]
    captured --> [*]
    failed --> [*]
```

The diagram leaves out two states that matter less here. `processing` means the provider never answered, so the outcome is unknown. `expired` means an authorization hold lapsed. The full machine is in [payments.md](../services/api/payments.md).

Undoing an `authorized` payment = **void** (release the hold). Undoing a `captured` payment = **refund** (money already left the account, issue it back). The intent is the same ("undo the payment"), but the operations are different. That's what "compensation is a *semantic* undo, not a rollback" means in practice.

**Idempotency as a contract.** Every `payment.v1` RPC is idempotent by the **natural business key** `order_id` (`refund:order:<order_id>:<refund_request_id>` for refunds, where the caller names the request). The saga doesn't invent a client key. A retry of the same order returns the same result instead of charging twice. Under the hood, `pkg/idempotency` ([ADR-010](../decisions/adr/ADR-010-shared-idempotency-library/)) implements a Claim → Checkpoint → Finish state machine with a 90-second **stale-lock takeover**, so a crashed attempt can be safely re-driven against the same subject rather than duplicated.

The idempotency claim lifecycle (`pkg/idempotency`) shows how a retry is caught:

```mermaid
stateDiagram-v2
    [*] --> Claim: request arrives (userID + key)
    Claim --> InFlight: NEW → do the work
    Claim --> Replay: FINISHED → return cached response
    Claim --> Reject: LOCKED (fresh) → 409 in-flight
    Claim --> Takeover: LOCKED but stale >90s → re-drive same subject
    InFlight --> Checkpoint: record subject_id (the row we created)
    Checkpoint --> Finish: store response
    Takeover --> Checkpoint
    Finish --> [*]
    Replay --> [*]
```

Walkthrough:

- The **first** call claims `(userID, key)` as NEW and does the work.
- A **duplicate while it's running** hits LOCKED → 409 (don't run twice).
- A **duplicate after it finished** replays the cached response (no re-charge).
- If the first worker **crashed** mid-flight, after 90s the lock is stale, so a retry *takes over* and re-drives against the same `subject_id` (the payment row already created) instead of making a second one.

**Contract shape** (the `payment.v1` proto): `Authorize`, `Capture`, `Void`, `Refund`, `GetPayment`, all keyed by `order_id`, money in `amount_minor` (int64 cents). A provider **decline is a normal response** (`status="failed"` + `decline_code`), *not* a gRPC error. The saga distinguishes a business rejection (don't retry) from an infra error (retry). On the HTTP surface the money errors map to stable codes: `PAYMENT_DECLINED` (422), `PAYMENT_EXISTS` (409), `INVALID_TRANSITION` (409), `REFUND_EXCEEDS_CAPTURE` (409), `IDEMPOTENCY_CONFLICT` (409). Durability of "exactly-once effect" also leans on the transactional **outbox** + append-only **double-entry ledger** (see [RFC-0010](../decisions/rfc/RFC-0010/)).

### The deployed payment system

Putting the pieces together, this is what runs (order namespace ↔ payment namespace, fenced by NetworkPolicy):

```mermaid
flowchart TB
    subgraph order_ns["order namespace"]
        OW["order-worker<br/>Temporal saga"]
    end
    subgraph payment_ns["payment namespace"]
        PGRPC["payment :9090 gRPC<br/>Authorize · Capture · Void · Refund · GetPayment"]
        PHTTP["payment :8080 HTTP<br/>webhook receiver · internal recon API"]
        PLOGIC["logic/v1<br/>state machine · idempotency · ledger posting"]
        PDB[("payment DB<br/>payments · refunds<br/>ledger (double-entry)<br/>outbox · webhook_events<br/>reconciliation_runs/discrepancies")]
        MP["mockpay<br/>(provider, subcommand)"]
        RELAY["outbox relay<br/>(writes events to the log)"]
        RECON["reconciliation<br/>ticker 5 min"]
        PGRPC --> PLOGIC
        PHTTP --> PLOGIC
        PLOGIC --> PDB
        PLOGIC -->|"POST /charges · capture · void · refunds"| MP
        MP -->|"signed webhook (HMAC-SHA256)"| PHTTP
        RELAY --> PDB
        RECON -->|"GET /transactions"| MP
        RECON --> PDB
    end
    OW -->|"gRPC :9090 (saga money ops)"| PGRPC
    EDGE["Envoy Gateway<br/>edge"] -->|"/payment/v1/public/payments/webhooks/mockpay"| PHTTP

    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    class EDGE edge;
    class PGRPC,PHTTP,PLOGIC service;
    class OW,RELAY,RECON worker;
    class PDB data;
    class MP external;
```

How to read it against the theory above:

1. **The saga talks gRPC**, not HTTP. `order-worker` calls `payment:9090` Authorize/Capture/Void/Refund. This is the east-west transport. Only the order namespace is allowed onto `:9090` (NetworkPolicy, see [payments.md](../services/api/payments.md)).
2. **HTTP + gRPC share one logic layer.** The state machine, idempotency, and ledger posting live in `logic/v1`, so both transports enforce the same money invariants (they can't drift).
3. **The provider answers twice.** `payment` calls `mockpay` and gets the result in the response. `mockpay` also sends a signed (HMAC) **webhook** to the public receiver, which verifies it, drops duplicates and records it. A webhook does not change a payment's state. The saga authorizes and captures separately for another reason: to fail a declined card early and take money late (ADR-009).
4. **Two safety nets for eventual consistency.** The **outbox relay** delivers domain events at least once. Its only sink today is the service log. The **reconciliation** ticker compares the ledger against the provider's `GET /transactions` every 5 minutes to *detect* drift the happy path missed. The cluster also sets `RECON_HEAL_ENABLED`, so the pass repairs one class of drift: a payment still `authorized` here that the provider already captured ([payments.md](../services/api/payments.md)). These are how a saga stays trustworthy without a coordinator guaranteeing atomicity.

## CancellationWorkflow

**What it is for.** An order that already took money, stock and a shipment is being cancelled. This workflow gives each of those back. When it cannot, it says so loudly instead of marking the order cancelled anyway.

**What starts it.** An accepted cancel request. The API flips the order to `cancelling` under a compare-and-swap and writes a row to the cancellation outbox in the same transaction. A dispatcher starts one workflow run per episode.

**What it guarantees.** The run *completes* even when a step fails: the order's state carries the outcome, not the workflow's. The one exception is a run that cannot write `manual_review` either. That run fails, and the order stays `cancelling`. Money is returned according to what the payment service actually says it did, never according to what this workflow assumed. Stock is released only when a reservation is genuinely still held. Anything that does not converge parks the order in `manual_review` with a reason code chosen to answer the operator's first question, and nothing is ever settled silently.

It is a separate workflow type rather than a signal into the fulfilment saga because by the time a shopper may cancel, that saga is long finished.

```mermaid
sequenceDiagram
    autonumber
    participant W as CancellationWorkflow
    participant S as shipping
    participant P as payment
    participant I as inventory
    participant O as order DB
    W->>W: CheckCancellationPolicy
    Note over W: if the shipment already left:<br/>park SHIPMENT_DISPATCHED and stop
    W->>S: CancelShipment
    W->>P: GetPaymentState
    alt authorized
        W->>P: VoidPayment
    else captured
        W->>P: RefundPayment(remaining)
    else processing
        Note over W: park PAYMENT_OUTCOME_UNKNOWN<br/>never guess an outcome
    end
    W->>I: GetReservationState
    alt still reserved
        W->>I: ReleaseInventory(ORDER_CANCELLED)
    else already committed
        Note over W: RESTOCK_SKIPPED — inventory.v1 has no Return RPC
    end
    W->>O: CompleteCancellation(epoch)
```

Every step reads the true state before acting, which is why the sequence reads the shipment, the payment and the reservation. The workflow never trusts the amount it was started with, and it never releases stock it cannot prove is held.

Customer cancellation is a **separate workflow type** on the same task queue (`CancellationWorkflow`, id `order-cancellation-<orderID>-v<epoch>`, `REJECT_DUPLICATE`, Pinned per ADR-030), not a signal into the fulfillment saga. A completed saga cannot be signalled, and the accepted `completed → cancelling` edge means cancellation must outlive fulfillment history anyway ([ADR-033](../decisions/adr/ADR-033-order-status-cancellation/)).

The cancel API CASes the order to `cancelling` **and** arms a `cancellation_requests` outbox row in one transaction, then tries an inline start. That row is the lean sibling of the ADR-031 outbox: no payment token, no row-age money hazard. The worker-side dispatcher sweeps whatever the inline path missed. The epoch is the `orders.version` observed at request time. It namespaces both the workflow id and the episode's command ids, so a legally repeated episode (`manual_review → confirmed → cancel again`) re-arms the same row.

Every step reads **current server-side state** rather than trusting inputs:

| Step | Reads | Action |
|------|-------|--------|
| `CheckCancellationPolicy` | shipment | Pass when the shipment is pending, cancelled, or absent; a dispatched shipment parks the episode |
| `CancelShipment` | None | Reused saga compensation (idempotent) |
| Payment unwind | current payment state | Void an authorization; refund the **remainder** (`amount − refunded`) of a capture, then send a best-effort refund notification |
| Inventory disposition | current reservation | `RESERVED` → `Release(ORDER_CANCELLED)`; `COMMITTED` → `RESTOCK_SKIPPED` (accepted shrinkage: inventory.v1 has no Return RPC); race → re-read |
| `CompleteCancellation` | None | CAS `cancelling → cancelled` |

Any step that exhausts its compensation-grade retry budget parks the order in `manual_review` instead of failing the workflow. Only a park that cannot land fails it. Backstops: `OrderStuckCancelling` (critical) and `OrderCancellationOutboxStalled` ([runbooks](../runbooks/services/OrderStuckCancelling.md)).

## AbandonedCheckoutWorkflow

**What it is for.** A checkout session is a thirty-minute quote. This workflow is the thing that notices when a shopper walked away and marks the session expired, so an abandoned basket does not sit forever holding a price snapshot.

**What starts it.** Every successful session mutation, through **Signal-With-Start**: one call that signals the workflow if it is running and starts it if it is not. There is no separate "start the timer" step to forget, and no reuse policy is needed, because the workflow ID is the session ID.

**What it guarantees.** The database is the only clock. The workflow's timer is a wake-up call, never a verdict. When it fires, an activity re-reads `checkout_sessions.expires_at` and expires the row *only* if the deadline has genuinely passed and the session is still in a state that can expire. Losing a signal can therefore **delay** an expiry, never cause a wrong one. If Temporal is unreachable entirely, session mutations still succeed: the signal is logged and dropped, and correctness falls back to the lazy check every read and write already performs.

That last property is why this workflow could run unversioned until ADR-064 pinned it. It holds no money and no stock, its single write is conditional and idempotent, and its authority lives in a database column rather than in workflow history.

```mermaid
flowchart TD
    Start(["Signal-With-Start<br/>on session create"]) --> Arm["arm timer<br/>TTL = 30 min"]
    Arm --> Sel{"select<br/>signals registered<br/>before the timer"}
    Sel -->|"signal: activity"| Reset{"resets ≥ 500?"}
    Reset -->|"no · re-arm to TTL"| Arm
    Reset -->|"yes"| CAN["drain, then<br/>Continue-As-New"]
    CAN --> Arm
    Sel -->|"timer fired"| Act["ExpireIfDue<br/>re-reads checkout_sessions"]
    Act -->|"not_due"| ReArm["re-arm to the row's<br/>remaining time"]
    ReArm --> Sel
    Sel -->|"signal: finalize"| Done(["drain and return<br/>session confirmed or cancelled"])
    Act -->|"expired · gone"| Done

    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    class Arm,Sel,Reset,CAN,ReArm worker;
    class Act data;
```

Three details in that loop are load-bearing:

- **The signals are registered on the selector before the timer.** After a worker outage there can be buffered signals *and* an already-elapsed timer. Adding the signals first means user activity wins the tie, so a session someone is still editing is not expired by a timer that fired while nobody was listening.
- **Signals are drained on every return path**, and the drain result is checked *before* Continue-As-New. A buffered `finalize` arriving as the run rolls over must not be dropped, or the workflow would keep watching a session that is already finished.
- **The TTL is fixed for the life of a run**, for determinism. Changing the configured session lifetime does not reach sessions already being watched. Those follow the deadline stored on their row, which is the only clock anyway.

The activity's retry policy has **no attempt limit**. A database outage should delay an expiry, not abandon the watch. That is safe precisely because the lazy check is doing the real work meanwhile.

```mermaid
stateDiagram-v2
    [*] --> Watching: session created
    Watching --> Watching: activity
    Watching --> Checking: timer fires
    Watching --> Finalized: finalize
    Checking --> Watching: not_due
    Checking --> Expired: expired
    Checking --> Gone: gone
    Expired --> [*]
    Gone --> [*]
    Finalized --> [*]
```

`gone` is the interesting outcome: the session is out of this workflow's jurisdiction. It is already terminal, or parked mid-confirm where an idempotency claim owns it. The watch ends. If such a session later returns to an expirable state, the next mutation's Signal-With-Start begins watching it again.

The full session contract (the funnel states, the routes, and what expiry means to a caller) is owned by [checkout.md](../services/api/checkout.md).

## Shared mechanics

The two order workflows share a worker, a task queue, and the machinery below.

### How the saga gets started

Temporal cannot join the PostgreSQL transaction, so committing the order and starting its workflow can never be atomic with each other. Until RFC-0021 P3 the order committed first and the start followed. Anything interrupting that gap (a pod restart, a Temporal outage, an OOM kill) left an order `pending` forever with nothing that remembered to start it.

A **transactional outbox** closes it. The order row and a row saying *this order needs a saga* commit together, which turns "two systems must commit together" into "one database must commit two rows", something it already guarantees.

```mermaid
flowchart TD
    subgraph tx["order-service · ONE database transaction"]
        O["INSERT orders<br/>(status pending)"]
        R["INSERT fulfillment_start_requests<br/>(PENDING + payment token)"]
    end
    tx --> C{"COMMIT"}
    C -->|"inline start (fast path)"| T["Temporal<br/>ExecuteWorkflow"]
    T -->|"accepted"| D["mark DISPATCHED<br/>clear the token"]
    T -->|"failed / unreachable"| P["row stays PENDING"]
    P --> W["order-worker · dispatcher<br/>claims with a lease, retries"]
    W -->|"started, or an existing run is live"| D
    W -->|"attempt cap, cleared token,<br/>or past the dedup window"| F["FAILED<br/>needs a human"]

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    class O,R data
    class T platform
    class W worker
    class D,P,F service
```

The common path never touches the dispatcher: the inline start keeps the latency and closes the row, so `PENDING` rows are normally absent rather than transient.

**Exactly once, not at least once.** The saga authorizes and captures money, so a duplicate start is a duplicate charge. Three layers enforce it, and no single one is sufficient:

| Layer | What it stops |
|---|---|
| `REJECT_DUPLICATE` is the **default** in the start seam | Two starters for one workflow id; omission has to be the safe choice |
| `WorkflowExecutionErrorWhenAlreadyStarted: true` | The SDK otherwise **swallows** the rejection and returns a nil error, so a refused start looks like a successful one |
| The dispatcher **describes** the existing run | A collision says a run exists, not that it did its job; a terminated or timed-out run leaves nothing driving the order |

**What the dispatcher refuses rather than retries:** a row whose payment token was cleared (starting it would charge the demo token), and a row older than the workflow-id dedup window (past namespace retention there is nothing left to reject, so it could duplicate a saga that already ran).

| Signal | Answers |
|---|---|
| `order_fulfillment_start_outbox_pending` | Is any committed order missing its saga? |
| `order_fulfillment_start_outbox_oldest_age_seconds` | How long has the oldest one waited? **This is the alert-worthy one**: one order pending for twenty minutes is an incident, twenty pending for two seconds during a Temporal restart is the system working |
| `order_fulfillment_start_outbox_failed` | Is anything stuck needing a human? |
| `order_fulfillment_start_dispatch_total{result}` | What is the dispatcher doing: `dispatched` / `already_started` / `retry` / `failed` / `skipped` |

The three gauges read the table on every collection cycle rather than being incremented, so they cannot drift across restarts. They are registered in the API **and** the worker, because the worker exits when Temporal is unreachable, which is exactly when a backlog builds. `FulfillmentStartOutboxStalled` and `FulfillmentStartOutboxFailed` alert on the age and failed gauges. Neither has `absent()` handling: a database failure blanks all three gauges together, so both alerts would *resolve* during that incident. Full rationale and the accepted trade-offs are in [ADR-031](../decisions/adr/ADR-031-fulfillment-start-outbox/).

### The stock participant

This mechanism came with RFC-0021 P3 and was narrowed by P4. Stock lives at inventory-service, and only there. P3 routed the stock steps through a per-workflow participant so the write could move without a flag day. **P4 (order 1.13.0) removed the product-service branch it moved away from**:

| Participant | Forward | Compensation | Post-pivot |
|---|---|---|---|
| `inventory` | `ReserveInventory` | `ReleaseInventory` | `CommitInventory`, **mandatory forward**: a confirmed order retries it to completion |
| `product`, or absent (every order created before P3) | None | None | **REFUSED.** Not re-routed |

The refusal is the load-bearing part. Re-routing a product order to inventory would release stock inventory never reserved and orphan the real hold at product-service. That is the invisible-hold split the pinning exists to prevent. So the token keeps its historical meaning and cannot be served: no saga is created, and the order's outbox row goes terminal with `PARTICIPANT_UNSERVABLE` (runbook `FulfillmentStartOutboxFailed`).

Where that refusal lives matters, and a workflow panic alone is **not** enough. A panic fails the workflow TASK, so the gRPC call still answers success, the dispatcher sees a RUNNING execution and closes its outbox row, and the reconciler only scans terminal orders. The refusal therefore lives in three places:

- `fulfillment.Start` refuses. It is the one place a saga is created.
- The gRPC replay answers the existing order without a kickoff.
- The dispatcher asks Temporal before condemning a row: a live saga is honoured, a confirmed absence goes terminal.

The workflow guard is the last backstop, for a history force-migrated by hand.

Which value gets stamped is resolved from the **order's own record**, never from the process answering. `CreateOrder` writes the participant into the order's outbox row in the same transaction, and every start path resolves through one shared `fulfillment.ParticipantFor`. The column is CHECK-constrained (migration `000010`). Every resolution is counted in `order_fulfillment_start_participant_total{participant, source, result}`:

- `source` distinguishes `recorded` / `absent` / `unrecognised`.
- `result` distinguishes `started` / `refused`.
- `unrecognised` is alerted on (`OrderStartParticipantUnrecognised`).

**Rollout requirement, not a property of the code:** the removal ships as a new Worker Deployment Version, so pinned versioning must be ON and the previous build must keep polling until pre-P4 sagas drain. Since ADR-054 that waiting is `sunset`'s job, keyed off `status.deprecatedVersions[].drainedSince`, not an operator's. A pinned saga left with no poller stalls with its stock held and its payment authorized.

### The inventory reconciler

The outbox above covers a saga that never **started**. The reconciler covers a saga that started and left its **stock** disagreeing with its outcome:

- a confirmed order whose `CommitInventory` gave up,
- a run terminated between the pivot and the commit,
- a compensation that exhausted its retries,
- the orphaned-hold seam inventory-service delegates here.

A ticker in the worker scans unsettled terminal orders (5-minute settle delay, 24 h window), asks Temporal whether anyone still owns the workflow, probes `inventory.GetReservation`, and repairs: **commit** a `RESERVED` hold for a confirmed order, **release** it for a failed one. Unrepairable disagreements persist a bounded `reconcile_breach_code` on the row and stay in the backlog.

Two properties are load-bearing:

- **Once per order, not once per pass.** A permanently stuck order must not be indistinguishable from a stream of fresh failures (1,440 increments/day otherwise).
- **A reservation the row does not account for is repaired but never silently** (`order_reconciler_participant_disagreements_total{row_participant}` + one error line). It is the fingerprint of a saga start that chose its branch from a flag, and this loop is the only thing left that sees the evidence.

The judge runs in **every** `order-worker` process, and its scan has no `SKIP LOCKED` claim. Several replicas or live versions therefore judge the same orders. The repairs are idempotent, so this is safe, but `order_reconciler_repairs_total` can count one repair more than once. The kill switch is `ORDER_RECONCILER_ENABLED=false`, for when its judgement is suspect. It is not for dependency outages, which the reconciler defers on by itself.

| Signal | Answers |
|---|---|
| `order_reconciler_backlog` | Terminal orders whose stock is not yet proven consistent. Publishes **nothing** on a failed read (never a false 0), so `absent()` is alerted on |
| `order_reconciler_repairs_total{action}` | `committed` / `released` / `breach` / `failed` / `deferred` / `unreadable` |
| `order_reconciler_participant_disagreements_total{row_participant}` | Should read flat zero; any increase is a distinct order |
| `order_reconciler_passes_truncated_total` | The 200-row batch cap was hit; the backlog is a floor, not a count |

### Contracts and the checkout flow

The east-west contracts live in the `duynhlab/pkg` repository (`pkg/proto`, `buf`; introduced in `v0.7.0`). All are **idempotent**, so activity retries are safe:

- **inventory**: `Reserve(reservation_id, lines)` · `Release(reservation_id)` · `Commit(reservation_id)`, plus `GetReservation` for the cancellation disposition. It is the saga's only stock authority since RFC-0021 P4. Product's `ReserveStock`/`ReleaseStock` are no longer called by anything.
- **shipping**: `CreateShipment(order_id, address)` · `CancelShipment(order_id)`.
- **`pkg/temporalx`**: the shared Temporal client + worker bootstrap (mirrors `grpcx`/`obsx`). Its telemetry and logging are described below.

**Telemetry in `pkg/temporalx`.** Since v0.38.0 (ADR-063) telemetry rides the SDK's **OpenTelemetry v2 plugin**. Workflow/activity spans join the originating request's trace with corrected parenting, SDK counters export as monotonic sums (`_total` names), and workflow code may create replay-safe spans via `temporalx.Tracer`. A precondition is wired in each service main: the global tracer provider is `temporalx.NewReplaySafeTracerProvider`, installed through `obsx.WithTracerProviderFactory`.

**Logs in `pkg/temporalx`** (`temporalx` v0.46.0, pinned by order and checkout). Every `temporalx.Dial` passes `temporalx.WithLogger(logger.Slog())`, so the SDK's own lines and everything `workflow.GetLogger` / `activity.GetLogger` write flow through the service's `slog` logger: redacted, to stdout and OTLP like any other record. The wrapper does three more things:

- It lifts the SDK tracing interceptor's `TraceID`/`SpanID` attributes into the record's span context, so the record carries the platform `trace_id`/`span_id`, not a second pair of fields.
- It reshapes the SDK's raw `Error` attribute into `error.type` + `exception.message`.
- It installs a client interceptor that writes `temporal.workflow.started` for every unambiguous start.

Events decided in workflow code go through `temporalx.WorkflowEvent`, the SDK's replay-aware logger, so a replayed history writes nothing twice (order's saga: `order.compensation.completed`, `order.failed`, `order.retry.exhausted`). `temporalx.WorkflowFailed` writes `temporal.workflow.failed` from a caller that observed the run end (order's reconciler), never from workflow code. Catalog and field rules: [logs.md § Event catalog](../observability/instrumentation/logs.md#event-catalog).

**Checkout is async.** After [checkout confirm](../services/api/checkout.md), checkout calls `order.v1/CreateOrder` over gRPC. order-service commits the **`pending`** order and its outbox row, then starts the workflow inline on a detached context with a 5-second limit. If that start fails, the RPC answers `Unavailable`, the caller can retry with the same key, and the dispatcher starts the saga anyway. On success, checkout confirm returns **201** with `order_id`. The SPA shows "Processing…" and polls `GET /order/v1/private/orders/:id` for `confirmed`/`failed`.

The HTTP request does **not** block on the saga. Activity retries can take seconds to minutes, blocking would couple user latency to downstream health, and an API-pod restart would lose the response while the durable workflow keeps running.

The gRPC `CreateOrder` is the only way to create an order. The start itself comes from that handler or from the outbox dispatcher. The legacy `POST /order/v1/private/orders` create was removed in RFC-0021 P5, and the private HTTP group of `order-service` now holds only read and cancel routes ([order.md](../services/api/order.md)). A future nicety: Temporal **Update-With-Start** could return an early "stock reserved" ack in the initial call.

## Worker deployment versioning (as-built)

ADR-030's second half has been **live since 2026-07-30**: the saga is versioned with Worker Deployment Versions. Since **RFC-0026 / ADR-054** the *mechanism* is a Kubernetes controller rather than a manifest per build. The routing model below is unchanged: the server still stamps an execution and offers its tasks only to a matching build. Every step that used to be a human is now the controller's.

The build id is not a label for humans. It is the address the server routes on. It gets stamped into an execution's history when the workflow starts, and from then on that execution's tasks are only ever offered to a worker declaring the same build. Under the controller the build id is **derived** from the pod template and written down nowhere in git, so the diagram names the two participants by role rather than by number. Read the live values from `kubectl -n order get wd order-fulfillment`.

```mermaid
sequenceDiagram
    autonumber
    participant API as order-service<br/>(starter)
    participant TS as Temporal server<br/>frontend + matching
    participant H as execution history<br/>(platform-db)
    participant WOld as worker pod<br/>outgoing build
    participant WNew as worker pod<br/>incoming build

    Note over TS: Current = order/order-fulfillment / build A
    API->>TS: StartWorkflow OrderFulfillmentWorkflow
    TS->>H: stamp order/order-fulfillment / build A<br/>on THIS execution
    WOld->>TS: poll "I am order/order-fulfillment / build A"
    TS-->>WOld: workflow task (stamp matches)

    Note over WNew: image tag edited -> controller mints<br/>build B and creates its Deployment
    WNew->>TS: poll "I am order/order-fulfillment / build B"
    TS--xWNew: zero tasks — Current is still build A

    Note over TS: controller walks rollout.steps,<br/>then promotes build B to Current
    API->>TS: StartWorkflow (a NEW order)
    TS->>H: stamp build B on the new execution only
    TS-->>WNew: tasks for the new order
    TS-->>WOld: tasks for the OLD order<br/>its stamp still says build A

    Note over WOld: IF its pods go before its orders finish<br/>(forced delete — sunset prevents this)
    TS--xWOld: task has nowhere to go
    Note over TS,H: no error, no failed activity —<br/>the order simply stops moving
```

Read the last three lines as the failure mode the design exists to make unreachable, not as something that happens. A stamped execution whose build has no poller does not fail. It goes quiet, which is why `OrderSagaNotCompleting` is the backstop. Under ADR-030 a human kept that from happening by reading `describe-version` before deleting a file. Under ADR-054 `sunset` keeps it from happening on its own: a version is scaled to zero only an hour after the server reports it `drained`, and deleted on the next reconcile after that (`deleteDelay: 0s`, ADR-055). It is still reachable by force, by deleting the `WorkerDeployment` or a versioned Deployment. That is why the shape is worth knowing rather than forgetting.

**Identity.** The worker registers as deployment **`order/order-fulfillment`**. The controller composes the server-side name as `<k8s-namespace>/<resource-name>`, so it is no longer the bare `order-fulfillment` ADR-030 used. The **build id is derived** by the controller from the image reference plus a hash of the pod template, so it is not written down anywhere in git. Read the live value from `kubectl -n order get wd order-fulfillment`, whose printer columns are Current, Target and Ramp %. The identity reaches the pod as `TEMPORAL_DEPLOYMENT_NAME` + `TEMPORAL_WORKER_BUILD_ID`, **injected by the controller** and read by `pkg/temporalx` (both-or-neither; half-set refuses to start). The workflow registers **`VersioningBehaviorPinned`** in order-service: a saga holding money and stock is never moved onto a new build mid-flight.

**A new build is one line.** That line is the image tag in the order worker manifest, a single `WorkerDeployment` that is never copied. The controller creates the new versioned Deployment, registers the version, ramps `10% → 50%` with 30-second pauses, and promotes it to Current. There is no CronJob, no `kubectl create job`, and nothing to run on a freshly built cluster. `make validate` checks what is still checkable: one `WorkerDeployment` whose `connectionRef.objectRef` names the cluster-wide `ClusterConnection` `temporal-mop`, no namespaced `Connection` beside it, no leftover per-build manifests, and no hand-set version identity.

**Retirement is declarative.** `sunset.scaledownDelay 1h` then `deleteDelay 0s` (24h until ADR-055). The controller removes the KEDA `ScaledObject` of a drained version when it starts to hold it at zero, and deletes the Deployment once no pod is active. Both delays are keyed off the server's own `status.deprecatedVersions[].drainedSince`, the machine-checkable gate ADR-030 recorded as follow-up 2 and nothing checked.

**How to release a new build.** It is one line, and the procedure is [Roll out a service image § Release the order worker](../platform/roll-out-a-service-image.md#release-the-order-worker). Read that rather than this section if the task is "a new tag exists, now what".

**Design record.** [RFC-0026](../decisions/rfc/RFC-0026/) · [ADR-054](../decisions/adr/ADR-054-temporal-worker-controller/). The pre-ADR-054 hand-run procedure survives as **history only**. [cutover-rollback.md § Worker version activation](../decisions/rfc/RFC-0021/cutover-rollback.md#worker-version-activation-phase-3-before-the-write-cutover) describes a per-build manifest and an activation Job that no longer exist. Do not follow it.

The sequence above answers *how a task finds its build*. The next one answers *who moves a version through its life*. These are the same mechanics [RFC-0026's research](../decisions/rfc/RFC-0026/research.md#core-mechanism) walks through, kept here because the as-built contract is where an on-call reader looks first. Colours are the house palette: purple is what GitOps and the controller compute, orange is the version's own state, green is a fact or a timer the Temporal server owns.

```mermaid
flowchart TD
  tag["Image tag edited in<br/>order-worker.yaml<br/>(the only routine edit)"] --> bid["Build id derived<br/>image ref + pod-template hash"]
  bid --> dep["Versioned Deployment created<br/>one per build id"]
  dep --> so["ScaledObject rendered for this build id<br/>from the WorkerResourceTemplate (ADR-055)"]
  so --> reg["Version registered<br/>with the Temporal server"]
  reg --> ramp["Ramping version<br/>rollout.steps, pause >= 30s"]
  ramp --> cur["Promoted to Current<br/>new workflows stamp here"]
  cur --> dpr["Previous version deprecated<br/>keeps serving its pinned work"]
  dpr --> drn["Server reports drained<br/>status.deprecatedVersions[].drainedSince"]
  drn --> sd["scaledownDelay 1h<br/>controller writes replicas -> 0<br/>and deletes the ScaledObject"]
  sd --> del["deleteDelay 0s (ADR-055)<br/>next reconcile deletes the Deployment"]

  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  class tag,bid,dep,so platform
  class ramp,cur,dpr worker
  class reg,drn,sd,del data
```

In plain terms: exactly three of these boxes used to be a person, and they are not the ones a colour picks out.

- **Promoted to Current** was `kubectl create job --from=cronjob/…`, run on every release *and* every fresh cluster. It is now a policy in the manifest.
- **Server reports drained** was a human reading `describe-version` and judging it. It is now a field.
- **Resources removed** was that same human deleting a file. It is now a timer.

The margin for the second answer being wrong is the hour between `drained` and zero. The pods keep polling through it, so a version called drained too early still serves what it holds. After that nothing waits: `deleteDelay: 0s` (ADR-055) removes the Deployment on the next reconcile. The reason for the zero is in [Worker autoscaling](worker-autoscaling.md#retirement-delays-and-the-replica-floor).

## As-built notes and roadmap

Deliberate deviations from the original design:

- **Pivot = ConfirmOrder** (step 4 in [Steps and compensation](#steps-and-compensation)). Post-pivot steps are best-effort.
- **Workflow start is centralized in `internal/fulfillment`** (RFC-0015 P2, ADR-018). The gRPC `CreateOrder` server and the outbox dispatcher delegate to the same starter, so the logic layer stays Temporal-free. If Temporal is unavailable the order is still committed (`pending`) and the dispatcher starts it later, although the RPC itself answers `Unavailable`.
- **`ClearCart` uses cart's tokenless internal route** (`DELETE /cart/v1/internal/cart/:userId`, NetworkPolicy-fenced). The workflow input carries no bearer token, so a saga that outlives the user's access token still clears the cart.
- **Idempotency is DB-enforced.** Inventory's reservation model (one reservation per saga id, movements append-only so a retried activity cannot double-apply) and shipping `UNIQUE(order_id)` enforce it. It used to be product's `stock_reservations` ledger (PK `reservation_id,product_id`). That table was dropped in RFC-0021 phase 4 (product migration `000006`) with the RPCs that wrote it.

**Roadmap.** It is tracked as **Future work in [RFC-0001](../decisions/rfc/RFC-0001/)**:

- The platform-db DR replica cluster (**Planned**) remains.
- The Grafana dashboard shipped. It is now `temporal-worker`, in the `duynhlab/grafana-dashboards` repository.
- The server bump shipped past the 1.27.x target (1.31.2 at the ADR-030 re-platform; the current pin is in [Temporal infrastructure](#temporal-infrastructure)).
- The first GameDay drill ran 2026-08-06 ([RFC-0021 gameday](../decisions/rfc/RFC-0021/gameday.md), G2).

Already shipped from that list:

- Cache-bust on reserve. Product's `ReserveStock`/`ReleaseStock` invalidated `product:{id}`. This is historical: the saga no longer calls them since RFC-0021 P4.
- Workflow/activity RED metrics (`pkg/temporalx` MetricsHandler).
- The internal cart-clear (as-built notes above).

## Temporal operations

How the worker is deployed, how the saga runs locally, and how to watch it in production.

### Deploy and run it

**Worker mode.** Each owning service ships a **`worker` subcommand** (mirrors `migrate`). It dials Temporal + the downstreams, registers the workflow/activities, and polls the task queue. It also serves `/health` and `/ready`: the process has no application HTTP API, but still needs liveness and readiness probes. Worker metrics export over OTLP.

**In-cluster.** Neither worker is **chart-rendered**: the order worker since [ADR-054](../decisions/adr/ADR-054-temporal-worker-controller/), the checkout worker since [ADR-064](../decisions/adr/ADR-064-all-workers-under-controller/). Each is a `WorkerDeployment` in the namespace of its service. Both are wired to the cluster-wide `ClusterConnection` `temporal-mop`, a kind that needs Worker Controller 1.10 or later, and each `spec.template` is a raw pod spec. The service chart is deliberately out of the path. The accepted cost is that nothing keeps that template in step with the chart's future defaults.

The Temporal Worker Controller creates one Deployment per version and deletes a drained one on `sunset` timers, so there is no per-version file and no human deletion step (see [Worker deployment versioning](#worker-deployment-versioning-as-built)).

The order worker's template carries the order DB address, `TEMPORAL_HOSTPORT` / `TEMPORAL_NAMESPACE` / `TASK_QUEUE`, and the downstream `*_GRPC_ADDR` targets (inventory, shipping, notification, payment; each `dns:///<service>.<ns>.svc.cluster.local:9090`, the single multi-port Service). **There is no product target since 1.13.0**: the saga's product stock branch is gone, and product's NetworkPolicy no longer admits the order namespace on `:9090`.

`apps-local` `dependsOn` `temporal-config-local`, which `dependsOn` `temporal-local`, so the workers deploy after the server is Ready and the search attributes exist.

**Locally.** The local-stack Compose file runs `temporalio/server` **1.32.2**, the same server version the cluster chart deploys, with all four roles in one container. It is backed by the shared PostgreSQL through the `postgres12` plugin (databases `temporal` and `temporal_visibility`). A run-once `temporal-schema` container applies the schema, a run-once `temporal-bootstrap` registers `mop` with the cluster's `168h` retention, `temporal-admintools` is the CLI target, and `temporal-ui` serves `:8233`. `docker compose up -d --build` then a checkout exercises the live saga.

Because state lives in PostgreSQL, workflow history, timers, and Worker Deployment Versioning state survive `docker compose restart temporal`, so a drain rehearsal can span a restart locally. There are two deliberate divergences from the cluster. `numHistoryShards` is **4** against 512 (shard count partitions throughput, not behaviour). `docker compose down` still wipes everything, because the `postgres` service holds no data volume.

### Finding and reading executions

Three UI/CLI affordances help to find and read an execution (Phase-4 conformance wave of ADR-063/064). `CancellationWorkflow` sets no search attribute and no summary, so find it by its workflow ID.

**Custom Search Attributes.** Namespace `mop` registers two `Keyword` attributes, and services stamp them in `StartWorkflowOptions`. They are start options only, with no mid-workflow upsert, so recorded histories replay unchanged.

| Attribute | Stamped by | On | List filter |
|---|---|---|---|
| `OrderId` | order-service | `OrderFulfillmentWorkflow` | `OrderId = '8'` |
| `SessionId` | checkout-service | `AbandonedCheckoutWorkflow` | `SessionId = '<uuid>'` |

Registration is part of the namespace contract: a start referencing an unregistered attribute is **rejected**. It is owned by `temporal-bootstrap` (local-stack) and the `temporal-search-attributes` Job in the Temporal config (cluster; `apps-local` dependsOn `temporal-config-local` so apps never race it).

**StaticSummary.** A fixed one-liner on the execution-list row: the saga shows order id, item count, total, and stock participant; the abandon watch shows session id and TTL.

**Current details.** The saga mirrors every `recordStage` boundary into `workflow.SetCurrentDetails` (stage, plus failure reason while compensating), so the UI answers "where is this saga?" without opening event history. It is served from the workflow-metadata query and is not a history event.

### Operations and observability

- **Temporal Web UI.** `temporal.duynh.me` (cluster) / `localhost:8233` (local-stack): every execution, its inputs, history, retries, and failures.
- **Metrics.** VMAgent scrapes the Temporal **server** through the ServiceMonitors that the Temporal chart renders, one per server role. Alerts: `TemporalServerDown`, `TemporalServiceErrorRateHigh`, `TemporalPersistenceErrorRateHigh`. The worker pushes activity, gRPC RED, and Go-runtime metrics over OTLP. It has no application `/metrics` scrape endpoint.
- **Write-migration alerts.** The RFC-0021 alerts, in one rule file with a runbook each, cover what RED cannot see: saga liveness (`OrderSagaNotCompleting`), the reconciler family (backlog not draining / unreadable / breach / truncated), participant skew (`OrderParticipantDisagreement`, `OrderStartParticipantUnrecognised`), outbox age and terminal rows, commit lag, and compensation failures.
- **Logs.** SDK, workflow and activity records go through the service's `slog` logger via `temporalx.WithLogger`. Workflow-decided events are replay-safe (see the `pkg/temporalx` paragraphs in [Contracts and the checkout flow](#contracts-and-the-checkout-flow)).
- **Profiles.** All four Temporal identities (`order`, `order-worker`, `checkout`, `checkout-worker`) push profiles, but none has span-scoped CPU profiles: [profiling.md § Trace correlation (app side)](../observability/instrumentation/profiling.md#trace-correlation-app-side).
- **Failure handling.** Insufficient stock fails fast (non-retryable) and compensates. Transient downstream errors retry per policy. A stuck workflow is visible (and terminable) in the UI.

## On this platform

All three workflows are implemented. Temporal and both workers run in local-stack and are deployed in the cluster. All three run in the Temporal namespace `mop`, on the task queues `order-fulfillment` (both order workflows) and `checkout`. The server also has a `peerdb` namespace for PeerDB's own CDC workflows, which this page does not cover.

| Object | File |
|---|---|
| `HelmRelease temporal` | [`kubernetes/infra/controllers/temporal/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/temporal/helmrelease.yaml) |
| `HelmRelease temporal-worker-controller-crds` | [`kubernetes/infra/controllers/temporal/worker-controller-crds-helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/temporal/worker-controller-crds-helmrelease.yaml) |
| `HelmRelease temporal-worker-controller` | [`kubernetes/infra/controllers/temporal/worker-controller-helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/temporal/worker-controller-helmrelease.yaml) |
| OCIRepositories that pin the Worker Controller charts | [`kubernetes/clusters/local/sources/oci/`](repo:homelab/kubernetes/clusters/local/sources/oci/) |
| `HelmRelease keda` | [`kubernetes/infra/controllers/keda/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/keda/helmrelease.yaml) |
| `WorkerResourceTemplate order-fulfillment-scaler` | [`kubernetes/apps/order-fulfillment-scaler.yaml`](repo:homelab/kubernetes/apps/order-fulfillment-scaler.yaml) |
| `WorkerResourceTemplate checkout-abandon-scaler` | [`kubernetes/apps/checkout-abandon-scaler.yaml`](repo:homelab/kubernetes/apps/checkout-abandon-scaler.yaml) |
| `WorkerDeployment order-fulfillment` (namespace `order`) | [`kubernetes/apps/order-worker.yaml`](repo:homelab/kubernetes/apps/order-worker.yaml) |
| `WorkerDeployment checkout-abandon` (namespace `checkout`) | [`kubernetes/apps/checkout-worker.yaml`](repo:homelab/kubernetes/apps/checkout-worker.yaml) |
| `ClusterConnection temporal-mop` | [`kubernetes/infra/configs/temporal/clusterconnection.yaml`](repo:homelab/kubernetes/infra/configs/temporal/clusterconnection.yaml) |
| CloudNativePG cluster `platform-db` | [`kubernetes/infra/configs/databases/clusters/platform-db/`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/) |
| `HTTPRoute temporal-ui` | [`kubernetes/infra/configs/envoy-gateway/routes/temporal.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/temporal.yaml) |
| Temporal server alerts | [`kubernetes/infra/configs/temporal/prometheusrule.yaml`](repo:homelab/kubernetes/infra/configs/temporal/prometheusrule.yaml) |
| Temporal config applied by `temporal-config-local`, including the `temporal-search-attributes` Job | [`kubernetes/infra/configs/temporal/`](repo:homelab/kubernetes/infra/configs/temporal/) |
| RFC-0021 write-migration alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-write-migration.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-write-migration.yaml) |
| Local Temporal server, schema, bootstrap, admin tools and UI | [`local-stack/compose.yaml`](repo:homelab/local-stack/compose.yaml) |
| Order-fulfillment saga workflow code | `order-service/internal/saga/workflow.go` |
| `payment.v1` contract | `pkg/proto/payment/v1/payment.proto` |

### Temporal infrastructure

```mermaid
flowchart LR
    subgraph ns_temporal[ns temporal]
        HR[HelmRelease temporal<br/>official temporalio chart]
        TC[temporal-frontend/history<br/>matching/worker]
        UI[temporal-web UI]
        TDB[(CNPG platform-db<br/>temporal + temporal_visibility<br/>direct :5432)]
        WC[Worker Controller<br/>+ its CRDs chart]
        HR --> TC
        TC --> TDB
        TC --> UI
    end
    subgraph ns_order[ns order]
        WD[WorkerDeployment<br/>order-fulfillment]
        WRT[WorkerResourceTemplate<br/>order-fulfillment-scaler]
        SO[ScaledObject per version<br/>min 1 · max 3 · target 5]
        OW[order worker pods<br/>one Deployment per version<br/>task queue: order-fulfillment]
    end
    subgraph ns_checkout[ns checkout]
        WDC[WorkerDeployment<br/>checkout-abandon]
        SOC[ScaledObject per version<br/>from checkout-abandon-scaler]
        CW[checkout worker pods<br/>one Deployment per version<br/>task queue: checkout]
    end
    subgraph ns_keda[ns keda]
        KEDA[KEDA<br/>temporal scaler · ADR-055]
    end
    WC --> WD
    WD --> OW
    WC -- "renders per build id" --> SO
    WRT --> SO
    SO -- "replicas 1–3" --> OW
    WC --> WDC
    WDC --> CW
    WC --> SOC
    SOC -- "replicas 1–3" --> CW
    KEDA -- "DescribeWorkerDeploymentVersion :7233<br/>per build id" --> TC
    KEDA -- "backlog metric" --> SO
    KEDA -- "backlog metric" --> SOC
    WC -- "set Current / Ramping" --> TC
    OW -- gRPC :7233 --> TC
    CW -- gRPC :7233 --> TC
    Edge[Envoy Gateway] -- temporal.duynh.me --> UI
    TC -- /metrics --> VM[VictoriaMetrics]
    OW -- OTLP --> OTC[OTel Collector]

    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    class Edge edge;
    class OW worker;
    class HR,TC,UI,VM,OTC,WC,KEDA platform;
    class WD,WRT,SO,WDC,SOC,CW worker;
    class TDB data;
```

Temporal is deployed via the **official `temporalio/helm-charts`** release. **[ADR-030](../decisions/adr/ADR-030-temporal-workflow-versioning/)** records the re-platform and the Worker Versioning requirement that forced it. **[ADR-002](../decisions/adr/ADR-002-deploy-temporal-via-operator/)** records the retired operator choice it superseded. The files of every object below are in the table above.

**`HelmRelease temporal`.** Chart `1.8.0`, with the server and admin-tools pinned to **`1.32.2`**. Worker Versioning needs ≥ 1.29.1, which the retired operator could not run. The release sets:

- `numHistoryShards: 512`.
- Persistence → `platform-db-rw.platform:5432` (`temporal` + `temporal_visibility`, `createDatabase: false` because the role has no CREATEDB) via **`platform-db-temporal-secret`**.
- The `mop` and `peerdb` namespaces (retention 168h), created by the chart's namespace Job.
- `web.enabled`, `admintools.enabled` and `server.metrics.serviceMonitor.enabled`.
- `schema.useHelmHooks: false` and `server.config.namespaces.useHelmHooks: false`, because Flux does not reconcile Helm hooks.
- Resources on every component.

The frontend Service keeps the name **`temporal-frontend`**, so `TEMPORAL_HOSTPORT` is unchanged across the re-platform. The UI Service is **`temporal-web`** (was `temporal-ui`).

**`HelmRelease temporal-worker-controller-crds` → `temporal-worker-controller`** (ADR-054). Charts `0.34.0` (appVersion `1.15.0`) from `docker.io/temporalio`, pinned as OCIRepositories. The CRDs chart goes first via `dependsOn`.

- The manager runs **one** replica. It is a single-writer controller with no HA requirement locally.
- `metrics.disableAuth: true` with `prometheus.enabled: true`. The chart renders a plain-HTTP metrics Service on :8080 and a ServiceMonitor, and VMAgent scrapes it, so the kube-rbac-proxy sidecar would guard a port a reader already reaches.
- The optional `WorkerDeployment` webhook stays off. The CRD's own CEL rules already reject the mistakes that matter, and `make validate` never sees an admission webhook.
- The always-on `WorkerResourceTemplate` webhook is why cert-manager is required. The chart issues that cert from its own namespaced self-signed `Issuer`, not from the `homelab-ca` root.
- Since 2026-09-05 `workerResourceTemplate.allowedResources` also lists `ScaledObject` (`keda.sh`), which is both the webhook allow-list and the controller's RBAC.

**`HelmRelease keda`** ([ADR-055](../decisions/adr/ADR-055-keda-worker-autoscaling/)). Chart `2.21.2` in namespace `keda`, in its own Flux wave `keda-local` (after `controllers-local` + `monitoring-local`; `temporal-local` and `apps-local` depend on it).

- There is one `WorkerResourceTemplate` per worker, `order-fulfillment-scaler` and `checkout-abandon-scaler`. Each embeds a `ScaledObject` (`minReplicaCount 1`, `maxReplicaCount 3`, `targetQueueSize 5`, `pollingInterval 15`, `cooldownPeriod 120`) with a `temporal` trigger against `temporal-frontend:7233`.
- The controller renders one copy per running build id and injects `workerDeploymentName`, `workerDeploymentBuildId` and `namespace` wherever the template carries the `""` sentinel.
- KEDA polls `DescribeWorkerDeploymentVersion` (stats on) for that version's backlog. This is the same per-version number the matching service also exposes as `approximate_backlog_count{worker_version,…}`.
- KEDA won because it ships its own external-metrics adapter and needs no relabeling to upstream's `temporal_approximate_backlog_count` / `temporal_worker_*` vocabulary (ADR-055 § Alternatives).
- The Kind audit of 2026-09-05 verified 11 of 12 rows, on KEDA 2.20.2 and Worker Controller 1.9.0. [ADR-055](../decisions/adr/ADR-055-keda-worker-autoscaling/) owns the current adoption status. See [Worker autoscaling](worker-autoscaling.md).

**Retired operator.** Its HelmRelease, both CRs and its HelmRepository were kept as `*.yaml.bak` after the re-platform and deleted on 2026-10-02. Git history holds them (ADR-030). The `TemporalCluster`/`TemporalNamespace` CRDs and the cert-manager admission webhook are gone with the operator.

**`platform-db`.** The consolidated CloudNativePG cluster (RFC-0018) hosts `temporal` + `temporal_visibility` alongside the `keycloak`, `user`, `review`, `notification` and `shipping` databases and the PeerDB catalog. It has 3 instances for HA. Barman backups at `s3://pg-backups-cnpg/platform-db/`.

**Edge and alerts.** The edge `HTTPRoute temporal-ui` has hostname `temporal.duynh.me`. The Kind gate's k6 saga suite reads the UI's JSON API through it ([k6](../reliability/k6.md)). `TemporalServerDown` and the service/persistence error-rate `PrometheusRule`s are applied by `temporal-config-local`, after the chart.

**Flux order.**

- `controllers` holds the namespace only. There is no operator, and the cert-manager dependency retired with the webhook.
- `databases → platform-db`.
- A `temporal` Kustomization (`dependsOn` controllers, databases, monitoring, keda) runs before `apps`. It sets `wait: true`, so it is Ready only when every object it applies is Ready, the HelmReleases included. helm-controller waits for release resources, so Ready also means the namespace Job completed.
- `temporal-config-local` (`dependsOn` `temporal-local`) registers the search attributes, and `apps-local`, which holds both workers, `dependsOn` it.

Since ADR-054 that ordering is load-bearing in a second way: the worker **CRDs and manager ride inside `temporal-local`** precisely so the `dependsOn` chain of `apps-local` covers them before it applies any `WorkerDeployment`. `wait: true` checks the controller's HelmRelease too. The manifest also carries a `healthChecks` list with two entries, but Flux ignores that list while `wait` is true.

#### History sizing and persistence pools

The sizing investigation behind the current values (homelab #985, chart 1.7.0; no observation date recorded) measured History at 337m CPU against a 50m request and 363Mi RSS against a 512Mi limit while shard acquisition was still incomplete. Other services used 16 to 20Mi. The same investigation saw cgroup `sock_throttled` increase from 189 to 243 in 40 seconds without an OOM. Socket buffers also consume the memory budget. History therefore has a separate resource profile and no CPU limit. These are historical observations, not a fresh runtime test.

All four server services share the persistence configuration and open pools for both datastores. `maxConns: 20` bounds that topology to 160 connections. `platform-db` has 197 usable slots shared with other clients. The investigation found only four History connections before explicit sizing and eight connections in `starting` state in one sample. `maxIdleConns: 10` retains warm capacity without reserving the entire ceiling. Recalculate it when scaling replicas or changing the database connection budget.

Cold-start `relation "schema_version" does not exist` failures with `oom_kill 0` are schema-job ordering failures. More memory does not fix them.

## Limits

| Item | Limit |
|---|---|
| Forward activity attempts | 5 |
| Compensation activity attempts | 10 |
| `CommitInventory` elapsed bound (`ScheduleToClose`) | 30 min |
| Projection write budget | ~7s worst case |
| Stale idempotency lock takeover | 90 seconds |
| Checkout session TTL | 30 min |
| Signal resets before Continue-As-New | 500 |
| Reconciler scan | 5-minute settle delay, 24 h window, 200-row batch cap |
| Reconciler exclusivity | None. Every `order-worker` process runs the judge |
| Worker replicas per version | 1 to 3 |
| Temporal persistence pool | `maxConns: 20`, 160 connections for the topology |
| `mop` namespace retention | 168h |
| Restock on cancelling a committed reservation | None. inventory.v1 has no Return RPC, so the disposition is `RESTOCK_SKIPPED` |
| Payment reconciliation | Repairs only a missed capture; every other class of drift is detected and not repaired |
| Span-scoped CPU profiles | None of the four Temporal identities has them |
| platform-db DR replica cluster | Planned |

## Alternatives

- **Two-phase commit.** It needs XA participants and a blocking coordinator. See [Why 2PC does not fit this platform](#why-2pc-does-not-fit-this-platform).
- **Transactional outbox, message-queue choreography, hand-rolled orchestration.** Rejected in [ADR-001](../decisions/adr/ADR-001-adopt-temporal-for-order-fulfillment/).
- **A signal into the fulfillment saga for cancellation.** A completed saga cannot be signalled. See [ADR-033](../decisions/adr/ADR-033-order-status-cancellation/).
- **A HorizontalPodAutoscaler with prometheus-adapter on `approximate_backlog_count`.** KEDA won because it ships its own external-metrics adapter and needs no relabeling. See [ADR-055](../decisions/adr/ADR-055-keda-worker-autoscaling/), § Alternatives.

## Related

### On this site

- [Workflow registry](./registry.md): the one-line index of every workflow.
- [Service communication](../services/communication.md): shared HTTP and gRPC behavior, and the [end-to-end user journeys](../services/communication.md#end-to-end-user-journeys) (checkout funnel before the saga).
- [checkout.md](../services/api/checkout.md): confirm handoff and idempotency into `CreateOrder`.
- [order.md](../services/api/order.md): order contract and workflow handoff.
- [cart.md](../services/api/cart.md): saga `ClearCart` internal REST exception.
- [product.md](../services/api/product.md), [inventory.md](../services/api/inventory.md), [shipping.md](../services/api/shipping.md), [notification.md](../services/api/notification.md): participating service contracts.
- [payments.md](../services/api/payments.md): payment state, ledger, and reconciliation.
- [RFC-0021](../decisions/rfc/RFC-0021/): stock participant, worker versioning, start outbox.
- [ADR-001](../decisions/adr/ADR-001-adopt-temporal-for-order-fulfillment/): adopt Temporal.
- [ADR-002](../decisions/adr/ADR-002-deploy-temporal-via-operator/): the retired operator deployment.
- [ADR-009](../decisions/adr/ADR-009-saga-authorize-early-capture-late/): authorize early and capture late.
- [ADR-010](../decisions/adr/ADR-010-shared-idempotency-library/): shared idempotency state machine.
- [ADR-030](../decisions/adr/ADR-030-temporal-workflow-versioning/): workflow versioning and the re-platform.
- [ADR-031](../decisions/adr/ADR-031-fulfillment-start-outbox/): the fulfillment start outbox.
- [ADR-039](../decisions/adr/ADR-039-local-stack-temporal-server-postgres/): local topology on Postgres.
- [RFC-0026](../decisions/rfc/RFC-0026/) and [ADR-054](../decisions/adr/ADR-054-temporal-worker-controller/): worker lifecycle.
- [RFC-0031](../decisions/rfc/RFC-0031/): accepted 2026-09-17; as-built 2026-09-24.
- [ADR-071](../decisions/adr/ADR-071-telemetry-event-data-contract/): access/event schema and privacy. Activity records: retry exhausted, compensation, lifecycle; identifiers never labels.
- [ADR-073](../decisions/adr/ADR-073-application-metrics-contract/): instruments, buckets, budget. Replay never increments; attempts vs outcomes named.
- [RFC-0010](../decisions/rfc/RFC-0010/): payment and fulfillment design.

### External references

- [`duynhlab/pkg`](https://github.com/duynhlab/pkg): the repository that holds the east-west contracts and `pkg/temporalx`.
