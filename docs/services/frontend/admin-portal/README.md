---
type: explanation
summary: "Operators access the staff application on its own hostname through a dedicated Keycloak realm."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Admin portal

The Admin Portal is the operator surface: a separate browser application on a separate hostname, authenticated against a **separate Keycloak realm**, so a customer token is rejected at the edge as wrong-issuer before any role logic runs. This page is the platform view of the portal for anyone who deploys, exposes or debugs it. Component structure, design tokens and form composition live in the `admin-service` repository and are out of scope here.

## Why it exists

The portal exists to give operators the commands they used to run with `psql`. Its shape is one decision repeated three times:

- **No BFF.** The browser calls the owning services directly through the edge ([ADR-048](../../../decisions/adr/ADR-048-admin-portal-no-bff/)). The platform accepts frontend fan-out in exchange for not adding an aggregation tier whose only job would be to hide it. An admin BFF is deferred to a real read-aggregation trigger, not adopted pre-emptively.
- **No new door into the data.** Administrative commands go through role-gated `/protected/` HTTP APIs on the services that own the data ([ADR-047](../../../decisions/adr/ADR-047-protected-apis-on-owning-services/)). They never go through `/internal/` and never through a direct database connection. The portal has no more authority than a token grants it.
- **No shared identity with customers.** Operators live in `duynhlab-staff` ([ADR-050](../../../decisions/adr/ADR-050-separate-staff-identity-realm/)). The fence is the issuer, checked at the edge, so a customer token cannot reach a protected handler even in a role-check bug.

## How it works

### Architecture

```mermaid
flowchart TB
  OP["Operator browser<br/>backoffice.duynh.me"]
  KC["Keycloak<br/>realm duynhlab-staff<br/>client admin-portal (PKCE S256)"]
  EG["Envoy Gateway<br/>HTTPRoute backoffice — static, no JWT<br/>jwt-edge-staff on each /protected/ route"]
  PORTAL["admin-service<br/>Nginx :80 · static bundle"]

  subgraph OWN["Owning services — /protected/, staff issuer"]
    PROD["product"]
    INV["inventory"]
    ORD["order"]
    PAY["payment"]
    SHIP["shipping"]
    USER["user"]
    ANA["analytics<br/>read only"]
  end

  OP -->|"1 · load the bundle"| EG
  EG --> PORTAL
  OP -->|"2 · Auth Code + PKCE"| KC
  OP -->|"3 · Bearer staff token"| EG
  EG -->|"issuer + signature + expiry"| OWN
  KC -.->|"remoteJWKS, auto-refresh"| EG

  classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
  classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  class OP external
  class EG edge
  class KC,PORTAL platform
  class PROD,INV,ORD,PAY,SHIP,USER,ANA service
```

Legend: grey is the browser of the operator, blue is the platform edge, purple is platform components, and cyan is owning Go services. A dotted line is a reference that the edge resolves itself rather than a request path.

### How the trust boundary works here

**The edge checks issuer, signature and expiry. It does not check the role.** Seven `/protected/` route groups carry a `jwt-edge-staff` SecurityPolicy pinned to the staff issuer: `product`, `inventory`, `order`, `payment`, `shipping`, `user`, `analytics`. The portal calls `/{service}/v1/protected/…` on those seven services.

The role gate on the realm role `backoffice_admin` lives in the services, not at the edge. The ResourceSet injects the staff issuer and JWKS URL into the seven services that carry the `staffauthmw: true` flag, and the middleware of each service does the role check.

That split is deliberate. It is the same defense-in-depth shape the platform uses for `/private/`: a coarse edge check, with the owning service as the authoritative fail-closed verifier. See [Identity and tokens](../../identity.md).

**Token facts, from the realm import.** The realm is `duynhlab-staff` and the client is `admin-portal`. It is a public client (no secret in a browser) that uses Authorization Code with PKCE `S256`. Direct Access Grants are **disabled**, so there is no password grant to abuse. The access token lifespan is **900 s** and the SSO idle timeout is **30 min**. Redirect URIs and web origins are per-environment: `localhost:3009` in local-stack, `backoffice.duynh.me` in the cluster.

**CORS.** `https://backoffice.duynh.me` is an allowed origin on the `cors-policy` of the gateway. The portal is its own host, so every API call it makes is cross-origin.

## Edge exposure

The `backoffice` HTTPRoute is a single `PathPrefix: /` rule on `backoffice.duynh.me` that points at the `admin-service` Service on port 80. It sets five response headers and strips one:

| Header | Value |
|--------|-------|
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Content-Security-Policy` | `frame-ancestors 'self'` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `Server` | *removed* |

The framing headers allow the same origin on purpose. On a reload with a live session, `keycloak-js` signs in through a hidden iframe on the portal's own host. With `DENY` the iframe is blocked and the page stays blank.

## Deployment

| Item | Value |
|------|-------|
| Repository | `admin-service` (a browser app, despite the name) |
| Image | `ghcr.io/duynhlab/admin-service/admin-service`: Nginx + static bundle, port **80** |
| Cluster | Namespace `backoffice`, `HTTPRoute` on `backoffice.duynh.me` |
| local-stack | `:3009`, served directly. Only its API calls go through the edge |

`rs-backoffice` renders one `HelmRelease` on the `duynh` chart into the namespace `backoffice`. `containerPort: 80` and `service.port: 80` are set explicitly, because a chart default once won silently (the old `mop` chart defaulted to 8080). This is an Nginx image. Probes are `httpGet /health`. Requests are `50m` CPU / `64Mi` and limits are `100m` / `64Mi`. `migrations.enabled: false`, since a browser app has no schema.

`apps-local` waits until `rs-backoffice` is ready. The ResourceSet does not set `spec.wait`, so ready means that the `HelmRelease` was applied. A bundle that never becomes ready shows on the `HelmRelease` in the namespace `backoffice`, not on `apps-local`.

**The image tag is a contract, not only a version.** The chart passes no build args, so the four `VITE_*` values are whatever the image build baked in. See [the build-arg contract](../README.md#the-build-arg-contract). A portal tag also needs services that already return the fields it reads. For example, the order case view reads `version` and `status_history`, so portal `0.3.0` needs order-service `2.2.0` or later. When a screen needs a new field, pin the service first or in the same change.

## Stack

The stack was chosen in [ADR-049](../../../decisions/adr/ADR-049-admin-portal-tanstack-spa/), which holds the authority table and the decision rules. In one line: React 19, TypeScript strict, Vite, TanStack Router/Query/Table/Form, Tailwind v4 + shadcn/ui.

| Concern | Choice |
|---------|--------|
| Runtime | **React 19**, **TypeScript** (strict), **Vite**: a static bundle, no SSR |
| Routing and URL state | **TanStack Router**, file-based, `validateSearch` with zod, `_authenticated` layout guard |
| Server state | **TanStack Query**: key factories, targeted invalidation, `AbortSignal` |
| Tables | **TanStack Table**: `manualPagination`, server-side filters |
| Forms | **TanStack Form** + **zod** |
| Styling | **Tailwind CSS v4** + **shadcn/ui** |
| Session | **`keycloak-js`**: PKCE `S256`, `updateToken` with a `login()` fallback |
| Business truth | The owning Go services, never the SPA |

Two properties of that stack matter at the platform layer, and only two:

- **Tokens live in memory only.** Nothing is written to `localStorage` or a cookie, so a page reload re-runs the Authorization Code flow rather than reading a token back. An operator who reloads mid-task is silently re-authenticated, and a stolen bundle carries no credential.
- **Server-side pagination and filters.** Tables ask the owning service for a page rather than fetching a set and slicing it in the browser. That is why the `/protected/` list routes all take pagination parameters. Nothing about the size of a screen is a client-side concern.

## Surface as built

Fourteen authenticated screens, plus `login` and `forbidden`:

| Area | Screens |
|------|---------|
| Catalog | list, product detail |
| Inventory | list |
| Orders | list, order detail |
| Payments | list, payment detail, reconciliation-run detail |
| Shipments | list, shipment detail |
| Customers | list, customer detail |
| Analytics | commerce overview |
| Home | dashboard index |

## Operations

**Open it.** Use `https://backoffice.duynh.me` on the cluster and `http://localhost:3009` in local-stack. Sign in against the **staff** realm. A customer account is rejected, by design.

**A screen returns 401 or 403.** Separate the two fences before touching anything:

1. **401 at the edge** means issuer, signature or expiry: the token came from the wrong realm, has expired, or the JWKS is stale. Check [`EdgeJWKSFetchFailing`](../../../runbooks/envoy-gateway/EdgeJWKSFetchFailing.md).
2. **403 from the service** means the token was valid and the role was missing: the account has no `backoffice_admin`. That is the in-service gate doing its job, not an edge problem.

**The portal loads but every call fails, or hits `localhost`.** The bundle was built without the right four build args. Confirm the build of the deployed tag in the CI of the app repository. Redeploying the same tag will not fix it.

**A screen renders but a field is empty.** Check the service pin, not the portal. The portal may be newer than the service it reads.

## On this platform

| Object | File |
|--------|------|
| ResourceSet `rs-backoffice` | [`backoffice-rs.yaml`](repo:homelab/kubernetes/apps/backoffice-rs.yaml) |
| HTTPRoute `backoffice` | [`routes/backoffice.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/backoffice.yaml) |
| SecurityPolicy `jwt-edge-staff` | [`policies/security-jwt.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/security-jwt.yaml) |
| SecurityPolicy `cors-policy` | [`policies/security-cors.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/security-cors.yaml) |
| NetworkPolicy file for `identity`, which names the missing `backoffice` policy | [`network-policies/identity.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/identity.yaml) |
| Observability configuration | [`kubernetes/infra/configs/observability/`](repo:homelab/kubernetes/infra/configs/observability/) |

## Limits

Each gap is verified against the manifests.

| Item | Limit |
|------|-------|
| NetworkPolicy for the `backoffice` namespace | None. Every service namespace has one and this one does not. The `identity` NetworkPolicy file names the omission itself: *"Still NOT listed: frontend and backoffice"*. |
| Rate limit and CIDR fence on the route | None. In the cluster `btp-api` covers the public and private API routes, not the `/protected/` routes that the portal calls, and `admin-cidr-internal` covers the monitoring UIs. Neither targets `backoffice`. The protection of the portal is the staff realm plus the in-service role gate. |
| Dashboard and alert | None. Nothing in the observability configuration names `admin-service`. A broken bundle surfaces only as edge 4xx on the `backoffice` route. |
| Edge parity in local-stack | None. Compose serves the portal on `:3009` directly, so its `HTTPRoute` and the response headers above can only be exercised on Kind. The CORS policy and the staff JWT fence on the API routes do run in local-stack. |

## Related

- [Browser applications](../README.md): the platform view of both apps, and the build-arg contract in full.
- [Admin Portal API consumption](../../api/admin.md): the 27 operations it calls, by service and screen.
- [Identity and tokens](../../identity.md): edge and in-service verification.
- [Keycloak](../../../security/keycloak.md): realms, clients, and the one-shot import.
- [Envoy Gateway](../../../networking/envoy-gateway.md): routes, SecurityPolicy, CORS.
- [ADR-047](../../../decisions/adr/ADR-047-protected-apis-on-owning-services/): the `/protected/` APIs.
- [ADR-048](../../../decisions/adr/ADR-048-admin-portal-no-bff/): no BFF.
- [ADR-049](../../../decisions/adr/ADR-049-admin-portal-tanstack-spa/): the stack.
- [ADR-050](../../../decisions/adr/ADR-050-separate-staff-identity-realm/): the staff realm.
- [RFC-0023](../../../decisions/rfc/RFC-0023/README.md): the RFC that introduced the portal and `/protected/`.
- [RFC-0025](../../../decisions/rfc/RFC-0025/README.md): the convergence of the storefront onto this stack.
