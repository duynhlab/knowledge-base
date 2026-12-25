---
type: hub
summary: "The platform index links service repositories, API contracts, infrastructure setup, operational procedures and design records."
---

# Documentation

The duynhlab platform runs 11 Go services, a React storefront and a back-office portal with Keycloak for identity.

| I want to | Start here |
|---|---|
| Set up the platform on Kind | [Platform setup and delivery](./platform/README.md) |
| Handle a firing alert | [Alert runbooks](./runbooks/README.md) |
| Look up an API contract | [API contracts](./services/README.md#service-contracts) |
| Follow a signal from a service to Grafana | [Observability](./observability/README.md) |
| Pick a data store: PostgreSQL, ClickHouse or Valkey | [Databases](./databases/README.md) |
| Understand PostgreSQL, pooling and recovery | [PostgreSQL](./databases/postgresql/README.md) |
| Expose a route, allow traffic or issue a certificate | [Networking](./networking/README.md) |
| Trace secret delivery and certificate trust | [Secrets, TLS and trust](./security/secrets.md) |
| Check admission policy, identity and secrets | [Security](./security/README.md) |
| Understand how Flux delivers an application | [Platform delivery](./platform/README.md) |
| Find an architecture decision | [RFCs and ADRs](./decisions/README.md) |
| Inspect a request path or deployment diagram | [Architecture diagrams](./platform/architecture/README.md) |
| Understand catalog caching | [Valkey](./databases/valkey/README.md) |
| Follow a Temporal workflow and how its workers scale | [Temporal and workflows](./workflows/README.md) |
| Set an SLO, load-test or qualify a release | [Reliability and testing](./reliability/README.md) |
| Compare the storefront and operator portal | [Frontend](./services/frontend/README.md) |
| Find a repository, image or CI build | [Repositories](#repositories) |
| Learn how these pages are written | [Docs conventions](./conventions.md) |
| Write a page or follow the repository workflow | [Page templates](./_templates/README.md) and [agent instructions](repo:homelab/AGENTS.md) |

## Repositories

Polyrepo layout: application code lives in separate GitHub repositories; this
repo (`homelab`) is the Infrastructure & GitOps hub. API contracts:
[api/README.md § Service contracts](./services/README.md#service-contracts).

### Infrastructure and shared libraries

| Component | Repository | Description | CI |
|-----------|------------|-------------|-----|
| **Infrastructure** | [duynhlab/homelab](https://github.com/duynhlab/homelab) | GitOps, K8s manifests, docs | [![CI](https://github.com/duynhlab/homelab/actions/workflows/ci.yml/badge.svg)](https://github.com/duynhlab/homelab/actions) |
| **Helm Charts** | [duynhlab/helm-charts](https://github.com/duynhlab/helm-charts) | `duynh` (workloads) and `slo` (request SLOs) charts — OCI `ghcr.io/duynhlab/helm-charts/{duynh,slo}` | [![CI](https://github.com/duynhlab/helm-charts/actions/workflows/e2e.yml/badge.svg)](https://github.com/duynhlab/helm-charts/actions) |
| **Shared Workflows** | [duynhlab/gha-workflows](https://github.com/duynhlab/gha-workflows) | Reusable GitHub Actions | [![CI](https://github.com/duynhlab/gha-workflows/actions/workflows/pr-checks.yml/badge.svg)](https://github.com/duynhlab/gha-workflows/actions) |
| **Platform Images** | [duynhlab/images](https://github.com/duynhlab/images) | Platform-built OCI images (e.g. `clickhouse-ddl`) — `ghcr.io/duynhlab/images/<image>`, signed, pinned by digest | [![CI](https://github.com/duynhlab/images/actions/workflows/release.yml/badge.svg)](https://github.com/duynhlab/images/actions) |
| **Common Lib** | [duynhlab/pkg](https://github.com/duynhlab/pkg) | Shared Go packages — summary in [docs/services/pkg.md](./services/pkg.md), bump ledger in [docs/services/pkg-releases.md](./services/pkg-releases.md) | [![CI](https://github.com/duynhlab/pkg/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/pkg/actions) |

### Microservices and frontend

| Service | Repository | Contract | Image | CI |
|---------|------------|----------|-------|-----|
| Auth (**Archived**) | [auth-service](https://github.com/duynhlab/auth-service) (archived) | — (contract removed; [identity](./services/identity.md)) | — (retired RFC-0024 P5) | — |
| User | [user-service](https://github.com/duynhlab/user-service) | [user.md](./services/api/user.md) | `ghcr.io/duynhlab/user-service/user-service` | [![CI](https://github.com/duynhlab/user-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/user-service/actions) |
| Product | [product-service](https://github.com/duynhlab/product-service) | [product.md](./services/api/product.md) | `ghcr.io/duynhlab/product-service/product-service` | [![CI](https://github.com/duynhlab/product-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/product-service/actions) |
| Inventory | [inventory-service](https://github.com/duynhlab/inventory-service) | [inventory.md](./services/api/inventory.md) | `ghcr.io/duynhlab/inventory-service/inventory-service` | [![CI](https://github.com/duynhlab/inventory-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/inventory-service/actions) |
| Cart | [cart-service](https://github.com/duynhlab/cart-service) | [cart.md](./services/api/cart.md) | `ghcr.io/duynhlab/cart-service/cart-service` | [![CI](https://github.com/duynhlab/cart-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/cart-service/actions) |
| Order | [order-service](https://github.com/duynhlab/order-service) | [order.md](./services/api/order.md) | `ghcr.io/duynhlab/order-service/order-service` | [![CI](https://github.com/duynhlab/order-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/order-service/actions) |
| Review | [review-service](https://github.com/duynhlab/review-service) | [review.md](./services/api/review.md) | `ghcr.io/duynhlab/review-service/review-service` | [![CI](https://github.com/duynhlab/review-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/review-service/actions) |
| Notification | [notification-service](https://github.com/duynhlab/notification-service) | [notification.md](./services/api/notification.md) | `ghcr.io/duynhlab/notification-service/notification-service` | [![CI](https://github.com/duynhlab/notification-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/notification-service/actions) |
| Shipping | [shipping-service](https://github.com/duynhlab/shipping-service) | [shipping.md](./services/api/shipping.md) | `ghcr.io/duynhlab/shipping-service/shipping-service` | [![CI](https://github.com/duynhlab/shipping-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/shipping-service/actions) |
| Checkout | [checkout-service](https://github.com/duynhlab/checkout-service) | [checkout.md](./services/api/checkout.md) | `ghcr.io/duynhlab/checkout-service/checkout-service` | [![CI](https://github.com/duynhlab/checkout-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/checkout-service/actions) |
| Payment | [payment-service](https://github.com/duynhlab/payment-service) | [payments.md](./services/api/payments.md) | `ghcr.io/duynhlab/payment-service/payment-service` | [![CI](https://github.com/duynhlab/payment-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/payment-service/actions) |
| Frontend | [frontend](https://github.com/duynhlab/frontend) | [frontend/](./services/frontend/README.md) — platform view; no API contract of its own | `ghcr.io/duynhlab/frontend/frontend` | [![CI](https://github.com/duynhlab/frontend/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/frontend/actions) |
| Commerce analytics | [analytics-service](https://github.com/duynhlab/analytics-service) | [analytics.md](./services/api/analytics.md) — staff-only ClickHouse read model, fed by PeerDB CDC from product-db ([Commerce CDC](./databases/postgresql/cdc/README.md)) | `ghcr.io/duynhlab/analytics-service/analytics-service` | [![CI](https://github.com/duynhlab/analytics-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/analytics-service/actions) |
| Backoffice portal | [admin-service](https://github.com/duynhlab/admin-service) | [frontend/admin-portal/](./services/frontend/admin-portal/README.md) — operator SPA; the reads it calls are in each service's contract | `ghcr.io/duynhlab/admin-service/admin-service` | [![CI](https://github.com/duynhlab/admin-service/actions/workflows/build.yml/badge.svg)](https://github.com/duynhlab/admin-service/actions) |

Clone all repositories: [platform/setup.md](./platform/setup.md).
