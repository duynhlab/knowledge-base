---
type: runbook
severity: critical
category: errors
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/valkey/alerts.yaml`"
metrics: "`redis_rejected_connections_total`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Cache → Redis"
local_stack: "not alerted locally — compose runs Valkey as `cache` with no redis_exporter and no valkey alert rules"
---

# ValkeyRejectedConnections

## Meaning

Fires when **any** connections are rejected in 5 minutes
(`increase(redis_rejected_connections_total[5m]) > 0`, `for: 0m` — immediate).
The `maxclients` limit has been reached; Valkey is turning new clients away. The HelmRelease does not set `maxclients`, so the Valkey
default of 10000 applies.

## Impact

For the rejected clients the cache is effectively unavailable — their lookups
fail over to PostgreSQL, so product-service (the only client) sees extra DB
load and latency. Because the count only has to exceed zero, this fires on the
first rejection, before the impact is widespread.

## Diagnosis

### PromQL

```promql
increase(redis_rejected_connections_total[5m]) > 0
```

Confirm the connection count against the limit:

```promql
redis_connected_clients / redis_max_clients
```

### kubectl / logs

```bash
POD=$(kubectl get pod -n cache-system -l app.kubernetes.io/name=valkey -o name | head -1)
kubectl exec -n cache-system $POD -c valkey -- valkey-cli INFO clients
kubectl exec -n cache-system $POD -c valkey -- valkey-cli CLIENT LIST | wc -l
```

`valkey-cli` needs a connection too. At the limit it can get
`max number of clients reached`; try again.

## Mitigation

1. Raise the limit live to restore service while the root cause is found:
   `valkey-cli CONFIG SET maxclients <n>`. It needs no restart, and a restart loses
   it. The permanent setting is `extraConfig` in the HelmRelease in Git. That change
   replaces the pod and empties the cache.
2. Fix connection leaks — see
   [ValkeyHighClientConnections](ValkeyHighClientConnections.md).
3. Check whether a burst of new pod replicas (a deploy or a manual scale-up)
   overwhelmed the connection limit.

## Escalation

Incident if rejections continue or product latency alerts
(`MicroserviceHighLatency*`) co-fire; a single transient rejection during a
deploy burst can stay a ticket with a leak follow-up. Do **not** restart
Valkey to clear connections — the reconnect stampede plus a cold cache makes
the rejection storm worse.

## Related

- [ValkeyHighClientConnections](ValkeyHighClientConnections.md) — the warning
  stage; usually fires first and names the leaking client.
- Cache-miss impact lands on product latency (`MicroserviceHighLatency*`).
