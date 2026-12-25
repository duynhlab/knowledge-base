---
type: audit
summary: "The open questions about the workflows guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the workflows guides

These are doubts raised while the pages were restructured. Nobody has checked them against the platform yet. No page was changed on their account.

## Temporal workflows

Page: [temporal.md](temporal.md).

| Statement on the page | Doubt |
|---|---|
| The three workflows: `AbandonedCheckoutWorkflow` is "**not versioned**". | The paragraph under the table says that since ADR-064 it is Pinned under the controller. The table row and the sentence in its own section look older than ADR-064. |
| Deploy and run it: since ADR-054 the order worker is not a chart release, and "`checkout-worker` still is". | The infrastructure diagram shows a `WorkerDeployment checkout-abandon`, and ADR-064 puts every worker under the controller. |
| The server and the admin tools are pinned to `1.32.2`. | The roadmap says the server bump shipped as 1.31.2 (ADR-030). Is that line the version at the time of the re-platform, or stale? |
| How the saga gets started: "Alerting on them is owed" | "Operations and observability" says the twelve RFC-0021 alerts cover outbox age and terminal rows. If they exist, "is owed" is stale. |
| KEDA polls `DescribeWorkerDeploymentVersion`. | The diagram labels the same edge "DescribeTaskQueue stats :7233 per build id". Which name is current? |
| "The operator scrapes Temporal **server** metrics via a `ServiceMonitor`." | The Temporal operator is retired, so this must be another one. The sentence does not say which. |
| Contracts and the checkout flow: order-service starts the workflow on a detached context. | "How the saga gets started" describes an outbox row, an inline start and a dispatcher. The wording may predate the outbox. |
| Why orders need a saga: "Product reserves and releases stock idempotently" | The rest of the page says stock lives only at inventory-service since RFC-0021 P4, and product's `ReserveStock` and `ReleaseStock` are no longer called. |
| "Compensation in action" says "CancelShipment (undo step 3)" and "ReleaseInventory (undo step 2)". | The steps table counts from 0: `CreateShipment` is 2 and `ReserveInventory` is 1. The diagram counts from 1. |
| Kind audit (2026-09-05): 11 of 12 rows verified, and ADR-055 Adoption stays Partial. | This dated status may have moved. The autoscaling page owns it. |
| The cluster has 4 nodes, and there are twelve RFC-0021 alerts. | Both are counts in prose that drift. Neither was counted again. |
| Flux order: `healthChecks` names only `temporal` and `temporal-frontend`, and `wait: true` covers the rest. | Flux runs `wait` or `healthChecks`, not both. The two halves may not hold together. |
| Deploy and run it: "Worker Controller ≥ 1.10" | The deployed chart is `0.34.0` (appVersion `1.15.0`). The floor is not explained. |
| Why Temporal: "Before this change" | The page never says which change this is. It reads as text carried over from a pull request. |
| The alert rules file `rfc0021-write-migration.yaml`. | The earlier page gave a bare file name. It was resolved to the microservices rules folder. Is that the file meant? |
| Limits: signal resets before Continue-As-New are 500, beside other settings and bounds. | The value comes from a diagram label ("resets ≥ 500?") and appears nowhere in the earlier prose. Most rows are settings, not known gaps. |
| Alternatives: scale on the backlog metric of the matching service. | The earlier page never named this as an alternative. It is an inference from the sentence that says why KEDA won (ADR-055). |

## Worker autoscaling

Page: [worker-autoscaling.md](worker-autoscaling.md).

| Statement on the page | Doubt |
|---|---|
| The lead promises "five non-obvious mechanics". | The page has six mechanism sections. Is it five or six? |
| `cooldownPeriod: 120` in the bounds row. | The tuning table of the operations page writes `120s`. Which form should both use? |
| Signals: the KEDA autoscaling alerts have 4 rules. | The count was not checked against the alert catalog. |
| KEDA `2.20.2` and Worker Controller `v1.9.0` are stated as deployed. | The page also says the drill measurements are not measurements of the current pins. The Temporal page names appVersion `1.15.0`. The pins may have moved. |
| On this platform names one scaler template, `order-fulfillment-scaler.yaml`, and speaks of two. | The platform repository also holds `kubernetes/apps/checkout-abandon-scaler.yaml`. Is that the second one? |

## Operate worker autoscaling

Page: [worker-autoscaling-operations.md](worker-autoscaling-operations.md).

| Statement on the page | Doubt |
|---|---|
| Steps: "Four things have to line up", and "The fourth is the one people get wrong". | Is the fourth thing item 4 (add nothing to the KEDA release) or the fourth field of item 1 (`taskQueue`, the field that a typo breaks)? |

## Temporal workflow registry

Page: [registry.md](registry.md).

| Statement on the page | Doubt |
|---|---|
| The registry diagram and the Limits row say "11 of 12 rows verified". | This may be stale if the delete of a drained build has been observed since. |
| Per-service snapshot: cart is "Participant (REST)". | Standard roles defines "Participant (side-effect)" and no "Participant (REST)". |
| The registry table row for `checkout-worker` does not say it is versioned. | The topology diagram and the Workers section say it is Pinned (`checkout-abandon`, ADR-064). |
| Workers: "since order 1.13.0" and "pre-phase-4 saga". | The page does not define phase 4. |
