---
type: runbook
severity: critical
category: correctness
manifest: "[`rfc0021-write-migration.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-write-migration.yaml)"
metrics: "`order_saga_compensation_total{step,result}`"
verified: "2026-12-30 homelab@d83c9651"
---

# OrderSagaCompensationFailing

## Meaning
A compensation step used all its retries and still failed. Compensations are the saga's
undo path (release stock, void or refund payment, cancel shipment, fail the order) and
they retry **harder** than forward steps, up to 10 attempts. The counter rises once per
step, after the last attempt, so a single increase is a real loss of the undo path.

> **The rule cannot fire.** It selects `result="error"`, and order-service writes only
> `ok` and `failed`. Until the rule selects `failed`, find these cases with the query
> below or through [OrderManualReviewBacklog](OrderManualReviewBacklog.md).

## Impact
The order is parked in `manual_review` with reason `COMPENSATION_INCOMPLETE`, partially
unwound: stock still reserved, money authorized but not voided, or a shipment created for
an order that will not ship. Nothing repairs a parked order automatically. The inventory
reconciler reads only `confirmed`, `completed` and `failed` orders.

## Diagnosis
### PromQL
```promql
# increase, not rate: the first failure creates the series
sum by (step) (increase(order_saga_compensation_total{result="failed"}[15m]))
sum by (outcome) (increase(order_saga_outcome_total[15m]))
max(order_reconciler_backlog)
```
`step` names the failing compensation: `release_stock`, `void_payment`,
`refund_payment`, `cancel_shipment`, `fail_order`, `mark_manual_review`.

### kubectl / logs
```bash
kubectl logs -n order -l app.kubernetes.io/name=order-worker --tail=300 | grep -iE "compensation|FailOrder|MarkManualReview"
```

### Temporal
Open `order-fulfillment-<order id>`, or `order-cancellation-<order id>-v<epoch>` for a
cancellation, and inspect the compensation activity's attempts. The last failure
distinguishes a downstream outage from a business rejection. Do not filter by failed
status only: a workflow that parked its order can close as completed.

## Mitigation
1. `release_stock` failing ⇒ the hold stays while the order is in `manual_review`. Settle
   the money and the shipment, then resolve the order to `failed` with
   `POST /order/v1/protected/orders/:id/resolve`
   ([OrderManualReviewBacklog](OrderManualReviewBacklog.md)). After that the reconciler
   releases a hold that is still `reserved`; confirm via
   [OrderReconcilerBacklogNotDraining](OrderReconcilerBacklogNotDraining.md) that it
   drains.
2. `void_payment` / `refund_payment` failing ⇒ **money is exposed**. Read the
   payment (`SELECT id, status, amount_minor FROM payments WHERE order_id = <order id>;`
   in database `payment`) and settle it manually before you resolve the order; there is no
   automatic repair for the money half.
3. `fail_order` failing ⇒ the saga compensated but could not write `failed`, so it tries
   to park the order in `manual_review`. If `mark_manual_review` fails too, the workflow
   fails and the order keeps its old status. That is usually `pending`. If it is
   `confirmed`, expect a `STOCK_RETURNED` breach and check payment before acting.
4. `cancel_shipment` failing ⇒ contact shipping-service; a stray shipment is a
   physical-world cost.

## Escalation
Page. Sustained compensation failure is the saga losing its ability to unwind, which
is a money-and-goods integrity incident rather than a latency one.
