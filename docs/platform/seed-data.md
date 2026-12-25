---
type: reference
summary: "Look up the demo users, the seeded rows of each service and how the seed command runs on Kind and local-stack."
verified: ""
---

# Seed data and demo accounts

This page lists the demo accounts and the rows that the seed loads, and says how the seed runs. It is for anyone who signs in to a fresh stack or writes a test against the demo data. The bring-up that comes before the seed is in [Platform setup](setup.md).

## How the seed runs

Demo data is not part of the schema. Each service has a `seed` subcommand that runs its embedded `db/seed/sql/*.up.sql` against its database and refuses to run when `ENV=production`. Nothing runs it automatically on the cluster.

| Stack | How the seed runs |
|---|---|
| local-stack | Eight one-shot `seed` services (`command: ["seed"]` in `compose.yaml`). |
| Kind | None, because a seed is a one-time act rather than desired state. Run `make seed` once after `make up` (`scripts/kind-seed.sh`, which refuses any non-`kind-*` context). Without it, checkout confirm fails closed with 503 for lack of product and inventory rows. |

### Idempotency

Every seed statement uses `ON CONFLICT DO NOTHING`, so running `make seed` (or a local-stack seed service) again never inserts a row twice. The same rule means that a seed cannot top stock back up after load runs consume it. Use `make e2e-restock` for that.

### Environment guard

The `seed` subcommand refuses `ENV=production` ("seed refused in production — demo data is dev-only"). The cluster runs services with `ENV=production`, so `scripts/kind-seed.sh` sets `ENV=development` on its one-off Jobs. Its Kind-only context guard is what keeps that override off a real cluster.

### Seed and migration files

Schema and seed live apart in each service:

```text
{service}-service/db/
├── migrations/sql/000001_init_schema.up.sql   # schema, applied by `migrate`
└── seed/sql/000001_seed_*.up.sql              # demo data, applied by `seed`
```

The seed does not use golang-migrate, so it never touches the `schema_migrations` version table.

## Demo users

5 test users are available for authentication:

| User | Email | Password | Purpose |
|------|-------|----------|---------|
| Alice Johnson | `alice@example.com` | `password123` | Active shopper (2 orders, cart items) |
| Bob Smith | `bob@example.com` | `password123` | Cart only, no orders yet |
| Carol White | `carol@example.com` | `password123` | Frequent reviewer |
| David Brown | `david@example.com` | `password123` | Recent order with tracking |
| Eve Davis | `eve@example.com` | `password123` | Inactive user |

### Login

Login binds `username`, not `email`. Identity is the job of the realm: the SPA redirects to Keycloak (`https://id.duynh.me`, realm `duynhlab`). There is no password-grant endpoint to curl, because Direct Access Grants are disabled on the clients of the realm. Sign in through the SPA, or mint a token headlessly with the Authorization Code + PKCE helper, the same one that the local release audit uses:

```bash
KC_URL=https://id.duynh.me USERNAME=alice PASSWORD=password123 \
  ./local-stack/scripts/keycloak-token.sh
```

On Kind this flow is a row of the cluster gate (K4.5), which has passed end to end since the RFC-0024 bring-up: see [Kind audit history](../reliability/kind-e2e-audit.md#kind-audit-history). On local-stack the same flow is verified end to end (`KC_URL` defaults to `http://localhost:8081`).

## Seeded data

### Summary

| Service | Table | Records | Description |
|---------|-------|---------|-------------|
| **Product** | `products` | 8 | Electronics, peripherals, accessories |
| **Product** | `categories` | 4 | Electronics, Computers, Accessories, Peripherals |
| **Identity** | Keycloak realm import | 5 | Demo users, fixed UUIDs `a11ce000-0000-4000-8000-00000000000N` (ADR-042) |
| **User** | `user_profiles` | 5 | Complete profiles with addresses |
| **Cart** | `cart_items` | 5 | Alice (3 items), Bob (2 items) |
| **Order** | `orders` | 5 | Mix of pending/completed/shipped |
| **Order** | `order_items` | 8 | Order line items |
| **Review** | `reviews` | 12 | Product reviews (3-5 stars) |
| **Notification** | `notifications` | 8 | Order/shipping/promo notifications |
| **Shipping** | `shipments` | 3 | USPS, FedEx, UPS tracking |

### Data relationships

Cross-service references use fixed IDs for consistency:

```mermaid
flowchart TD
    RealmUsers["Keycloak duynhlab realm<br/>(5 demo users, sub = a11ce000-0000-4000-8000-00000000000N)"]
    ProductProducts["product.products (IDs: 1-8)"]

    UserProfiles["user.user_profiles"]
    CartItems["cart.cart_items"]
    Orders["order.orders"]
    Reviews["review.reviews"]
    Notifications["notification.notifications"]

    OrderItems["order.order_items"]
    Shipments["shipping.shipments"]

    %% Top-down: sources -> consumers (services store the realm sub as string user_id)
    RealmUsers -->|user_id = sub| UserProfiles
    RealmUsers -->|user_id = sub| CartItems
    RealmUsers -->|user_id = sub| Orders
    RealmUsers -->|user_id = sub| Reviews
    RealmUsers -->|user_id = sub| Notifications

    ProductProducts -->|product_id| CartItems
    ProductProducts -->|product_id| Reviews
    ProductProducts -->|product_id| OrderItems

    %% Orders -> downstream relations
    Orders -->|order_id| OrderItems
    Orders -->|order_id| Shipments
```

### Seeded products

| ID | Name | Price | Category | Stock |
|----|------|-------|----------|-------|
| 1 | Wireless Mouse | $29.99 | Electronics | 50 |
| 2 | Mechanical Keyboard | $79.99 | Peripherals | 30 |
| 3 | USB-C Hub | $39.99 | Computers | 25 |
| 4 | Laptop Stand | $44.99 | Accessories | 40 |
| 5 | Webcam HD | $59.99 | Electronics | 20 |
| 6 | Monitor 24" | $149.99 | Electronics | 15 |
| 7 | Gaming Headset | $89.99 | Accessories | 35 |
| 8 | External SSD 1TB | $99.99 | Computers | 18 |

### The cart of Alice

```json
{
  "user_id": "a11ce000-0000-4000-8000-000000000001",
  "items": [
    {"product_id": 1, "product_name": "Wireless Mouse", "quantity": 2, "price": 29.99},
    {"product_id": 2, "product_name": "Mechanical Keyboard", "quantity": 1, "price": 79.99},
    {"product_id": 5, "product_name": "Webcam HD", "quantity": 1, "price": 59.99}
  ],
  "subtotal": 169.97,
  "shipping": 5.00,
  "total": 174.97
}
```

## Check the seed

```bash
# Check products (Kind edge; on local-stack use http://localhost:8080)
curl -k https://gateway.duynh.me/product/v1/public/products

# Mint Alice's realm token (Authorization Code + PKCE — no password grant exists)
TOKEN=$(KC_URL=https://id.duynh.me USERNAME=alice PASSWORD=password123 \
  ./local-stack/scripts/keycloak-token.sh)

# Check Alice's cart
curl -k https://gateway.duynh.me/cart/v1/private/cart \
  -H "Authorization: Bearer $TOKEN"

# Check Alice's orders
curl -k https://gateway.duynh.me/order/v1/private/orders \
  -H "Authorization: Bearer $TOKEN"
```

The commands use `-k` because local Kind terminates TLS with the self-signed `homelab-ca` wildcard. Drop it once `homelab-ca` is trusted, and on prod.

## Where it lives

| Object | File |
|---|---|
| Kind seed script | [`scripts/kind-seed.sh`](repo:homelab/scripts/kind-seed.sh) |
| The local-stack seed services | [`local-stack/compose.yaml`](repo:homelab/local-stack/compose.yaml) |
| Keycloak token helper | [`local-stack/scripts/keycloak-token.sh`](repo:homelab/local-stack/scripts/keycloak-token.sh) |
| The `make seed` and `make e2e-restock` targets | [`Makefile`](repo:homelab/Makefile) |

## Related

- [Platform setup](setup.md): bring the cluster up before you seed it.
- [Kind E2E audit](../reliability/kind-e2e-audit.md): the gate whose rows sign in with these accounts.
- [Service communication](../services/communication.md): the routes that the checks call.
