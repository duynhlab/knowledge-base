---
type: hub
summary: "Turn a user journey into a measurable objective and interpret the error budget under load."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Reliability & SLOs

A load test passed, yet the service is burning through its error budget. How can both be true? Compare what the test measures with the requests and time window covered by the objective.

## Chapters

1. [SLIs and SLOs](slo/fundamentals.md) — Define which requests count and what a good result means.
2. [Error budgets](slo/error-budget-policy.md) — Relate failed requests to the remaining allowance.
3. [Load testing](k6.md) — Read the assertions behind a k6 result.

## How much failure can the service absorb?

For a request-based target of 99.9% over 100,000 eligible requests, 100 can fail and still meet the target. If 80 have already failed, only 20 remain at that volume. A passing test over a short interval cannot tell you how many failures occurred earlier in the window.

## Reference

- [Service targets](slo/service-slos.md) and [burn-rate alerts](../observability/alerting/slo-burn-rate-alerts.md) — compare the query, threshold and window.
- [Rule generation](slo/README.md) and [controller design](slo/annotation-driven-slo-controller.md) — distinguish deployed rules from a proposal.
- [Release audit](kind-e2e-audit.md) and [open questions](open-questions.md) — inspect evidence and limitations.

## Hands-on labs

1. [Set up an SLO](slo/getting-started.md) — Choose the good and total events for one service.
2. [Run the k6 checks](k6-run.md) — Read a failed assertion and compare it with the objective.
