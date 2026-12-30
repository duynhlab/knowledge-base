---
type: runbook
severity: critical
category: "correctness / money — unverified state"
manifest: "[`rfc0021-phase6.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-phase6.yaml)"
metrics: "`payment_attempt_write_failures_total`"
verified: "2026-12-30 homelab@d83c9651"
---

# PaymentAttemptEvidenceLost

## Meaning
A provider round-trip could not be written to `payment_attempts`.

That log is not bookkeeping — it is the only record of WHICH operation is in
doubt and under WHICH key to ask again. So payment refuses to park an intent
whose evidence did not land: a row in `processing` that no attempt explains
cannot be resolved by a retry or by the sweep, and only manual SQL would move
it. The pre-park state stands instead.

The counter also rises when the lost row was for a decided answer. Then the
payment state is right and only its history has a gap. The metric does not tell
the two apart, so check each payment in the window.

## Impact
The state that stands is a claim the provider never confirmed:

| Parked operation | What the row now says | What may be true |
|---|---|---|
| capture | `captured`, capture ledger posted | the provider never took the money |
| void | `voided` | the hold is still live |
| authorize | `pending` | a charge exists provider-side with no local reference |
| refund | refund row `pending`, payment `captured` | the refund may already have paid out |

Reconciliation reports the first three, if the provider ledger is reachable:
capture and void as `status_mismatch`, authorize as `missing_internal`. It does
not report the refund, because a payment with a pending refund is allowed to
differ from the provider.

## Diagnosis
```promql
sum by (operation) (increase(payment_attempt_write_failures_total[1h]))
```
Then find the window and the cause. The failure is also an exception event on
the request span, with `payment.id`, `payment.operation` and
`payment.outcome_class` attributes. A trace search on the error is the fastest
route to the exact payments. A failure in the background sweep has no request
span.

```sql
-- database payment, cluster product-db (namespace product)
-- payments touched in the window with no attempt row for the operation that
-- produced their state. A capture that reconciliation healed is listed too.
SELECT p.id, p.status, p.provider_payment_id, p.updated_at
FROM payments p
WHERE p.updated_at BETWEEN '<from>' AND '<to>'
  AND NOT EXISTS (
    SELECT 1 FROM payment_attempts a
    WHERE a.payment_id = p.id
      AND a.operation = CASE
            WHEN p.status = 'voided' THEN 'void'
            WHEN p.status = 'captured' AND p.capture_method = 'manual' THEN 'capture'
            ELSE 'authorize' END);

-- refunds that may have been sent without a record
SELECT r.id, r.payment_id, r.amount_minor, r.created_at
FROM refunds r
WHERE r.status = 'pending'
  AND NOT EXISTS (SELECT 1 FROM payment_attempts a WHERE a.refund_id = r.id);
```

The write itself failing almost always means the database was unavailable or
the table was locked; check CNPG cluster health for the same window.

## Mitigation
1. Fix the underlying write failure first — everything else is downstream.
2. For each payment in the window, **verify against the provider by hand**.
   The service does not do it, because no open attempt points at the payment.
3. Correct each case by its operation:
   - **capture, void:** a retry through the service does **not** ask the provider.
     The row already reads `captured` or `voided`, so the service answers success
     and stops. If the provider did not do the operation, repeat it at the
     provider under the original key, `capture:payment:<payment id>` or
     `void:payment:<payment id>`. The same key cannot do the operation twice.
   - **refund, authorize:** retry through the service under the **original caller
     key**. A different key can charge or refund a second time.

## Escalation

Reserve direct SQL for cases with no path, and record the decision.

## Prevention
A duplicate row refused by the one-SUCCESS-capture index is **not** counted
here — that is `ErrDuplicateAttempt`, which means another writer got there
first, not that evidence was lost.
