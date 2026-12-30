---
type: runbook
severity: critical
category: saturation
source: "`kubernetes/infra/configs/observability/metrics/prometheusrules/valkey/alerts.yaml`"
metrics: "`redis_memory_used_bytes`, `redis_memory_max_bytes`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Cache → Redis"
local_stack: "not alerted locally — compose runs Valkey as `cache` with no redis_exporter and no valkey alert rules"
---

# ValkeyMemorySaturationCritical

## Meaning

Fires when memory usage exceeds **95% of maxmemory** for **2 minutes**
(`redis_memory_used_bytes / redis_memory_max_bytes > 0.95`, only where
`redis_memory_max_bytes > 0`) — the escalation of
[ValkeyMemorySaturation](ValkeyMemorySaturation.md). Evictions start when memory
reaches `maxmemory`.

With `allkeys-lru`, a full cache normally stays close to `maxmemory`. The eviction
rate and the product latency tell you if it is a problem.

**Note:** `redis_memory_max_bytes` is `maxmemory` (48 MB), not the 128Mi container limit. See [Caching with Valkey](../../databases/valkey/README.md).

## Impact

At 95% mass evictions are imminent or underway: cache hit-rate collapse
followed by a DB load spike as product-service (the only client) falls
through to PostgreSQL. The policy is `allkeys-lru`, so writes evict old keys
instead of failing.

## Diagnosis

### PromQL

```promql
redis_memory_used_bytes / redis_memory_max_bytes > 0.95
and redis_memory_max_bytes > 0
```

Same drill-downs as [ValkeyMemorySaturation](ValkeyMemorySaturation.md):

```promql
redis_memory_used_bytes / redis_memory_max_bytes

rate(redis_evicted_keys_total[5m])
```

### kubectl / logs

```bash
POD=$(kubectl get pod -n cache-system -l app.kubernetes.io/name=valkey -o name | head -1)
kubectl exec -n cache-system $POD -c valkey -- valkey-cli INFO memory
```

## Mitigation

1. If the eviction rate is low and product latency is normal, do not act during
   the incident. Plan a larger cache.
2. Raise `maxmemory` in `extraConfig` of the Valkey HelmRelease, in Git.
   Raise the container memory limit with it, to at least 2.5 times `maxmemory`.
   **This change replaces the pod and empties the cache**, so do it when
   PostgreSQL has room for the extra load. Do not use a live
   `CONFIG SET maxmemory` instead: the 128Mi limit has no room for it.
3. Or flush low-value key patterns (targeted `DEL`/`UNLINK`, never a blanket
   flush).
4. Verify the eviction policy with `valkey-cli CONFIG GET maxmemory-policy`.

## Escalation

Incident if product latency alerts (`MicroserviceHighLatency*`) or
[ValkeyHighEvictionRate](ValkeyHighEvictionRate.md) co-fire; otherwise an
urgent ticket — the fail-open design buys time but not much. Do **not**
restart the pod to "clear memory": you lose the entire working set and start
cold at the moment DB load is already elevated.

## Related

- [ValkeyMemorySaturation](ValkeyMemorySaturation.md) — the 90% warning stage.
- [ValkeyHighEvictionRate](ValkeyHighEvictionRate.md) — confirms evictions are
  active.
- Cache-miss impact lands on product latency (`MicroserviceHighLatency*`).
