---
type: explanation
summary: "Services using Valkey follow shared rules for cache keys, cache misses, stampede prevention and fallback on failure."
verified: "2026-12-28 homelab@958176b6"
---

# Application caching

Cache-Aside (read-through), fail-open contract for services that adopt Valkey: layer placement, stampede locking, key conventions, env vars, fail-open semantics, and invalidation boundaries. **Reference implementation:** product-service (catalog reads only). **Platform ops** (Valkey Helm, eviction policy, metrics, troubleshooting) live in [Caching (platform)](README.md), and cross-service rules and roadmap in [RFC-0004](../../decisions/rfc/RFC-0004/) (provisional).

## How it works

Valkey caching is integrated into the Product service to improve performance for read-heavy endpoints. The implementation follows the **Cache-Aside pattern** and includes **Stampede Prevention** (Distributed Locking) for hot keys, a pattern common in high-traffic read-scaling architectures.

### Architecture integration

The cache **abstraction** lives in the **Core Layer** (`internal/core/cache/`), following the same pattern as repository interfaces; the **cache-aside orchestration** of the reads (deciding when to read and populate) lives in the **Logic Layer**. The protected write handlers in the **Web Layer** call the invalidation:

```mermaid
flowchart TD
    Frontend["FRONTEND (React SPA)"]
    
    subgraph WebLayer["WEB LAYER (internal/web/v1/)"]
        WebHandler["handler.go<br/>HTTP handlers"]
    end
    
    subgraph LogicLayer["LOGIC LAYER (internal/logic/v1/)"]
        LogicService["service.go<br/>Service Logic"]
    end
    
    subgraph CoreLayer["CORE LAYER (internal/core/)"]
        ProductCache["cache/product_cache.go<br/>ProductCache wrapper<br/>(Implements Stampede Prevention)"]
        CacheClient["cache/cache.go<br/>CacheClient interface"]
        ValkeyClient["cache/valkey_client.go<br/>ValkeyCacheClient implementation"]
        RepoInterface["domain/repository.go<br/>ProductRepository interface"]
        RepoImpl["repository/postgres_product_repository.go<br/>PostgreSQL implementation"]
    end
    
    Valkey["Valkey Cache<br/>Kubernetes Service"]
    PostgreSQL["PostgreSQL Database"]
    
    Frontend -->|"GET /product/v1/public/products/:id"| WebHandler
    WebHandler -->|"Function call"| LogicService
    LogicService -->|"GetProductOrSet"| ProductCache
    ProductCache -->|"1. Check cache"| CacheClient
    CacheClient -->|"Redis protocol"| Valkey
    ProductCache -.->|"2. Cache Miss?<br/>Acquire Lock (SETNX)"| CacheClient
    ProductCache -.->|"3. If Lock Acquired:<br/>Fetch Data"| RepoInterface
    RepoInterface -->|"FindByID"| RepoImpl
    RepoImpl -->|"SQL queries"| PostgreSQL
    ProductCache -.->|"4. Set Cache &<br/>Release Lock"| CacheClient
    ProductCache -->|"Return Data"| LogicService
    LogicService -->|"Return"| WebHandler
    WebHandler -->|"JSON response"| Frontend
```

#### Layer responsibilities

- **Web Layer**: Handles HTTP requests/responses. The protected catalog handlers (`protected.go`) also invalidate the cache after a write
- **Logic Layer**: Implements Cache-Aside pattern
  - Check cache first via `ProductCache` interface
  - If cache hit → return cached data immediately
  - If cache miss → query repository → write cache → return data
- **Core Layer**: 
  - `cache/cache.go`: `CacheClient` interface (abstraction over cache implementation)
  - `cache/valkey_client.go`: `ValkeyCacheClient` implementation (Redis-compatible)
  - `cache/product_cache.go`: `ProductCache` wrapper with key generation and JSON serialization

### Cache stampede prevention

**Note:** This advanced pattern is common in high-traffic PostgreSQL read-scaling architectures.

#### The problem: thundering herd

In a standard Cache-Aside pattern, a race condition occurs when a "hot" cache key expires:

1. **Cache Miss**: Key expires for a popular item (e.g., "iPhone 16").
2. **Concurrent Requests**: 1,000 users request this item simultaneously.
3. **DB Overload**: All 1,000 requests see a cache miss and trigger 1,000 database queries at the exact same moment.
4. **Impact**: Database CPU spikes, latency increases, potential outage.

#### The solution: distributed locking

We implement a **Locking Mechanism** (using Redis `SETNX`) to ensure only **one** process refreshes the cache.

1. **Request A** encounters cache miss.
2. **Request A** acquires a lock (`lock:product:123`) with a short TTL (5s). The lock value is a **per-acquisition random token**.
   - **Success**: Request A queries DB → updates cache → **releases the lock with a compare-and-delete** (a Lua script that deletes the key only if its value still equals A's token).
3. **Request B...Z** encounter cache miss.
4. **Request B...Z** try to acquire lock.
   - **Fail**: Lock already likely held by Request A.
   - **Wait**: They sleep 50ms and retry the cache check, for up to **500ms total**.
   - **Result**: They eventually read the fresh data put in cache by Request A.

**Benefit**: DB load = 1 query (instead of 1,000) on the happy path.

**Why a token + compare-and-delete?** A plain `DEL` would let a slow request
(whose 5s lock TTL already expired and was re-acquired by another worker) delete
*someone else's* lock. The token-scoped release guarantees a worker only releases
the lock it still owns.

**Caveat (slow DB):** waiters give up after **500ms** and fall back to the DB to
stay available. If the DB fetch itself exceeds 500ms (the exact "slow DB" case),
multiple waiters fall through and query the DB. The lock bounds the herd on the
*happy path*, not under a pathologically slow DB; raising the waiter budget trades
availability for stronger herd protection.

### Cache-aside pattern flow

The product service mounts caching only on **read** endpoints below. Routes are defined in `cmd/main.go` of `product-service`:

| Method | Path | Audience | Caching |
|---|---|---|---|
| `GET` | `/product/v1/public/products` | public | list cache (`product:list:…`) |
| `GET` | `/product/v1/public/products/:id` | public | detail cache (`product:{id}`) + stampede lock |
| `GET` | `/product/v1/public/products/:id/details` | public | reuses detail cache (aggregates reviews, related products and availability) |

#### `GET /product/v1/public/products`: list products

1. **Logic Layer** calls `productCache.GetProductList(ctx, filters)`.
2. **Cache hit** → return cached products and total count immediately.
3. **Cache miss** →
   - Call `productRepo.FindAll(ctx, filters)` and `productRepo.Count(ctx, filters)`.
   - Query PostgreSQL.
   - Write result back via `productCache.SetProductList(ctx, filters, products, total)`.
   - Return data.

#### `GET /product/v1/public/products/:id`: single product

1. **Logic Layer** calls `productCache.GetProductOrSet(ctx, id, fetchFunc)`.
2. **ProductCache** checks cache:
   - **Hit**: return cached product immediately.
   - **Miss**: try to acquire distributed lock (`lock:product:{id}`, TTL 5s).
3. **Locking logic**:
   - **Acquired**: call `fetchFunc` (DB query), `SET product:{id}` (TTL `CACHE_TTL_PRODUCT_DETAIL`, default 10m **plus ≤10% jitter**), release the lock via token-scoped compare-and-delete, return data.
   - **Busy**: spin every 50ms (re-checking cache) up to 500ms; on timeout fall back to `fetchFunc` to keep the request available.
   - **Fail-open**: if Valkey itself errors (the `GET` or the lock `SETNX`), the read degrades straight to `fetchFunc` (DB) instead of returning an error. See [Resilience & failure modes](#resilience--failure-modes).

##### Workflow (sequence)

The full single-product read path (cache hit, stampede-locked miss, waiter spin, and fail-open):

```mermaid
sequenceDiagram
    autonumber
    participant C as Logic layer
    participant PC as ProductCache
    participant V as Valkey
    participant DB as PostgreSQL

    C->>PC: GetProductOrSet(id, fetchFunc)
    PC->>V: GET product:{id}

    alt Cache hit
        V-->>PC: product JSON
        PC-->>C: product
    else Cache miss OR Valkey error (fail-open)
        Note over PC,V: a Valkey error here is treated as a miss
        PC->>V: SETNX lock:product:{id} = token (TTL 5s)

        alt Lock acquired (owner)
            V-->>PC: OK
            PC->>DB: fetchFunc()  (FindByID)
            DB-->>PC: product
            PC->>V: SET product:{id} (TTL 10m + ≤10% jitter)
            PC->>V: DeleteIfEqual lock = token (Lua compare-and-delete)
            PC-->>C: product
        else Lock busy (waiter)
            V-->>PC: not set
            loop every 50ms, up to 500ms
                PC->>V: GET product:{id}
                V-->>PC: hit → return product
            end
            Note over PC,DB: on timeout → fetchFunc() (DB fallback, stays available)
            PC-->>C: product
        end
    end
```

The same read on the deployed platform, for the branch where this request
misses and wins the lock: every hop from the browser through the gateway to
Valkey, PgDog and product-db, grouped by tier and by phase. The Mermaid above
keeps the branches; this view adds where each participant runs.

[![Sequence of a product read that misses Valkey and wins the stampede lock: browser, Envoy Gateway, product-service, Valkey, PgDog and product-db, in five phases](../../services/diagrams/product-cache-miss.svg)](../../services/diagrams/product-cache-miss.svg)
Source: [`api/product-cache-miss.drawio`](../../services/diagrams/product-cache-miss.drawio) · [PNG](../../services/diagrams/img/product-cache-miss.png)

#### `GET /product/v1/public/products/:id/details`: aggregation

Reuses the same single-product cache path (calls `ProductService.GetProduct` internally) and then adds related products from PostgreSQL, reviews from the review service and availability from inventory-service. The product portion benefits from the detail cache and stampede lock; the other parts are not cached at this layer.

#### Protected catalog writes: invalidation

The Backoffice writes under `/product/v1/protected/` are the only writers of the
catalog. The internal `POST /product/v1/internal/products` they replaced was
retired with RFC-0023 slice B (ADR-047). Invalidation is best-effort: the write
is already committed, so a failed delete never fails the response, and a stale
entry expires on its own TTL.

| Write | Invalidates |
|-------|-------------|
| Create a product (lands `DRAFT`) | the list cache |
| Update, publish, archive or restore a product | that product's detail key and the list cache |
| Update a category | the list cache |
| Create a category | nothing: no cached product refers to it yet |

A cached product carries its category name, and a category rename does not
invalidate detail keys. `product:{id}` can therefore return the old name until its
TTL expires.

## Resilience & failure modes

The cache is a **performance optimization, not a system of record**. Both read paths
**fail open**: any Valkey error (connection refused, timeout) is treated as a cache miss
and the read is served from PostgreSQL. A cache outage degrades latency, never availability.
If Valkey does not answer when the service starts, the service runs without a cache until
its next restart.

| Concern | Behavior / bound |
|---|---|
| **Valkey outage** | List and detail reads fall back to the DB (fail-open). No 5xx from a dead cache. |
| **Lock-store outage** | `SETNX` error → skip the lock, read straight from the DB. |
| **Slow DB (> 500ms waiter budget)** | Waiters fall back to the DB; the single-flight guarantee is best-effort under a slow DB (see the Stampede caveat). |
| **Lock held by a crashed owner** | Auto-released by the 5s lock TTL; release is token-scoped compare-and-delete. |
| **TTL jitter** | List/detail TTLs carry ≤10% random jitter so keys created together don't expire in a synchronized wave. |

### Cache-aside write race (bounded-stale)

Every protected write invalidates *after* the DB write. A concurrent `ListProducts`
that read the DB *before* the write committed can still write its (pre-write) result back
*after* the invalidation, re-populating a stale list entry. This is the well-known cache-aside
read-populate-vs-invalidate race. It is **bounded by `CACHE_TTL_PRODUCT_LIST` (5m)**: the stale
entry self-heals on expiry. Likewise the `SCAN`-based `InvalidateProductList` is not atomic and
can miss a list key created mid-scan; the same 5m bound applies. The detail key has the same
race on update, publish, archive and restore, bounded by `CACHE_TTL_PRODUCT_DETAIL` (10m). Each
bound grows by the jitter of up to 10%. Do not rely on either cache for read-your-write
consistency. Checkout does not: its price read goes straight to the database.

## Cache ownership & invalidation boundary

**product-service is the sole owner of the product cache.** Two rules hold today and
must stay true, or the cache goes stale:

1. **Every write path invalidates what it changes.** Products are mutable: the Backoffice
   updates, publishes, archives and restores them, and those handlers call
   `InvalidateProduct(ctx, id)` and `InvalidateProductList`. **A new write path must do the
   same**, or the detail cache serves stale data for up to `CACHE_TTL_PRODUCT_DETAIL` (10m).
2. **No other service writes product rows the cache reflects.** The `product-db` cluster is shared
   by product, cart, order, payment, checkout and inventory; if another service
   mutates product data directly, product-service has **no invalidation hook** and serves stale
   detail data bounded by the 10m TTL. Stock does not cross this boundary: inventory-service owns
   it, and cached products carry no stock. If another service ever needs to change product data,
   route the mutation through product-service or publish an invalidation event. This is a
   deliberate, documented boundary. A cross-service cache-bust is proposed in
   [RFC-0004](../../decisions/rfc/RFC-0004/) (not implemented).

## Cache key structure

### Single product

```text
product:{id}
```

Example: `product:123`

### Product list

```text
product:list:{sha256 of the normalized filter tuple}
```

Example: `product:list:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08`

The key is the **SHA-256 of the normalized `{category, search, sortBy, order, page, limit}`
tuple** (joined by an unambiguous delimiter), **not** a concatenation of the raw values.
Hashing removes a collision class: a free-text `search` containing the old `:` separator
(e.g. `search="a:b"`) would otherwise alias onto a different filter combination and serve the
wrong result set. The `product:list:` prefix is preserved so the `product:list:*` invalidation
SCAN still matches every variant.

**Normalized components** (defaults applied before hashing):

- `category`: "all" if empty
- `search`: "none" if empty
- `sortBy`: "created_at" default
- `order`: "asc"/"desc", "desc" default
- `page`: 1 default
- `limit`: 20 default

## Configuration

### Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `CACHE_ENABLED` | `true` | Enable/disable caching |
| `CACHE_HOST` | `valkey.cache-system.svc.cluster.local` | Valkey service hostname |
| `CACHE_PORT` | `6379` | Valkey service port |
| `CACHE_PASSWORD` | `` | Valkey password (empty for local dev) |
| `CACHE_DB` | `0` | Valkey database number |
| `CACHE_TTL_PRODUCT_LIST` | `5m` | TTL for product list cache |
| `CACHE_TTL_PRODUCT_DETAIL` | `10m` | TTL for single product cache |

**Note:** Each cached key's TTL gets a small random **jitter (≤10%)** on write so that keys created
together (e.g. a warm-up burst) don't all expire in the same instant and trigger a
synchronized refresh wave.

### Configuration structure

```go
type CacheConfig struct {
    Enabled          bool          // Enable caching
    Host             string        // Cache host
    Port             string        // Cache port
    Password         string        // Cache password (optional)
    DB               int           // Cache database number
    TTLProductList   time.Duration // TTL for product list (default: 5m)
    TTLProductDetail time.Duration // TTL for single product (default: 10m)
}
```

## Observability (app instrumentation)

The counter `product.cache.gets` (stored as `product_cache_gets_total`) counts every
cache read by `result`: `hit`, `miss` or `error`. It covers the list and the detail cache.

List reads also set attributes on the `product.list` span. The detail span `product.get`
does not carry them:

- `cache.hit`: Boolean attribute indicating cache hit/miss
- `cache.error`: Boolean attribute indicating cache operation errors
- `cache.write_error`: Boolean attribute indicating cache write failures

The protected handlers ignore an invalidation error and record nothing themselves. A failed
invalidation shows only on the Valkey client's own command span and metrics.

**Example trace:**

```text
product.list (Logic Layer)
  ├─ cache.hit: false
  ├─ products.count: 20
  └─ products.total: 150
```

Server-side Valkey metrics and hit-rate queries: [Caching (platform) § Observability](README.md#observability).

## On this platform

The reference implementation is product-service.

| Object | File |
|---|---|
| Routes that mount caching | `cmd/main.go` of [`product-service`](https://github.com/duynhlab/product-service) |
| Cache abstraction (Core Layer) | `internal/core/cache/` of `product-service` |

## Limits

| Item | Limit |
|---|---|
| **Negative caching** | **Not implemented**: repeated reads of a non-existent id always reach the DB (cache penetration). Acceptable today; revisit if hostile id-scanning appears. |
| Category rename | Detail keys keep the old category name until their TTL expires |
| Failed invalidation | Ignored by the handler; the TTL is the only bound |
| Cross-service cache-bust | Proposed in [RFC-0004](../../decisions/rfc/RFC-0004/) (not implemented). |

## Related

### On this site

- [Caching (platform)](README.md): Valkey deployment, eviction, ops
- [RFC-0004](../../decisions/rfc/RFC-0004/): cross-service caching contract (provisional)
- [product.md](../../services/api/product.md): product-specific cache policy summary
- [Application observability](../../observability/instrumentation/README.md): tracing middleware
- [3-Layer Architecture](../../services/communication.md#inside-each-service)

### External references

- [Redis Go Client](https://github.com/redis/go-redis)
- [Cache-Aside Pattern](https://docs.aws.amazon.com/AmazonElastiCache/latest/red-ug/Strategies.html)
