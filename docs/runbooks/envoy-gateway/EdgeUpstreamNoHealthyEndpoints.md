---
type: runbook
severity: critical
category: availability
source: "[`envoy-gateway/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/envoy-gateway/alerts.yaml)"
metrics: "`envoy_cluster_membership_healthy` == 0 while `envoy_cluster_membership_total` > 0, per `envoy_cluster_name`"
status: active
verified: ""
status_note: "VERIFY-AT-KIND (added 2026-09-08, not yet run in both forms)"
dashboard: "API Gateway → Envoy Clusters (panel \"Cluster membership\")"
local_stack: "`job=\"envoy\"` instead of `job=\"envoy-gateway\"`"
---

# EdgeUpstreamNoHealthyEndpoints

## Meaning

For one upstream cluster, every endpoint Envoy knows about has been unhealthy
for 2 minutes. There are two ways to get there:

- The active health check of the `BackendTrafficPolicy` (`GET /health` every 5s,
  3 failures) fails. Only the API routes in `policies/btp-api.yaml` have one.
- Kubernetes marks the pod not ready. Envoy Gateway then sends the endpoint to
  Envoy as draining. This applies to every route.

Passive outlier detection is configured too, but it cannot cause this alert: it may
eject at most 10% of the endpoints, and each service runs one replica. The cluster
name is the route — `httproute/<namespace>/<name>/rule/<n>`.

This is the end state [EdgeUpstreamUnhealthy](EdgeUpstreamUnhealthy.md) warns
about. That rule fires at the first ejection; this one fires when there is
nobody left. The `membership_total > 0` arm excludes a Service with no
endpoints at all — that is a service not deployed, not a service ejected.

## Impact

The route is probably failing, but check it: the policies do not set a panic
threshold, so Envoy uses its default of 50%. Below it Envoy ignores health and
still sends requests to the endpoints. If the pod is dead, clients get a 503. If
only `/health` is broken, requests can still succeed. If the route
is `checkout` or `cart`, shoppers cannot buy; if it is the SPA route, nobody can
load the storefront.

## Diagnosis

### PromQL

```promql
# Alert expr
sum by (envoy_cluster_name) (envoy_cluster_membership_healthy{job="envoy-gateway"}) == 0
and
sum by (envoy_cluster_name) (envoy_cluster_membership_total{job="envoy-gateway"}) > 0

# How many endpoints Envoy expects
sum by (envoy_cluster_name) (envoy_cluster_membership_total{job="envoy-gateway"})

# Is the active health check failing? No failures here points at pod readiness
rate(envoy_cluster_health_check_failure{job="envoy-gateway"}[5m])

# Does Envoy send traffic to unhealthy endpoints (panic mode)
rate(envoy_cluster_lb_healthy_panic{job="envoy-gateway"}[5m])

# The symptom clients see
edge_cluster:rq_5xx:rate5m
```

### kubectl / logs

```bash
# From envoy_cluster_name=httproute/<ns>/<route>/rule/<n>
NS="${NS:?set NS to the HTTPRoute namespace from the alert envoy_cluster_name}"; ROUTE="${ROUTE:?set ROUTE to the HTTPRoute name from the alert envoy_cluster_name}"
kubectl -n "$NS" get httproute "$ROUTE" -o jsonpath='{.spec.rules[*].backendRefs[*].name}'; echo
SVC="${SVC:?set SVC to the backend service from the HTTPRoute identified by envoy_cluster_name}"
kubectl -n "$NS" get endpointslice -l kubernetes.io/service-name="$SVC"
kubectl -n "$NS" get pods -l app.kubernetes.io/name="$SVC" -o wide
kubectl -n "$NS" logs -l app.kubernetes.io/name="$SVC" --tail=100
```

Two cases look identical in the metric. **Kubernetes agrees** (pods NotReady,
EndpointSlice empty of ready addresses): it is that service's incident and its
own alerts — `MicroserviceDown`, the CNPG rules, `KubePodCrashLooping` — say
why. **Kubernetes disagrees** (pods Ready, EndpointSlice populated): Envoy alone
took them out, which points at `/health` answering anything but 200, at
timeouts, or at a NetworkPolicy that lets the
kubelet probe in and the proxy not.

### Grafana

- **API Gateway → Envoy Clusters** — "Cluster membership", "Outlier ejected" and
  "Upstream Latency" per cluster.

## Mitigation

1. Pods NotReady: fix the service. The edge re-admits endpoints on its own once
   the health check passes; nothing to do at the gateway.
2. Pods Ready but unhealthy in Envoy: confirm that the health-check path in the
   route's `BackendTrafficPolicy` (`/health`) still exists on the service (a renamed
   path after a service release takes out a perfectly healthy fleet). Check for a
   NetworkPolicy change that blocks `envoy-gateway` → service.
3. If the process is stuck, `kubectl rollout restart` of the backend starts a new
   pod. Read the logs first, because the old pod takes them with it.
4. Do **not** remove `healthCheck` from the policy to
   silence the alert. That hides the fault and does not fix the backend.

## Escalation

Page — treat a route with zero healthy endpoints as down until a request proves
that it still serves.
If several clusters hit zero at once, the cause is shared: the health-check
NetworkPolicy, a node, or the controller pushing a bad cluster config (check
`EnvoyGatewayReconcileErrors`). Downgrade to the backend team's incident once
Kubernetes confirms the pods are the problem.

## Related

- [EdgeUpstreamUnhealthy](EdgeUpstreamUnhealthy.md) — the warning that precedes this.
- [Edge5xxRatio](Edge5xxRatio.md) — follows if the route carries enough traffic.
- [EdgeUpstreamTimeoutRatioHigh](EdgeUpstreamTimeoutRatioHigh.md) — a slow
  backend often times out before its health check fails.

```bash
git log --oneline -5 -- kubernetes/infra/configs/envoy-gateway/policies/
```
