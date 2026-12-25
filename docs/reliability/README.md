---
summary: "Reliability covers the service level objectives, the load tests and the end-to-end audit that gate a release."
---

# Reliability and testing

How the platform states what "working" means and how it checks it: objectives
and error budgets for every service, k6 for load and assertions, and the Kind
audit that qualifies a release.

| I want to | Start here |
|-----------|------------|
| Learn what an SLO is and how budgets burn | [SLO fundamentals](slo/fundamentals.md) |
| Add an SLO to a service | [Getting started with SLOs](slo/getting-started.md) |
| Know what happens when a budget is spent | [Error budget policy](slo/error-budget-policy.md) |
| Run or read a load test | [k6](k6.md) |
| Run the k6 checks and read a failure | [Run the k6 checks](k6-run.md) |
| Qualify a release on Kind | [Kind E2E audit](kind-e2e-audit.md) |
| Understand burn-rate alerts | [SLO burn-rate alerts](../observability/alerting/slo-burn-rate-alerts.md) |
