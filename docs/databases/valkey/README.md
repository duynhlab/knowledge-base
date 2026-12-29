---
type: explanation
summary: "A single Valkey node in cache-system backs the product service's cache for catalog reads."
verified: "2026-12-29 homelab@195d426b"
---

# Caching with Valkey

The platform cache tier is a **single-node Valkey** instance (`cache-system` namespace) backing product-service Cache-Aside on db `0`. This page covers **platform** deployment, eviction theory, observability, and on-call troubleshooting, not Go handler code. App-side patterns (Cache-Aside, stampede lock, keys, env) are normative in [Application caching](application-caching.md): service authors implement caching in their repo per that page.

## Why it exists

### Valkey reads for the product catalog

Valkey backs read-heavy catalog caching for product-service. Reads through the
cache are **fail-open** (degrade to PostgreSQL); a Valkey outage affects latency,
not availability, for product paths.

Nothing at the edge uses Valkey. Edge rate limiting is an **in-process token
bucket** on the gateway itself (`BackendTrafficPolicy`, `rateLimit.type: Local`).
No shared counter store exists, so the edge has no failure mode tied to this
instance, and Valkey is never on the gateway request path. The reasoning is
recorded in [ADR-045](../../decisions/adr/ADR-045-local-first-edge-rate-limiting/).

## How it works

### Key eviction policy

#### How memory limits trigger eviction

Key eviction policy determines how Valkey behaves when memory use reaches `maxmemory`. With no `maxmemory` set there is no limit, and no policy ever acts. By default, Valkey uses `noeviction` policy, which rejects write operations when memory is full. For caching use cases, this is **not recommended** as it prevents new cache entries from being stored.

**Why eviction policy matters:**

- **Memory Management**: Prevents OOM (Out of Memory) errors by evicting old keys
- **Cache Performance**: Ensures cache can accept new entries even when memory is full
- **Predictable Behavior**: Explicit policy ensures consistent cache behavior under memory pressure

#### Eviction policies

Valkey supports the following `maxmemory-policy` options:

| Policy | Description | Use Case |
|--------|-------------|----------|
| **noeviction** | Rejects writes when memory full, reads continue | Not recommended for cache (default) |
| **allkeys-lru** | Evicts least recently used keys from entire dataset | **Recommended for cache**: keeps recently accessed data |
| **allkeys-lfu** | Evicts least frequently used keys from entire dataset | Good for cache with access frequency patterns |
| **allkeys-random** | Randomly evicts any keys | Rarely used, unpredictable |
| **volatile-lru** | Evicts LRU keys that have TTL set | Only evicts keys with expiration |
| **volatile-lfu** | Evicts LFU keys that have TTL set | Only evicts keys with expiration |
| **volatile-random** | Randomly evicts keys with TTL | Only evicts keys with expiration |
| **volatile-ttl** | Evicts keys with shortest remaining TTL | Prioritizes expiring keys first |

A quick way to choose: pick the **scope** (any key vs only keys that carry a TTL),
then the **signal** used to decide what to drop (recency / frequency / age / random):

```mermaid
flowchart TD
    Q1{"Evict any key, or only keys with a TTL?"}
    Q1 -->|"any key (a pure cache)"| AK["allkeys-*"]
    Q1 -->|"only TTL'd keys"| VOL["volatile-*"]
    AK --> S{"By which signal?"}
    VOL --> S
    S -->|recency| LRU["…-lru — drop least recently used"]
    S -->|frequency| LFU["…-lfu — drop least frequently used"]
    S -->|"age / soonest to expire"| AGE["volatile-ttl — drop nearest expiry"]
    S -->|"none / cheapest"| RND["…-random — drop a random key"]
```

#### Policy comparison

**All-keys vs volatile:**

- **All-keys policies** (`allkeys-*`): Can evict **any** key, regardless of TTL
- **Volatile policies** (`volatile-*`): Only evict keys **with TTL set**
  - If no keys have TTL, volatile policies behave like `noeviction`

**LRU vs LFU:**

- **LRU (Least Recently Used)**: Evicts keys that haven't been accessed recently
  - Good for: Recent access patterns, time-based popularity
- **LFU (Least Frequently Used)**: Evicts keys with lowest access frequency
  - Good for: Access frequency patterns, hot/cold data separation

#### Deployed policy: `allkeys-lru`

**Rationale:**

- All product cache keys have TTL (list: 5m, detail: 10m, lock: 5s)
- Can evict any key when memory is full (not limited to TTL keys)
- LRU keeps recently accessed products in cache

**Tradeoff:** `allkeys-lru` is *approximate*: Valkey samples a handful of keys
instead of tracking a true global LRU, and it is **not** frequency-aware, so a burst
of one-off reads can evict a genuinely hot key. It also assumes the working set fits
under `maxmemory`; if it doesn't, you get constant eviction churn (watch the
`ValkeyHighEvictionRate` alert). `allkeys-lfu` buys frequency-awareness at a small
per-key bookkeeping cost.

Configured in Helm: `extraConfig` sets `maxmemory 48mb` and
`maxmemory-policy allkeys-lru` in the HelmRelease (`helmrelease.yaml`).

**Note:** `maxmemory` counts data, not the memory lost to fragmentation, so the
container limit must be well above it. Under a load of mixed value sizes
(2026-12-29, Valkey 9.2.2 in a container, not on Kind) the process reached 113 to
124 Mi with `maxmemory 48mb`. It survived every run under a 128Mi limit. Under 64Mi
it was OOM-killed at 48, 32 and 24 mb. Keep the limit at 2.5 times `maxmemory` or
more. If Valkey is killed anyway, it restarts empty and reads fail open.

### One consumer, one database

| Consumer | DB index | Purpose | Failure mode |
|---|---|---|---|
| product-service cache-aside | `0` | product/list cache | fail-open → DB |

The instance has exactly one client, which simplifies the eviction story:
`allkeys-lru` could only ever evict cache entries and short-lived locks, and evicting a cache entry
costs one PostgreSQL read. There is no second keyspace whose entries carry
different semantics, so no consumer can be hurt by another's memory pressure.
Adding a future consumer means re-answering that question: isolate it on its
own DB index, and check whether the whole-instance eviction policy is still
safe for both.

### Distributed cache (concept and current state)

**Note:** Current state: a **single-node** Valkey (`cache-system` namespace, no
replication, no persistence). Everything below is **concept + the scale-up path**
if it ever outgrows one node. It is **not deployed today**.

A **distributed cache** spreads entries across several nodes so capacity and
throughput scale past one box, and one node failing doesn't drop the whole cache:

- **Partitioning (sharding)**: keys split across nodes; **consistent hashing** maps
  each key to a node so adding/removing a node re-homes only a small slice of keys,
  not the whole keyspace.
- **Replication**: each shard has replica(s) for availability and read scaling.
- **Hot keys**: one very popular key can overload its shard; mitigate with a small
  client/local cache for that key, or by splitting it.
- **Write strategy**: *Cache-Aside* (what we use: the app reads the cache and loads
  the DB on a miss) vs *read-through / write-through* (the cache sits inline and
  loads/persists for you) vs *write-behind* (async flush: fastest writes, weakest
  durability).

```mermaid
flowchart LR
    App["services"] -->|"key → consistent hash"| Ring{"hash ring"}
    Ring --> A[("shard A<br/>+ replica")]
    Ring --> B[("shard B<br/>+ replica")]
    Ring --> C[("shard C<br/>+ replica")]
```

**Scale-up path here** (only if one node is genuinely the bottleneck): Valkey
**primary + replica** (read scaling + failover) → **Valkey Cluster** (sharded,
consistent hashing). The Cache-Aside code is unchanged: the client just points at
a cluster endpoint. **Tradeoff:** more nodes buy capacity and availability but add
cross-node consistency, rebalancing, and operational cost; not worth it until a
single node can't keep up (reads here already fail-open to PostgreSQL, so an outage
degrades rather than breaks).

## Observability

Valkey metrics are scraped via the chart's **ServiceMonitor** (redis_exporter):

- `redis_commands_processed_total`: Total commands processed
- `redis_connected_clients`: Number of connected clients
- `redis_memory_used_bytes`: Memory usage
- `redis_keyspace_hits_total`: Cache hits
- `redis_keyspace_misses_total`: Cache misses

Recording rules: `recording-rules.yaml`
(`valkey:memory:usage_ratio`, `valkey:keyspace:hit_ratio5m`, `valkey:evictions:rate5m`, …).
`valkey:memory:usage_ratio` divides by `maxmemory` (48 MB), not by the container limit.

**Cache hit rate (instance-wide):**

```promql
rate(redis_keyspace_hits_total[5m]) /
(rate(redis_keyspace_hits_total[5m]) + rate(redis_keyspace_misses_total[5m]))
```

App-side counter (`product_cache_gets_total`) and span attributes (`cache.hit`, …): [Application caching § Observability](application-caching.md#observability-app-instrumentation).

## Operations and troubleshooting

### Cache not working

1. **Check Valkey deployment:**
   ```bash
   kubectl get pods -n cache-system | grep valkey
   kubectl logs -n cache-system deployment/valkey
   ```

2. **Check Product service logs:**
   ```bash
   kubectl logs -n product deployment/product | grep -i cache
   ```

3. **Verify configuration:**
   ```bash
   kubectl get deployment product -n product -o yaml | grep CACHE
   ```

4. **Test connection manually:**
   ```bash
   kubectl port-forward -n cache-system svc/valkey 6379:6379
   redis-cli -h 127.0.0.1 -p 6379 ping
   ```

5. **Restart product-service if Valkey was down when it started.** The service
   pings Valkey once at startup. If that fails, it logs
   `Failed to initialize cache client, continuing without cache` and stays
   uncached until its next restart.

### Cache always misses

- Check TTL configuration (too short TTL causes frequent misses)
- Verify cache keys are being generated correctly. See [Application caching § Cache key structure](application-caching.md#cache-key-structure)
- Check for cache invalidation happening too frequently

### Cache stale data

- Verify cache invalidation on writes: every protected catalog write invalidates the list cache, and a product update, publish, archive or restore also invalidates that product's detail key, and a category rename clears every detail key ([invalidation table](application-caching.md#protected-catalog-writes-invalidation))
- Check TTL values (too long TTL causes stale data)
- Cross-service staleness: no invalidation hook today. Stock is not affected: it is read live from inventory-service and never cached here. See [RFC-0004](../../decisions/rfc/RFC-0004/)

### Performance issues

- Monitor Valkey memory usage: `redis_memory_used_bytes`
- Check cache hit rate (the target in [RFC-0004](../../decisions/rfc/RFC-0004/) is > 80% for read-heavy endpoints; `ValkeyHighMissRatio` alerts at 50% misses)
- Monitor cache operation latency in traces

### Live debugging and verification

**1. Verify connectivity from app to cache**

```bash
kubectl exec -n product -it deploy/product -- nc -zv valkey.cache-system.svc.cluster.local 6379
# Expected: valkey.cache-system.svc.cluster.local (10.96.x.x:6379) open
```

**2. Trigger cache population**

```bash
curl -sS https://gateway.duynh.me/product/v1/public/products | jq '.items[0:2]'
curl -sS https://gateway.duynh.me/product/v1/public/products/1 | jq
```

**3. Inspect cache keys**

```bash
kubectl exec -n cache-system deploy/valkey -c valkey -- valkey-cli --scan --pattern "product:*"
```

**4. Check cache values**

```bash
kubectl exec -n cache-system deploy/valkey -c valkey -- valkey-cli GET "product:1"
```

## On this platform

| Object | File |
|------|----------|
| HelmRelease | [`kubernetes/infra/controllers/caching/valkey/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/caching/valkey/helmrelease.yaml) |
| Flux Kustomization (depends on `monitoring-local` for ServiceMonitor CRD) | [`kubernetes/clusters/local/caching.yaml`](repo:homelab/kubernetes/clusters/local/caching.yaml) |
| HelmRepository | [`kubernetes/clusters/local/sources/helm/valkey.yaml`](repo:homelab/kubernetes/clusters/local/sources/helm/valkey.yaml) |
| Recording rules | [`kubernetes/infra/configs/observability/metrics/prometheusrules/valkey/recording-rules.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/valkey/recording-rules.yaml) |

### Platform deployment

| Attribute | Value |
|-----------|-------|
| Backend | Valkey (Redis-compatible), official Helm chart `1.1.1` (app Valkey 9.2.2) |
| Namespace | `cache-system` |
| Topology | Single node: no replication, no persistence (local dev) |
| Eviction | `maxmemory-policy allkeys-lru` with `maxmemory 48mb` (Helm `extraConfig`) |
| Metrics | redis_exporter via chart `ServiceMonitor` |
| Service DNS | `valkey.cache-system.svc.cluster.local:6379` |
| Auth / persistence | Disabled in local dev (`auth.enabled: false`, `persistence.enabled: false`) |
| Resources | requests `20m`/`32Mi`, memory limit `128Mi`, no CPU limit |
| App contract | [Application caching](application-caching.md): Cache-Aside, keys, fail-open |
| Cross-service rules | [RFC-0004](../../decisions/rfc/RFC-0004/) (provisional) |

```mermaid
flowchart LR
    PROD["product-service<br/>db 0 cache-aside"] --> VALKEY["Valkey :6379<br/>cache-system"]
    VALKEY --> SM["ServiceMonitor<br/>redis_exporter"]
    SM --> VM["VictoriaMetrics<br/>via VMAgent scrape"]
    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    class PROD service;
    class VALKEY data;
    class SM metric;
    class VM platform;
```

## Limits

### Roadmap gaps

Prioritized platform and contract gaps. [RFC-0004](../../decisions/rfc/RFC-0004/) owns the cross-service rules and tracks the
design of the negative-caching, stampede and cross-service items; this table states only what is missing.
Each item names an enhancement that is missing today; the second column gives its priority, then why and notes.

| Item | Limit |
|-------------|-------------|
| **Saturation alerts on a full cache** | A full LRU cache sits near `maxmemory` by design, so the memory-saturation alerts would stay on. Nobody has measured how much of the 48 MB the demo catalog uses. |
| **Negative caching** | Priority: High. Short-TTL entries for not-found ids to stop penetration under id-scanning. |
| **Stronger stampede under slow DB** | Priority: High. In-process `singleflight` (or a larger waiter budget) when the DB itself is slow. |
| **Uncancellable lock release** | Priority: Medium. Release stampede lock on `context.WithoutCancel` when client disconnects mid-fetch. |
| **Cross-service invalidation** | Priority: Contingent. No service other than product-service writes data that the cache holds; if one does, it needs a cache-bust: [RFC-0004](../../decisions/rfc/RFC-0004/). |
| **App-level cache metrics** | Priority: Medium. `product_cache_gets_total` counts hits, misses and errors; no counter covers invalidation. |
| **Valkey HA** | Priority: Low. Cluster/replica for capacity under load; reads already fail-open for availability. |

## Related

### On this site

- [Application caching](application-caching.md): normative app contract
- [RFC-0004](../../decisions/rfc/RFC-0004/): cross-service caching and invalidation
- [ADR-045](../../decisions/adr/ADR-045-local-first-edge-rate-limiting/): why nothing at the edge uses Valkey

### External references

- [Valkey Documentation](https://valkey.io/)
- [Valkey Helm chart](https://valkey.io/valkey-helm/)
