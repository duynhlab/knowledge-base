---
type: reference
summary: "Look up which component owns each feature or fact, where composite features draw their boundaries, and which gaps span services."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Microservices catalog

This page is the platform-wide map of feature and data authority, composite-feature boundaries, and current cross-service gaps. It is a living ownership reference for the deployed platform, for anyone who asks which component owns a feature or a fact. It leaves out shared protocol rules, route payloads, deployment wiring and exact call edges, which are in the [shared API guide](./communication.md), the [service contracts](./contracts.md#service-contracts) and the [workflow registry](../workflows/registry.md).

## Conventions

This catalog is authoritative for one question: which component owns this feature or fact? A serving service owns its contract even when another service or a browser composes the result. The API tables in a service repository's README are implementation hints. When they disagree with `docs/services/`, this documentation wins and the mismatch is drift to fix.

The area hub is [Services & APIs](./README.md). No design record covers this page.

`Condition` in the [known gaps](#known-gaps-and-ongoing-work) table describes risk or lifecycle. It is deliberately not the capability availability vocabulary that the capability tables of the service contracts use.

## Document boundary

| Question | Canonical owner |
|----------|-----------------|
| Shared URL, audience, auth, errors, gRPC, topology, call graph, and user journeys | [Shared API guide](./communication.md) |
| One service's routes, RPCs, payloads, runtime modes, deployment, and detailed gaps | Its [service contract](./contracts.md#service-contracts) |
| Feature and data authority across the platform | [Feature ownership](#feature-ownership) below |
| Temporal workflow owner, task queue, participants, and lifecycle | [Workflow registry](../workflows/registry.md) and [Temporal workflows](../workflows/temporal.md) |
| Deployment and CI status across services | [Service contracts](./contracts.md#platform-rollup), the platform rollup |
| Current cross-service risk themes | [Known gaps and ongoing work](#known-gaps-and-ongoing-work) below |

The current runtime inventory is the [platform rollup](./contracts.md#platform-rollup). The local-stack Compose file and the application manifests verify it ([Where it lives](#where-it-lives)). It includes eleven Go microservices, the Storefront and Backoffice application services, two Temporal workers, Keycloak, and the MockPay provider stub. The former auth-service is archived and owns nothing.

## Feature ownership

| Capability or fact | Canonical owner | Ownership boundary | Contract |
|--------------------|-----------------|--------------------|----------|
| Customer and staff credentials, realms, token issuance, and identity claims | Keycloak | Services verify tokens but do not mint or mutate identity claims | [identity.md](./identity.md) |
| Customer profile fields | user | Keycloak owns identity; user owns display/profile persistence | [user.md](./api/user.md) |
| Products, categories, lifecycle, and current prices | product | Inventory owns stock; review owns ratings | [product.md](./api/product.md) |
| Warehouse balances, availability, reservations, allocation, and movement ledger | inventory | Product may display availability but cannot define it | [inventory.md](./api/inventory.md) |
| Per-customer mutable basket | cart | Product owns current price; checkout owns purchase-session snapshots | [cart.md](./api/cart.md) |
| Purchase session, totals composition, promo attachment, and confirm idempotency | checkout | Order remains the sole durable order writer | [checkout.md](./api/checkout.md) |
| Orders, status history, fulfillment orchestration, and cancellation policy | order | Participant services own each external side effect | [order.md](./api/order.md) |
| Product reviews and ratings | review | Product only aggregates the review-owned result | [review.md](./api/review.md) |
| Shipping quotes, shipments, tracking numbers, and shipment state | shipping | Checkout consumes quotes; order consumes shipment state | [shipping.md](./api/shipping.md) |
| Notification inbox records and send-attempt state | notification | Order requests messages but does not own delivery records | [notification.md](./api/notification.md) |
| Payment/refund state, ledger, provider attempts, and reconciliation | payment | Order orchestrates money steps but cannot write payment state | [payments.md](./api/payments.md) |
| Staff commerce overview: metric composition and per-request freshness over ClickHouse serving views | analytics | Read-only; owns no business data, and order, checkout and payment stay authoritative for every fact it reports | [analytics.md](./api/analytics.md) |
| Shopper UI and browser-side presentation | Storefront application service | Owns no business data or business API | [frontend platform contract](frontend/README.md) |
| Operator UI and protected-API consumption map | Backoffice application service | Owns no business data, authorization decision, or BFF | [admin.md](./api/admin.md) |

## Composite feature boundaries

Composition changes the response shape, not the underlying authority.

| Composite behavior | Response or workflow owner | Contributing authorities | Boundary rule | Deep dive |
|--------------------|----------------------------|--------------------------|---------------|-----------|
| Product details | product | review ratings; inventory availability | Missing enrichment may degrade explicitly; product never invents either fact | [product contract](./api/product.md) |
| Checkout session and confirm | checkout | cart quantities; product prices; inventory availability; shipping quote | Checkout snapshots and validates; successful confirm hands one idempotent command to order | [checkout contract](./api/checkout.md) |
| Order details | order | shipping state; payment state; inventory reservation | Order authorizes the owned record first, then soft-fails optional enrichment | [order contract](./api/order.md) |
| Fulfillment and cancellation | order | inventory, shipping, payment, notification, and cart | Order owns workflow state; every participant owns and idempotently applies its side effect | [workflow registry](../workflows/registry.md) |
| Backoffice operations | Backoffice browser | seven serving services | The browser calls `/protected/` contracts directly; no BFF or shared admin database exists | [admin consumer index](./api/admin.md) |

Exact synchronous edges and transports live only in the [current east-west call graph](./communication.md#current-east-west-call-graph). Exact durable workflow steps live only in the [workflow registry](../workflows/registry.md).

## Known gaps and ongoing work

This table is a navigation rollup, not a second copy of each service's analysis.

| Theme | Owner | Condition | Detail |
|-------|-------|-----------|--------|
| East-west workload authentication and encryption | platform | Planned; NetworkPolicy is the current fence | [Security](./communication.md#security) in the shared API guide |
| Profile field reachability, timestamp maintenance, and first-write race | user | Current limitations | [user known gaps](./api/user.md#limits) |
| First stock balance for an untracked catalog SKU | inventory | Manual operator bootstrap; detected and fail-closed | [inventory known gaps](./api/inventory.md#limits) |
| Promo contention, asymmetric upstream errors, and parked confirm recovery | checkout | Accepted operational trade-offs | [checkout known gaps](./api/checkout.md#limits) |
| Committed-stock cancellation and workflow-start terminal failures | order | Accepted or alerted trade-offs | [order known gaps](./api/order.md#limits) |
| Real provider delivery, send idempotency, and unused SMS/HTTP twins | notification | Current limitations and no-caller surfaces | [notification known gaps](./api/notification.md#limits) |
| Unpersisted destination and demo quote math | shipping | Migration debt and accepted limitations | [shipping known gaps](./api/shipping.md#limits) |
| Reconciliation limits, unresolvable old authorizations, and single-replica constraint | payment | Migration and scaling constraints | [payment known gaps](./api/payments.md#limits) |
| Bounded review feed and write-once reviews | review | Accepted design limits | [review known gaps](./api/review.md#limits) |
| Plaintext ClickHouse hop and the 90-day funnel over the 500 ms bar | analytics | Accepted known limit (funnel); TLS planned (ADR-069 T1) | [analytics verification and rollout](./api/analytics.md#verification-and-rollout) |
| Backoffice availability and static-delivery hardening | Backoffice | Current platform gaps | [Backoffice known gaps](frontend/admin-portal/README.md#limits) |

Resolved migrations and retired surfaces stay in their RFCs, ADRs, and archived contracts. They are not ongoing-work rows here.

## Where it lives

| Object | File |
|---|---|
| Local-stack Compose file | [`local-stack/compose.yaml`](repo:homelab/local-stack/compose.yaml) |
| Application manifests | [`kubernetes/apps/`](repo:homelab/kubernetes/apps/) |

## Related

- [Service contract directory](./contracts.md): the service contract index and the deployment rollup.
- [Shared API guide](./communication.md): the shared HTTP and gRPC rules, the call graph and the user journeys.
- [Workflow registry](../workflows/registry.md): the owner, task queue and participants of each Temporal workflow.
- [Repository index](../README.md#repositories): the repositories of the platform.
