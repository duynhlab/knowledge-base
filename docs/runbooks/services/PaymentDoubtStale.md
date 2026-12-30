---
type: runbook
severity: critical
category: "correctness / money — unresolved provider outcome"
manifest: "[`rfc0021-phase6.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-phase6.yaml)"
metrics: "`payment_doubt_oldest_age_seconds`, `payment_doubt_open`"
verified: "2026-12-30 homelab@d83c9651"
---

# PaymentDoubtStale

## Meaning
A provider round-trip has been unanswered for over an hour. RFC-0021 phase 6
lets payment record "we asked, and we do not know what happened" instead of
guessing — and the design is only defensible because that doubt is supposed
to settle itself. Two automatic paths exist:

- **the request path** — any operation touching the payment re-asks the
  provider first, under the original idempotency key
- **the sweep** — a one-minute ticker works the whole worklist oldest-first

The age is that of the oldest **open attempt row**, not of the original question.
When the sweep asks again and still gets no answer, it closes the old row and
opens a new one, so the age starts again from zero. A provider that stays silent
therefore does not raise this alert while the sweep runs. An hour means that a row
is **not being re-asked at all**, or that the provider refuses each re-ask.

## Impact
One customer's money is in a state nobody can name. Depending on the parked
operation: a card may hold an authorization we cannot see, a capture may have
taken money the books do not confirm, or a refund may have paid out with no
row recording it. The order side fails closed — a cancellation on a
`processing` payment parks the order in `manual_review` rather than settling
it — so nothing downstream compounds the error, but nothing resolves it
either.

## Diagnosis
```sql
-- Database payment, cluster product-db (namespace product).
-- The worklist, oldest first. `operation` says WHAT is in doubt and
-- `idempotency_key` is what a replay must use.
SELECT a.id, a.payment_id, a.refund_id, a.operation, a.provider_status,
       a.provider_ref, a.idempotency_key, a.created_at, now() - a.created_at AS age
FROM payment_attempts a
WHERE a.outcome_class = 'UNKNOWN' AND a.resolved_at IS NULL
ORDER BY a.created_at;

-- What the payment claims right now.
SELECT id, status, provider_payment_id, amount_minor, captured_at, updated_at
FROM payments WHERE id = <payment_id>;

-- When the doubt really began.
SELECT operation, min(created_at) AS first_unknown, count(*) AS round_trips
FROM payment_attempts
WHERE payment_id = <payment_id> AND outcome_class = 'UNKNOWN'
GROUP BY operation;
```

Causes, distinguishable from the row:

| Symptom | Cause |
|---|---|
| `idempotency_key` empty on an `authorize` row | The charge cannot be replayed — its key came from the caller and was not recorded. No automatic escape exists. |
| Sweep failures counted for the same operation | The row will not load, or the refund has no key. See [PaymentDoubtSweepFailing](PaymentDoubtSweepFailing.md). |
| New `RETRYABLE_FAILURE` rows for the same payment every minute | The provider refuses each re-ask (429), so the old row stays open. Check the provider's rate limit. |
| None of these, and no new rows | The sweep does not run. Check the payment pod and its log for `Resolve unknown provider outcomes failed`. |

For a provider that does not answer, look at `payment_provider_unknown_total` and
[PaymentDoubtBacklogGrowing](PaymentDoubtBacklogGrowing.md) instead.

## Mitigation
1. **Ask the provider yourself** for the reference in `provider_ref` (or, for
   an authorize with none, search the provider by amount and time window).
2. **Drive the answer through the service, not through SQL.** Any operation on
   the payment resolves it first — a `Capture`/`Void` retry, or a refund retry
   under the original key. That path posts the ledger legs and closes the
   attempt; hand-edited rows do neither. The service then **performs the
   operation you asked for**: a `Void` on a payment that resolves to `authorized`
   voids it. Only send the operation that the order needs.

## Escalation

Only if the service cannot reach the provider at all, record the operator
decision and open an incident — do **not** flip `payments.status` by hand
while the ledger says otherwise.

## Prevention
- An `authorize` attempt with no recorded key cannot be resolved automatically.
  It only occurs for rows written before the key column existed
  (migration 000011). A refund with no key, and an open `authorize` attempt on a
  payment that is no longer `processing`, are not re-asked either. All three count
  in `payment_doubt_sweep_failures_total`.
- Watch [PaymentProviderUnknownRate](PaymentProviderUnknownRate.md): it fires
  while the backlog is still small.
