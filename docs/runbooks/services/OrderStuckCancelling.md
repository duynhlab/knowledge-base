---
type: runbook
severity: critical
category: correctness / money
manifest: "[`rfc0021-phase5.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-phase5.yaml)"
metrics: "`order_cancelling_backlog`"
---

# OrderStuckCancelling

## Meaning
An order has sat in `cancelling` for over ~25 minutes (the gauge counts
orders older than 15 minutes; the alert holds for 10 more). The
CancellationWorkflow's slowest legitimate leg — the payment unwind — is
bounded in minutes, so by now the workflow is stuck, failed, or was never
started and the cancellation outbox could not start it either.

## Impact
The customer was told their cancellation is in progress. Money may be
mid-unwind: the shipment may already be cancelled while the refund has not
happened. Nothing else in the platform moves an order out of `cancelling` —
only the workflow (→ `cancelled` / `manual_review`). No customer or staff command
does.

## Diagnosis
### PromQL
```promql
max(order_cancelling_backlog)
max(order_cancellation_outbox_pending)
max(order_cancellation_outbox_failed)
sum by (result) (rate(order_cancellation_start_dispatch_total[5m]))
```
Outbox pending/failed non-zero ⇒ the workflow never started (see
[OrderCancellationOutboxStalled](OrderCancellationOutboxStalled.md)).
Outbox clear ⇒ the workflow exists and is stuck: find it in the Temporal UI.

### SQL
```sql
-- database order, cluster product-db (namespace product)
SELECT id, status, version, cancellation_reason, updated_at
FROM orders WHERE status = 'cancelling'
ORDER BY updated_at;

SELECT order_id, epoch, status, attempts, last_error_code, next_attempt_at
FROM cancellation_requests WHERE status <> 'DISPATCHED';
```

### Temporal
The episode's workflow id is `order-cancellation-<id>-v<epoch>` where the
epoch is on the `cancellation_requests` row. A running workflow with
activity retries shows which step won't converge (payment? shipping?
inventory?); a FAILED workflow means even the manual-review park could not
land (database trouble).

## Mitigation
1. Fix the dependency the stuck activity names; the workflow converges on
   its own (all steps retry with compensation-grade budgets).
2. If the workflow never started and the outbox row is FAILED: fix the fault, check in
   Temporal that `order-cancellation-<id>-v<epoch>` does not exist, then re-arm the row.
   The dispatcher starts the workflow on its next sweep.
   ```sql
   UPDATE cancellation_requests
   SET status = 'PENDING', attempts = 0, next_attempt_at = now(),
       last_error_code = NULL, updated_at = now()
   WHERE order_id = <id> AND epoch = <epoch> AND status = 'FAILED';
   ```
3. If the workflow is FAILED: the order is still `cancelling`. Fix the fault, then reset
   that workflow to its first task. The reset runs the cancellation again from the start
   under the same workflow id. Its activities are idempotent, so a refund that already
   happened is not repeated.
   ```bash
   kubectl -n temporal exec deploy/temporal-admintools -- \
     temporal workflow reset --namespace mop \
       --address temporal-frontend.temporal.svc.cluster.local:7233 \
       --workflow-id order-cancellation-<id>-v<epoch> \
       --type FirstWorkflowTask --reason "<incident>"
   ```
   Confirm that the new run makes progress. If its first task waits for a worker,
   escalate: the run can be pinned to a worker build that no longer runs. Re-arming the outbox row does not help here:
   Temporal refuses a second start under the same workflow id, and the dispatcher then
   marks the row DISPATCHED.

**Cancelling the order again does nothing.** The API answers success for an order that is
already `cancelling` and starts no workflow.

## Escalation

If the workflow cannot converge, the workflow parks the order in `manual_review`
by itself; from there follow
[OrderManualReviewBacklog](OrderManualReviewBacklog.md).
