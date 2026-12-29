---
type: reference
summary: "Find the service that owns an operation and check its API, deployment status and documentation responsibilities."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Service contract directory

Use this directory to check the owner of a request, then open its service contract for the route, payload and error behavior. The rollout table records the documented environment at review time.

## Service contracts

The capability table at the top of each service contract holds the deployment detail. This page is the platform-wide view.

| Service | One-line responsibility | Contract |
|---------|-------------------------|----------|
| User | Public and owner-scoped profiles | [user.md](./api/user.md) |
| Product | Catalog, price, and review aggregation (**no stock** since RFC-0021 phase 4) | [product.md](./api/product.md) |
| Inventory | Warehouse balances, reservations, and movement ledger — the **sole** stock authority, called by checkout, product `/details`, and the order saga | [inventory.md](./api/inventory.md) |
| Cart | Active cart and checkout snapshot | [cart.md](./api/cart.md) |
| Order | Orders and fulfillment workflow handoff | [order.md](./api/order.md) |
| Review | Product ratings and comments | [review.md](./api/review.md) |
| Notification | Inbox records and delivery requests | [notification.md](./api/notification.md) |
| Shipping | Quotes, tracking, and shipment lifecycle | [shipping.md](./api/shipping.md) |
| Checkout | Purchase sessions, totals, promo, and confirm | [checkout.md](./api/checkout.md) |
| Payment | Payment state, ledger, refunds, and reconciliation | [payments.md](./api/payments.md) |
| Analytics | Staff-only bounded commerce read model from ClickHouse serving views, fed by PeerDB CDC | [analytics.md](./api/analytics.md) |
| Backoffice | Operator SPA and client-side orchestration across seven owning services; owns no business API or data | [admin.md](./api/admin.md) |

### Availability vocabulary

| Badge | Meaning |
|-------|---------|
| **Implemented** | Runs in local-stack + cluster; e2e or manifest evidence |
| **Partial** | Partly shipped (e.g. HTTP live, edge prefix divergence) |
| **Planned** | Designed, not deployed |
| **None** | The capability does not exist for this service — e.g. no gRPC client, no worker. A live but unused capability remains **Implemented**; record its missing caller under **Limits** |
| **Archived** | The former surface has been deliberately removed and is retained only as historical contract material |

`Technical debt`, `No caller`, and `Deprecated` describe a shipped capability,
not its availability. Record them under **Limits** in the service contract.

### Platform rollup

| Component | Local | Cluster | Status | CI |
|-----------|:-----:|:-------:|--------|-----|
| [user API](./api/user.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/user-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/user-service/actions) |
| [product API + gRPC](./api/product.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/product-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/product-service/actions) |
| [inventory API + gRPC](./api/inventory.md) | ✓ | ✓ | Implemented — the sole stock authority; callers: order saga, checkout, product /details | [![CI](https://github.com/duynhlab/inventory-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/inventory-service/actions) |
| [cart API + gRPC](./api/cart.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/cart-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/cart-service/actions) |
| [order API + gRPC](./api/order.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/order-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/order-service/actions) |
| [review API + gRPC](./api/review.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/review-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/review-service/actions) |
| [shipping API + gRPC](./api/shipping.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/shipping-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/shipping-service/actions) |
| [notification API + gRPC](./api/notification.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/notification-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/notification-service/actions) |
| [payment API + gRPC](./api/payments.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/payment-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/payment-service/actions) |
| [checkout API](./api/checkout.md) | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/checkout-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/checkout-service/actions) |
| order-worker | ✓ | ✓ | Implemented | — |
| checkout-worker | ✓ | ✓ | Implemented | — |
| mockpay provider | ✓ | ✓ | Implemented | — |
| frontend SPA | ✓ | ✓ | Implemented | [![CI](https://github.com/duynhlab/frontend/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/frontend/actions) |
| [Backoffice app service](./api/admin.md) | ✓ | ✓ | Implemented — React SPA served by Nginx; consumes seven owning services and serves no business API | [![CI](https://github.com/duynhlab/admin-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/admin-service/actions) |
| [analytics API](./api/analytics.md) | ✓ | ✓ | Implemented — staff-only read model over the PeerDB CDC mirrors on Kind (a fixture in local-stack). The slow 90-day funnel is an [accepted limit](./api/analytics.md#verification-and-rollout) | [![CI](https://github.com/duynhlab/analytics-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/analytics-service/actions) |
| gRPC mTLS east-west | — | — | Planned | — |

## Architecture and workflow guides

| Document | Covers | Current status |
|----------|--------|----------------|
| [Communication](./communication.md) | HTTP and gRPC architecture, shared URL, auth, error, pagination and idempotency rules, edge exposure, call graph, user journeys, HTTP/2 load balancing, security, observability | Implemented |
| [identity.md](./identity.md) | Two realms, token claims, edge vs in-service verification, `sub` as `user_id`, the `OIDC_*` env contract, browser flow | Implemented |
| [admin.md](./api/admin.md) | Backoffice application-service contract plus the 27 `/protected/` operations it consumes; no BFF or business API | Implemented |
| [Service catalog](./catalog.md) | Feature/data ownership, composition boundaries, and current known-gap rollup | Living reference |
| [temporal.md](../workflows/temporal.md) | Saga vs 2PC learning plus the three deployed workflows, compensation and Temporal operations | Implemented |
| [checkout.md](./api/checkout.md) | Checkout FSM, price re-validation, totals, promo, confirm, and abandonment | Implemented — P1-P5 shipped; the legacy order path was removed in RFC-0021 P5 |
| [payments.md](./api/payments.md) | Money state machine, idempotency, ledger, provider, and reconciliation | Implemented |

### Find a shared contract

| Information | Canonical owner |
|-------------|-----------------|
| Cross-cutting observability policy, env, middleware, layer responsibilities | [Instrumentation](../observability/instrumentation/README.md) |
| Application logging JSON contract, levels, the `logger/slogx` facade (one redacted record → stdout + OTLP), event catalog | [logs.md](../observability/instrumentation/logs.md) |
| Event classes, emitters, attributes and owners | [Generated event catalog](../observability/instrumentation/event-catalog.generated.md) |
| Metric instruments, cardinality, business metric authoring | [metrics.md](../observability/instrumentation/metrics.md) |
| Tracing spans, sampling, span helpers | [tracing.md](../observability/instrumentation/tracing.md) |
| Profiling client (`obsx.SetupProfiling`, env) | [profiling.md](../observability/instrumentation/profiling.md) |
| Cache-Aside pattern, keys, stampede lock, env, invalidation boundaries | [Caching](../databases/valkey/application-caching.md) |
| Graceful-shutdown contract: readiness drain, `SHUTDOWN_TIMEOUT`, cleanup order | [graceful-shutdown.md](./graceful-shutdown.md) |
| How the storefront and the staff portal are built, exposed and configured | [frontend/README.md](./frontend/README.md) |
| The staff application: hostname, realm, trust boundary | [admin-portal/README.md](./frontend/admin-portal/README.md) |
| Diagrams of browser requests through the gateway to the services | [diagrams/README.md](./diagrams/README.md) |
| One service's routes, RPCs, payloads, and business constraints | That service's file (**Deployment** row of its capability table for local/cluster) |
| Which `pkg` modules exist, how they are tagged, the import layering | [pkg.md](./pkg.md) |
| Tags of the pkg modules: newest tag, logger era, what each release carried | [pkg-releases.md](./pkg-releases.md) |
| Statements on these pages that are still in doubt | [open-questions.md](./open-questions.md) |
| Which `pkg` modules a service imports and at which version | That service's own `go.mod` — never a document |
| Design rationale and alternatives | RFC or ADR |
| Deployed gateway, network, database, or observability backends/ops | The matching area of these docs: `docs/networking/`, `docs/databases/` or `docs/observability/` |
| Repository URLs, images, and CI badges | [docs/README.md § Repositories](../README.md#repositories) |

## Related areas

| Topic | Document |
|-------|----------|
| Edge routing and policy | [Envoy Gateway](../networking/envoy-gateway.md) |
| Identity provider deployment and ops | [Keycloak (platform)](../security/keycloak.md) |
| NetworkPolicy caller matrix | [Network policies](../networking/network-policies.md) |
| Metrics platform ops (alerts, dashboards) | [Application metrics (platform)](../observability/metrics/metrics-apps.md) |
| Valkey cache-aside behavior | [Application caching](../databases/valkey/application-caching.md) · [Caching (platform)](../databases/valkey/README.md) |
| Local environment | [Platform setup](../platform/setup.md) |
| Repository index (images + CI) | [docs/README.md § Repositories](../README.md#repositories) |

## Document ownership

Three layers — not three copies of the same fact:

1. **Normative contract** (routes, RPCs, payloads, deployment status, ownership boundaries)
   lives here in `docs/services/`. Agents and service authors implement against these files.
2. **Design rationale** (alternatives, tradeoffs, rollout history) lives in
   [RFC](../decisions/rfc/) and [ADR](../decisions/adr/) — link via **Design records**,
   do not paste the full decision essay into a service contract.
3. **Allowed duplication:** Mermaid diagrams and explanatory prose may repeat across RFC/ADR
   and `docs/services/` when cross-linked and labelled (*Target state* vs *As-built contract*).
   **Drift is forbidden** on deployed behaviour (paths, status badges, ownership) — not on
   teaching diagrams that answer different questions.

### Where a fact belongs: here, the service README, or the service AGENTS.md

Three documents describe every service, and they answer different questions. A
fact written in the wrong one is a fact that will drift, because only one of the
three is read when the behaviour changes.

| Document | Answers | Must not contain |
|----------|---------|------------------|
| **`docs/services/api/{service}.md`** (here) | What the service promises: routes, RPCs, payloads, errors, ownership, deployment status | Repo build commands, directory tours, decision essays |
| Service **`README.md`** | How a human starts and verifies it locally, and where the contract lives | A second endpoint table, payload or error inventory, env-var catalogue, call graph, or deployment claim |
| Service **`AGENTS.md`** | How to implement in that repo: workflow, verification commands, architecture boundaries, service-specific invariants | Any API inventory — routes, RPCs, payloads, or the cross-service call graph |

The rule that makes this stick: **a service repo links the canonical contract,
it never reproduces it.** When the two disagree, `docs/services/` wins and the service
doc is corrected — not the other way round.

Invariants are the deliberate exception. Money units, idempotency keys,
anti-IDOR scoping, fail-closed behaviour, FSM ownership, pooler-safe database
settings, shutdown order — these belong in the service `AGENTS.md` because they
are rules an implementer can violate at the keyboard, and they stay there even
though the contract also implies them.

### Resolving a mismatch

When this documentation and the evidence disagree, classify before editing.
Choosing whichever side is cheaper to change is how a contract quietly becomes a
description of whatever the code happens to do.

| Class | Signal | Resolution |
|-------|--------|------------|
| **Stale service doc** | The service `README`/`AGENTS` contradicts the canonical contract | Correct the service doc; do not copy canonical tables into the repo |
| **Canonical doc missed a shipped change** | Code, tests, local-stack and manifests agree with each other, and this page is behind | Update the owning `{service}.md` with that evidence; touch rollups or the call graph only if their owned facts changed |
| **Implementation violates the contract** | The behaviour is not what the contract intends, and the contract is right | **Blocks the release tag.** Record it, open a separate implementation task — never rewrite the contract to legitimise the defect |
| **Designed but not deployed** | Manifests and local-stack do not run it yet | Tag it `Planned`; never present it as current |

The third class is the one worth being strict about. It is also the one that
looks most like a documentation bug, because the fastest way to make the
mismatch disappear is to edit this page — which converts a known defect into an
accepted behaviour without anyone deciding to accept it.

The capability table of a service contract uses four columns: **Capability | Current shape |
Availability | Evidence**. Evidence links to the smallest stable proof: a
detailed contract section, homelab manifest, workflow registry, or code-map
path. The attribute table below it uses **Attribute | Value**; normative design
links belong in the **Design records** value. Cross-cutting guides may use a
different quick-facts shape when per-attribute provenance is useful.

## Updating this area

| Change | Required documentation |
|--------|------------------------|
| Shared convention changes | Update [Communication](./communication.md) |
| Realm, client, token-claim, or `OIDC_*` env changes | Update [identity.md](./identity.md); platform-side deployment changes go to [Keycloak (platform)](../security/keycloak.md) |
| Shared observability / instrumentation changes | Update [Instrumentation](../observability/instrumentation/README.md) and the relevant pillar file |
| Cache-Aside contract, keys, stampede, or invalidation rules | Update [Caching](../databases/valkey/application-caching.md) |
| Service route, RPC, payload, or state changes | Update only the owning service file |
| Deployment or CI status changes | Update this rollup + the capability table of the service |
| Saga step or compensation changes | Update [temporal.md](../workflows/temporal.md) |
| RFC `implemented` or ADR `Accepted` (API-touching) | Sync per [Document Ownership](#document-ownership); set **Design records** links; same PR or immediate follow-up — see [proposals lifecycle](../decisions/README.md) |
| Capability table format | The template sets the columns and the rows: `Capability \| Current shape \| Availability \| Evidence` rows include **Deployment**, **Runtime modes**, **HTTP server**, **Edge exposure**, **gRPC server/clients**, **Worker**, **Temporal**, and **Events** — see the [service contract template](../_templates/service-api.md) |
| New service contract file | Start from the [service contract template](../_templates/service-api.md): the capability table, the attribute table, then the sections of the `service-api` type in [Docs conventions](../conventions.md#page-types) |
| New file | Link it here and from [docs/README.md](../README.md) |
| A service `README.md` or `AGENTS.md` disagrees with a contract | Correct the service doc — see [Where a fact belongs](#where-a-fact-belongs-here-the-service-readme-or-the-service-agentsmd) |

Every substantive claim must match the service code, local-stack wiring, and
GitOps manifests — that evidence is how a claim is verified, not a competing
source to prefer. Mark designed but undeployed behavior as **planned**, and when
the two disagree, classify it first: [Resolving a mismatch](#resolving-a-mismatch).

## Where it lives

| Object | File |
|---|---|
| Local-stack services | [`local-stack/README.md`](repo:homelab/local-stack/README.md) |
| Cluster service inputs and image pins | [`kubernetes/apps/services/`](repo:homelab/kubernetes/apps/services/) |

## Related

Return to the [Services & APIs overview](README.md).
