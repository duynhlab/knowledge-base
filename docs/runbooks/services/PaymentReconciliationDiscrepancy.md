---
type: runbook
severity: critical
category: "correctness / money — ledger vs provider drift"
manifest: "[`rfc0021-phase6.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-phase6.yaml)"
metrics: "`payment_reconciliation_discrepancies_total{class}`"
verified: "2026-12-30 homelab@d83c9651"
---

# PaymentReconciliationDiscrepancy

## Meaning
A reconciliation pass found at least one payment whose internal state
disagrees with the provider's ledger. Until RFC-0021 phase 6 this counter had
no alert at all — reconciliation found drift and told nobody.

Payments parked in `processing` are left out of the internal side by design:
their disagreement is not drift, it is a question the attempt log owns and the
doubt sweep is working on. The provider side still contains their charge, so a
parked payment with a provider reference is counted as `missing_internal`.

The counter rises when a pass finds a discrepancy, also when the same pass heals
it. The same discrepancy is counted again on every pass while it stays in the
window.

Classes (`class` — the label matches the DB column since payment 1.5.2; it was `kind` before):

| Class | Meaning |
|---|---|
| `status_mismatch` | both sides know the charge, they disagree about its state |
| `amount_mismatch` | the amounts differ (amount wins over status when both do) |
| `missing_provider` | we have a `provider_payment_id` the provider does not know |
| `missing_internal` | the provider has a charge that is not in our set for the window |

## Impact
Money is either collected and not booked, or booked and not collected. One
class self-heals: internal `authorized` while the provider says `captured` is
the lost-capture-response window, and auto-heal converges it by re-driving the
CAS-guarded capture without ever calling the provider (ADR-012). Every other
class waits for a human.

## Diagnosis
```sql
-- database payment, cluster product-db (namespace product)
-- the most recent run and what it found
SELECT id, started_at, finished_at, status, transactions_scanned, discrepancies_found
FROM reconciliation_runs ORDER BY id DESC LIMIT 5;

SELECT provider_payment_id, class, internal_status, provider_status,
       internal_amount_minor, provider_amount_minor, resolution
FROM reconciliation_discrepancies
WHERE run_id = <run_id> ORDER BY class;
```
`resolution` tells you what the heal pass did: `healed`, `skipped` (not a
healable class, or a concurrent write won the CAS), `failed` (the heal errored
— also logged), or `detected` when heal is disabled.

Cross-check `missing_internal` against `payment_attempts`: a charge the
provider has and we do not is the classic lost-authorize-response, and it may
already be represented as a parked payment with no reference.

### Check `missing_internal` before you call it drift

A pass compares a **window-bounded** internal set against what the provider
returns for the same bounds ([ADR-035](../../decisions/adr/ADR-035-windowed-reconciliation/)).
Two cases read as `missing_internal` although the row exists. Look for it first:

```sql
SELECT id, status, amount_minor, created_at
FROM payments WHERE provider_payment_id = '<provider_payment_id>';
```

- **Status `processing`.** The internal set leaves parked payments out, but the
  provider still returns the charge. This is a doubt, not drift. Work it from
  [PaymentDoubtStale](PaymentDoubtStale.md).
- **`created_at` at the edge of the window.** The payment row is written just
  before the charge exists, so the two can fall on different sides of the bound.
  The next pass does not report it again.

If neither is true, re-ask with a window that covers the charge's creation time:

```bash
kubectl exec -n payment deploy/payment -c payment -- wget -qO- --post-data='' \
  'http://localhost:8080/payment/v1/internal/payments/reconciliation/runs?from=<before>&through=<after>'
```

Give both times in UTC with a `Z`, for example `2026-01-31T10:00:00Z`. The call is
not read-only: the service runs the normal automatic pass first and then your
window, and each pass writes a run, can heal and can move the watermark forward.
The answer describes your window.

A provider that ignores the bounds no longer causes this alert. The pass leaves
rows outside the window out of the comparison, holds the watermark, and raises
[PaymentReconciliationWindowViolation](PaymentReconciliationWindowViolation.md).
[GameDay drill G5](../../decisions/rfc/RFC-0021/gameday.md#g5-the-discrepancy-that-was-already-firing)
is the incident behind that check.

## Mitigation
1. Confirm the provider's view directly for each discrepancy — the report is a
   snapshot and the provider may have moved since.
2. Drive corrections **through the service**: a capture retry, a void, or a
   refund posts the ledger legs and the outbox event together. Direct SQL
   changes the row and leaves the ledger asserting the opposite. A retry does not
   call the provider when our row is already in the target state. If we hold
   `captured` and the provider holds `authorized`, a capture retry answers success
   and changes nothing. Capture at the provider under the key
   `capture:payment:<payment id>` instead.

## Escalation

For `missing_internal` with no local row at all, the money exists at the
provider with nothing claiming it — treat as an incident and reconcile the
customer's order by hand.

## Prevention
- Auto-heal (`RECON_HEAL_ENABLED`) converges the one safe class. It is enabled
  only alongside these alerts, because a heal nobody can see is worse than a
  discrepancy nobody heals.
- Each pass compares a window: from the watermark minus a one-hour lookback to
  five minutes before now. A discrepancy older than that stops being re-detected,
  which is why a standing one clears the `[1h]` alert on its own.
- Keep the provider's build in step with payment's. `mockpay` runs the payment
  image under a different subcommand, so its tag carries payment's
  `$imagepolicy` marker — a skew there is indistinguishable from money drift.
- Restarting `mockpay` empties its in-memory ledger. Expect a burst of
  `missing_provider` for every internal payment still inside the window; it
  clears on its own about an hour later, as they age out of the lookback, so do
  not correct them by hand. The Kind gate's K5.8 row recognises this case (only
  `missing_provider`, mockpay started at least 5 minutes after payment) and does
  not fail on it; the alert itself still fires. Since payment `v2.4.2` its ids are random
  (`mp_<hex>`, also `re_` and `evt_`), so a restart no longer reissues an id —
  before that, a new charge could reuse an old `provider_payment_id` and a reused
  webhook `event_id` was dropped as a redelivery.
