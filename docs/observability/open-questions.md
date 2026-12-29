---
type: audit
summary: "The open questions about the observability guides: what the repositories cannot settle, and what would settle it."
verified: ""
---

# Open questions about the observability guides

The guides were checked against the platform repository on 2026-12-28 and 2026-12-29. These are the statements that check could not settle. Each one names the test that would settle it. The dated audits and the diagrams were not part of the check.

## Alert catalog

Page: [alerting/alert-catalog.md](alerting/alert-catalog.md).

| Statement on the page | Doubt |
|---|---|
| Rows marked `VERIFY-AT-KIND`: `EdgeUpstreamNoHealthyEndpoints`, `EdgeUpstreamTimeoutRatioHigh`, `EdgeCertExpiringSoon`, the seven adopted ClickHouse alerts on the per-pod `:9363` scrape, the two KEDA job names and the `KubeHPAMaxedOut` series. | The rows match the rules in the repository, but nobody has seen the series on a cluster. On Kind, run each expression in VMSingle without its threshold. A series with the expected labels closes the row, and the marker can go from the page and from the rule file. |
