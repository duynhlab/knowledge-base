---
type: hub
summary: "Choose a platform engineering module, troubleshoot an alert or look up a design decision."
---

# Platform engineering modules

Choose a topic to learn how a system works. Each module links the concepts to a Kubernetes lab. If an alert is firing, go straight to the [runbooks](./runbooks/README.md).

## Learning paths

1. [Platform & GitOps](./platform/README.md) — Trace a change from Git to a running workload.
2. [CI/CD](./ci-cd/README.md) — Follow a build through quality gates and release.
3. [Services & APIs](./services/README.md) — Follow a request across service boundaries.
4. [Temporal & KEDA](./workflows/README.md) — Connect workflow execution to worker scaling.
5. [Databases](./databases/README.md) — Choose between PostgreSQL, ClickHouse and Valkey.
6. [Networking](./networking/README.md) — Trace routing, network policy and TLS.
7. [Observability](./observability/README.md) — Follow a signal from instrumentation to an objective and an alert.
8. [Security & identity](./security/README.md) — Learn OAuth, OIDC, TLS, secrets management and admission policy.
9. [AI for SRE & DevOps](./ai/README.md) — Use an assistant and MCP to investigate, within limits you enforce.

## Look up a specific answer

- **An alert fired.** Find the [runbook by component](./runbooks/README.md) or search for the exact alert name.
- **Why did we choose this design?** Read the [decision records](./decisions/README.md) and check their status.
- **What does this service expose?** Look up its [API contract](./services/README.md#service-contracts).
- **Where does traffic go?** Open the [architecture atlas](./platform/architecture/README.md).

## Using an AI assistant

Ask for the relevant section, its source file and the revision. Check the deployment separately before treating a documented example as live state. The [AI module](./ai/README.md) shows how.

## Contributing

Read the [writing conventions](./conventions.md) and choose a [page template](./_templates/README.md). This site holds the techniques. The examples come from homelab, which keeps its own [operating records](repo:homelab/docs/operations/README.md) and [audits](repo:homelab/docs/audits/README.md).

## Repositories

Infrastructure lives in [homelab](https://github.com/duynhlab/homelab). The modules, runbooks and design records are maintained in this knowledge base.

### Infrastructure and shared libraries

| Component | Repository | Description | CI |
|-----------|------------|-------------|-----|
| **Infrastructure** | [duynhlab/homelab](https://github.com/duynhlab/homelab) | GitOps and Kubernetes manifests | [![CI](https://github.com/duynhlab/homelab/actions/workflows/ci.yml/badge.svg)](https://github.com/duynhlab/homelab/actions) |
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

[Prepare the repositories for the Kind lab](./platform/setup.md).
