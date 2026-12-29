---
type: explanation
summary: "Services and workers verify tokens against the appropriate Keycloak realm at defined trust boundaries."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Identity and tokens

This page is the verification contract that every service and worker follows: the two Keycloak realms, where a token is checked and by whom, the claim that becomes `user_id`, and the `OIDC_*` env pair that decides whether a pod can verify anything at all. It is for anyone who writes a guarded route or wires a service to a realm. Platform operations (Keycloak deployment, realm import, database, alerts, runbooks) are in [Keycloak (platform)](../security/keycloak.md), and edge routing and policy attachment are in [Envoy Gateway](../networking/envoy-gateway.md).

## How it works

Every request that carries an identity carries a Keycloak-issued RS256 bearer token. Nothing else in the platform mints one. The RS256 signer, refresh families and JWKS endpoint that `auth-service` used to own were deleted whole at RFC-0024 P5. [ADR-041](../decisions/adr/ADR-041-keycloak-platform-idp/) describes the hand-rolled issuer that Keycloak replaced.

Two things about this contract are easy to get wrong:

1. **The edge is not authoritative.** It checks issuer, signature and expiry. It does **not** check the audience. See [Two layers](#two-layers-and-what-each-one-actually-checks).
2. **A service needs two env vars per realm, and they are not interchangeable.** One is an identity claim, one is a network path. Getting this wrong is fail-closed and total: every guarded route answers `503`.

### Contract summary

| Item | Value | Record |
|------|-------|--------|
| Issuer | Keycloak, the only issuer fleet-wide. `auth-service` is deleted. | [RFC-0024](../decisions/rfc/RFC-0024/) P3/P5 |
| Realms | `duynhlab` (customers) and `duynhlab-staff` (workforce) | [ADR-050](../decisions/adr/ADR-050-separate-staff-identity-realm/) |
| Clients | Browser: `customer-spa` and `admin-portal` (public, PKCE `S256`). Infra-tool SSO: `grafana`, `flux-web` and `openbao` (staff realm, **confidential**, secrets through OpenBAO/ESO). | [ADR-062](../decisions/adr/ADR-062-staff-groups-sso/) |
| Audience | `duynhlab-platform`, stamped by an audience mapper and enforced **in-service only** | None |
| Access token | RS256, 900 s (15 min), refresh rotation with reuse revocation | [RFC-0022](../decisions/rfc/RFC-0022/) |
| `user_id` | The token `sub`, a string UUID, `VARCHAR(255)` in every schema | [ADR-042](../decisions/adr/ADR-042-oidc-sub-as-user-id/) |
| Library | `pkg/authmw`: fail-closed, local verification against a cached JWKS | [Shared Go library `pkg`](./pkg.md) |
| Browser flow | Authorization Code + PKCE through `keycloak-js`, with no BFF | [ADR-043](../decisions/adr/ADR-043-oidc-browser-workload-trust/), [ADR-048](../decisions/adr/ADR-048-admin-portal-no-bff/) |
| Design record | The identity design | [RFC-0022](../decisions/rfc/RFC-0022/) (design), [ADR-041](../decisions/adr/ADR-041-keycloak-platform-idp/) |

### Two realms

Customers and staff are separate realms, not separate roles in one realm ([ADR-050](../decisions/adr/ADR-050-separate-staff-identity-realm/)). A customer token presented to a staff route is *wrong-issuer* at the edge and never reaches the role gate.

| Item | `duynhlab` | `duynhlab-staff` |
|---|---|---|
| Audience | Storefront customers | Back-office operators |
| Browser client | `customer-spa` | `admin-portal` |
| Infra-tool clients (ADR-062) | None | `grafana`, `flux-web` and `openbao` (confidential; groups claim → tool roles) |
| Realm role | `customer` | `backoffice_admin` |
| Issuer | `https://id.duynh.me/realms/duynhlab` | `https://id.duynh.me/realms/duynhlab-staff` |
| Access token | 900 s | 900 s |
| SSO idle / max | 14 d / 30 d (`rememberMe` on) | 30 min / 10 h (`rememberMe` off) |
| Brute-force protection | off | **on** |
| Self-registration | off | off |

Both realms share the deliberate parts for their **browser clients**:

- A public client with `pkce.code.challenge.method: S256`.
- Standard flow only.
- **Direct Access Grants disabled**, so there is no password-grant shortcut. See [Getting a token](#getting-a-token-for-tests).
- Implicit flow off and service accounts off.
- `revokeRefreshToken: true` with `refreshTokenMaxReuse: 0`.
- A `platform-audience` mapper that puts `duynhlab-platform` in the access token but not in the ID token.

The three **infra-tool clients** of the staff realm ([ADR-062](../decisions/adr/ADR-062-staff-groups-sso/)) differ on purpose. `grafana`, `flux-web` and `openbao` are **confidential**: they are server-side apps that can keep a secret. The values live in OpenBAO and reach Keycloak as realm-import `${ENV}` placeholders through ESO, never in git. Each has an `oidc-group-membership-mapper` that emits the `groups` claim, which the tools map to roles and policies. They serve tools, not the platform APIs, so they have no `platform-audience` mapper.

Realm JSON is imported, not managed live. One manifest holds both realms. Import is one-shot: see [realm delivery](../security/keycloak.md#realm-delivery).

### Two layers, and what each one actually checks

```mermaid
flowchart LR
  browser["Browser<br/>keycloak-js (PKCE)"]
  subgraph edgeLayer["Edge — coarse, not authoritative"]
    eg["Envoy Gateway<br/>SecurityPolicy.jwt"]
  end
  subgraph svcLayer["Service — authoritative"]
    svc["Go service · pkg/authmw<br/>iss + signature + aud + exp<br/>user_id = sub"]
  end
  kc[("Keycloak<br/>2 realms")]

  browser -->|"Authorization: Bearer …"| eg
  eg -->|"remoteJWKS<br/>iss + signature + exp"| kc
  eg -->|"forwarded"| svc
  svc -->|"cached JWKS"| kc

  classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
  class eg edge
  class svc service
  class kc platform
  class browser external
```

**The edge** attaches a `SecurityPolicy` with `remoteJWKS` to each guarded route: one `jwt-edge` for each of the seven `/private/` surfaces (customer realm) and one `jwt-edge-staff` for each of the seven `/protected/` surfaces (staff realm). It holds no key material. It fetches the JWKS of the realm.

**The edge does not verify the audience.** There is no `audiences:` field in any SecurityPolicy, in the cluster or in local-stack. That is deliberate, so the edge cannot start rejecting a token that the services would have accepted. The practical consequence: *any* unexpired token the realm signed passes the edge, including one minted for a different client. `aud=duynhlab-platform` is enforced only by `pkg/authmw`, in-process.

**The service** is authoritative. `pkg/authmw` verifies issuer, signature, audience and expiry locally against a cached JWKS, normalizes `realm_access.roles`, and takes `user_id` from `sub`. It is **fail-closed**: a token it cannot verify and a JWKS it cannot reach both deny.

Public routes carry no edge JWT policy at all, on purpose:

- `api-user-public`
- `api-product`
- `api-review-public`
- `api-shipping`
- `api-payment-webhooks`, where an HMAC over the raw body is the credential, not a bearer token
- the `id.duynh.me` login surface itself

### `user_id` is the `sub`

`user_id = token.sub`, a string UUID, `VARCHAR(255)` in every schema that stores it ([ADR-042](../decisions/adr/ADR-042-oidc-sub-as-user-id/)). There is no numeric user id anywhere, no dual column and no compatibility window. The cutover was greenfield.

Rules that follow from it:

- Read the identity from verified claims, never from a request body.
- One identifier travels HTTP → gRPC → DB → Temporal input unchanged.
- String keys have no ordering. Do not sort or range-scan on `user_id`.
- `pkg/idempotency` takes `UserID string` (was `int64`).

Per-service column rows: [cart](./api/cart.md), [user](./api/user.md), [review](./api/review.md), [notification](./api/notification.md), [checkout](./api/checkout.md), [order](./api/order.md), [payments](./api/payments.md).

## The env contract

The domain ResourceSets inject these variables from per-service input flags. Services do not hand-roll them.

| Flag | Variable | Value |
|------|----------|-------|
| `authmw: true` | `OIDC_ISSUER` | `https://id.duynh.me/realms/duynhlab` |
| `authmw: true` | `OIDC_JWKS_URL` | `http://keycloak.identity.svc.cluster.local:8080/realms/duynhlab/protocol/openid-connect/certs` |
| `staffauthmw: true` | `OIDC_STAFF_ISSUER` | `https://id.duynh.me/realms/duynhlab-staff` |
| `staffauthmw: true` | `OIDC_STAFF_JWKS_URL` | The in-cluster staff-realm `certs` path |

**Issuer and JWKS URL are different kinds of thing.** The issuer is an identity claim. It must equal the `iss` that the realm stamps, so it stays the *public* host. The JWKS URL is a network path. It must be fetchable from inside the pod, so it names the *in-cluster* Service. Declare both.

Left unset, the JWKS URL is derived from the issuer, hairpins to the public host and resolves in-cluster to `127.0.0.1`. The fail-closed verifier then answers every guarded request `503 Authentication temporarily unavailable`. The rule for staff routes is in [protected route conventions](./communication.md#protected-route-conventions).

Which services carry which flag:

| Service | `authmw` (customer) | `staffauthmw` |
|---------|:---:|:---:|
| cart, checkout, notification, review | Yes | No |
| inventory, order, payment, product, shipping, user | Yes | Yes |
| analytics | No | Yes |

Ten services verify customer tokens. Seven of the eleven verify staff tokens (analytics verifies only the staff realm). That list is load-bearing beyond the env: the `identity` NetworkPolicy admits ingress on `:8080` for JWKS fetches from **exactly these eleven service namespaces**, so adding a twelfth consumer means editing the policy too. See [network reachability](../security/keycloak.md#network-reachability).

`frontend` and `backoffice` get no `OIDC_*` env: they are browsers. The realm, client and Keycloak origin are baked into their images at build time.

## Browsers

Storefront and back-office both run Authorization Code + PKCE through `keycloak-js` ([ADR-043](../decisions/adr/ADR-043-oidc-browser-workload-trust/)). The access token lives in JS memory, not in `localStorage` and not in a cookie. There is no BFF ([ADR-048](../decisions/adr/ADR-048-admin-portal-no-bff/)).

Two consequences are worth stating. A full page load always costs a silent re-authentication round trip. There is **no central per-request revocation**: a stolen token is valid until it expires, bounded by the 15-minute access-token lifespan.

OAuth stops at the browser edge. East-west calls between services are not OAuth-authenticated. They are trusted by network position (NetworkPolicy) until workload identity lands. See the [current east-west call graph](./communication.md#current-east-west-call-graph).

## Getting a token for tests

Direct Access Grants are disabled on both realms, so there is no `grant_type=password` shortcut. Use the headless Authorization Code + PKCE helper. The users are the demo identities of the realm import. `KC_REDIRECT` must be a redirect URI of the client, and its default fits `customer-spa` only:

```bash
# local-stack (defaults: customer realm, alice)
local-stack/scripts/keycloak-token.sh

# staff realm
KC_REALM=duynhlab-staff KC_CLIENT_ID=admin-portal \
  KC_REDIRECT=http://localhost:3009/ USERNAME=duyne PASSWORD='p@ss1234' local-stack/scripts/keycloak-token.sh

# against the cluster edge (self-signed CA)
KC_URL=https://id.duynh.me KC_INSECURE=1 local-stack/scripts/keycloak-token.sh
```

k6 does the same in its auth library, with the realm/client pairs and demo identities in its config library. Demo login is by **username** (`alice` / `password123`), not email.

## On this platform

| Object | File |
|--------|------|
| Realm import, both realms | [`kubernetes/infra/controllers/keycloak/configmap-realm.yaml`](repo:homelab/kubernetes/infra/controllers/keycloak/configmap-realm.yaml) |
| Per-service input flags (`kubernetes/apps/services/<name>.yaml`) | [`kubernetes/apps/services/`](repo:homelab/kubernetes/apps/services/) |
| Domain ResourceSets that inject the env (`kubernetes/apps/domains/*-rs.yaml`) | [`kubernetes/apps/domains/`](repo:homelab/kubernetes/apps/domains/) |
| Headless token helper | [`local-stack/scripts/keycloak-token.sh`](repo:homelab/local-stack/scripts/keycloak-token.sh) |
| k6 auth library | [`scripts/k6/lib/auth.js`](repo:homelab/scripts/k6/lib/auth.js) |
| k6 realm/client pairs and demo identities | [`scripts/k6/lib/config.js`](repo:homelab/scripts/k6/lib/config.js) |

## Limits

| Item | Limit |
|------|-------|
| Audience check at the edge | None, on purpose. Only `pkg/authmw` enforces the audience. |
| Central per-request revocation | None. The access-token lifespan bounds a stolen token. |
| OAuth on east-west calls | None. Calls are trusted by network position until workload identity lands. |

## Related

- [Keycloak (platform)](../security/keycloak.md): deployment, realm import, database, alerts, runbooks.
- [Service communication: authentication](./communication.md#authentication): where this contract meets the shared HTTP rules.
- [Envoy Gateway](../networking/envoy-gateway.md): edge policy attachment and route inventory.
- [Shared Go library `pkg`](./pkg.md): the `authmw` and `idempotency` module contracts.
- [RFC-0022](../decisions/rfc/RFC-0022/): the identity design record.
- [RFC-0024](../decisions/rfc/RFC-0024/): the cutover that executed it.
- [ADR-041](../decisions/adr/ADR-041-keycloak-platform-idp/), [ADR-042](../decisions/adr/ADR-042-oidc-sub-as-user-id/), [ADR-043](../decisions/adr/ADR-043-oidc-browser-workload-trust/), [ADR-050](../decisions/adr/ADR-050-separate-staff-identity-realm/): the decisions behind the contract.
