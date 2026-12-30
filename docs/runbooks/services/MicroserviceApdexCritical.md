---
type: runbook
severity: critical
manifest: "[`alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/microservices/alerts.yaml)"
verified: "2026-12-30 homelab@d83c9651"
---

# MicroserviceApdexCritical

## Meaning
Apdex score drops below 0.5 for 10 minutes.

## Impact
See alert summary in [alert catalog](../../observability/alerting/alert-catalog.md#microservices-red-metrics).

**Fires when**: Apdex score drops below 0.5 for 10 minutes.

**Severity**: critical

Apdex is the share of requests under 0.5 seconds plus half the share between 0.5 and 2 seconds. Below 0.5, at least some requests take over 2 seconds, and most requests take over 0.5 seconds. It accounts for the full distribution, not just a percentile. It counts failed requests too, so a fast error reads as satisfied.

**Investigation**:

```promql
# Current Apdex
app:http_server_request_duration_seconds:apdex5m{app="$APP"}

# Breakdown: what percentage of requests are satisfied/tolerating/frustrating?
# Satisfied (< 0.5s)
sum(rate(http_server_request_duration_seconds_bucket{app="$APP", le="0.5"}[5m]))
/ sum(rate(http_server_request_duration_seconds_count{app="$APP"}[5m]))

# Frustrating (> 2s)
1 - (
  sum(rate(http_server_request_duration_seconds_bucket{app="$APP", le="2"}[5m]))
  / sum(rate(http_server_request_duration_seconds_count{app="$APP"}[5m]))
)
```

**Resolution**: Follow the latency investigation workflow. Low Apdex usually means widespread latency, not just tail latency.
