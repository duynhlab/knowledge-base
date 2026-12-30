---
type: runbook
severity: critical
category: "observability / money — the detector has stopped"
manifest: "[`rfc0021-phase6.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/rfc0021-phase6.yaml)"
metrics: "`payment_reconciliation_watermark_age_seconds`, `payment_reconciliation_runs_total`"
verified: "2026-12-30 homelab@d83c9651"
---

# PaymentReconciliationStale

## Meaning
The maximum reconciliation watermark age has stayed above 30 minutes for 15 minutes.

The frontier (`reconciliation_watermark`) is where the last completed pass
finished, and it advances only on completion. Its age is therefore the one
signal that separates *"reconciliation is running and finding nothing"* from
*"reconciliation has stopped"* — the discrepancy counter reads zero in both
cases.

## Impact
Nothing user-facing is broken at the moment this fires. What it takes with it
is the reason it pages: while no pass completes its comparison,
[PaymentReconciliationDiscrepancy](PaymentReconciliationDiscrepancy.md) —
itself a page — **cannot fire at all**, so real ledger-vs-provider drift
accumulates unseen.

Healthy values sit **under ~600 seconds**: the window deliberately stops short
of now by a 5-minute settlement lag, and the age then oscillates by the
5-minute ticker interval between passes. A value that grows past that without
coming back down is the symptom.

## Diagnosis
```promql
# is it growing without bound, or just oscillating?
payment_reconciliation_watermark_age_seconds

# are passes running, and do they finish?
sum by (result) (increase(payment_reconciliation_runs_total[1h]))

# how long is a pass taking? a window that stops draining shows here first
histogram_quantile(0.95, sum by (le) (
  rate(payment_reconciliation_run_duration_seconds_bucket[15m])))
```

| Reading | Cause |
|---|---|
| `runs_total` with `result="failed"` or `"error"` rising | passes run and fail — check the payment logs for the detection error; the frontier is correctly refusing to advance |
| no `runs_total` increase at all | every tick stands down because another session holds the lease (not counted, not logged), the watermark cannot be read (`Reconcile payments vs provider failed` in the log), or the reconciler was never constructed (no provider ledger configured → reconciliation disabled, and the trigger endpoint answers 503). A payment pod that is down also stops this gauge, so `MicroserviceDown` covers that case |
| runs completing but the age still climbing | the pass holds the watermark because the provider returned rows outside the window: see [PaymentReconciliationWindowViolation](PaymentReconciliationWindowViolation.md). If that alert is quiet, the watermark write fails: look for `reconciliation watermark did not advance` in the log |
| `409` from a manual trigger | the single-writer lease is held. If nothing should be holding it, look for a stuck session on `product-db`: `SELECT * FROM pg_locks WHERE locktype='advisory'` |

```sql
-- database payment, cluster product-db (namespace product)
-- the frontier itself, and the last few passes
SELECT through_time, updated_at, now() - through_time AS age FROM reconciliation_watermark;
SELECT id, status, started_at, finished_at, transactions_scanned, discrepancies_found
FROM reconciliation_runs ORDER BY id DESC LIMIT 10;
```

## Mitigation
1. **Restore whatever stopped the pass** — the pod, the database, or the
   provider ledger endpoint. The ticker resumes on its own; nothing needs
   re-arming.
2. **Do not advance the frontier by hand.** It means "everything before this
   has been compared", and moving it over ground nobody compared hides drift
   permanently. Let a real pass move it.
3. The next pass that completes covers the **whole gap**: its window starts one
   hour before the frontier. No backfill is needed. A pass has 30 seconds. If the
   gap is too large for one pass, check a stretch with an explicit window:
   ```bash
   kubectl exec -n payment deploy/payment -c payment -- wget -qO- --post-data='' \
     'http://localhost:8080/payment/v1/internal/payments/reconciliation/runs?from=<from>&through=<through>'
   ```
   Give both times in UTC with a `Z`. The service runs an automatic pass first,
   inside the same 30 seconds, so a gap that is too large can use up the time of
   your window. A completed window moves the frontier to its `through`. Start
   `from` at or before the frontier, or the ground between them is never compared.
4. Once passes complete again, check
   [PaymentReconciliationDiscrepancy](PaymentReconciliationDiscrepancy.md):
   drift that accumulated while the detector was down surfaces on the first
   successful pass.

## Escalation

A monitor that has stopped monitoring is an incident.

## Prevention
A pass holds one pooled connection for its duration (the single-writer lease),
so pool exhaustion can starve it. `MicroserviceDown` and the database alerts
own the underlying causes; this alert exists because none of them can tell you
that the *consequence* — undetected money drift — is currently in effect.
