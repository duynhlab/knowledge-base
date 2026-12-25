---
type: audit
summary: "The open questions about the reliability guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the reliability guides

These are doubts raised while the pages were restructured. Nobody has checked them against the platform yet. No page was changed on their account.

## Kind E2E audit

Page: [kind-e2e-audit.md](kind-e2e-audit.md).

| Statement on the page | Doubt |
|---|---|
| Entry for 2026-10-23: "The serving layer is **fixture-backed**." | The cited `scripts/analytics/serving-fixture.sh` does not exist in the platform repository. Was it specific to the recorded revision? |

## SLOs

Page: [reliability/slo/README.md](slo/README.md).

| Statement on the page | Doubt |
|---|---|
| URLs are written `http://slo.duynh.me`, `http://grafana.duynh.me` and `http://vmui.duynh.me`. | The audit page uses `https://` for every edge hostname and tests the redirect from HTTP to HTTPS. The getting-started page has the same form. |

## SLO fundamentals

Page: [fundamentals.md](slo/fundamentals.md).

| Statement on the page | Doubt |
|---|---|
| "All 10 microservices" share the OTel semantic convention metric, with 3 SLIs for each service. | The service reference describes nine HTTP services with two chart objectives each, and a gRPC-only inventory service. |
| Defaults are 99.5% / 95% / 99%. | The service reference says the chart dropped the third objective in `mop` 0.19.0. |
| Below 20% of the budget, deploys require approval. | The policy requires approval at 20-50%, pauses deployments below 20%, and blocks all deployments below 10%. The primer permits fixes below 10%. |
| Sloth generates the burn-rate alerts automatically. | The overview also attributes burn-rate alert rules to the chart. Which alerts use each source? |
| A 7.5% 5xx rate is fine for an experimental analytics endpoint with a 95% SLO. | A sustained error fraction of 7.5% exceeds the 5% allowance. Does the example mean below the paging threshold? |

## Service SLO reference

Page: [service-slos.md](slo/service-slos.md).

| Statement on the page | Doubt |
|---|---|
| Sample queries use `sloth_service="auth"`. | Row K2.4 of the audit says `auth` is absent and the platform has 10 services, not 11. The error budget policy and the fundamentals page use the same example. Should the examples name a service that exists? |
| inventory serves gRPC only, with "no Kong route". | The edge is Envoy Gateway. The sentence is history from before 2026-08-06. Is "Kong route" still the right word? |
