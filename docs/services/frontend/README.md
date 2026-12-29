---
type: explanation
summary: "The frontend index covers how the platform builds, exposes and configures the storefront and staff portal."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Browser applications

The platform serves **two browser applications**: the storefront for customers and the Admin Portal for operators. This page is the platform view of both: how they are built, exposed, configured and watched. The platform repository owns neither UI: components, screens and state management belong to the repository of each app and are out of scope here.

## How it works

Both apps are static bundles behind Nginx on port **80**, with `/health` for probes. Four build args configure a bundle when its image is built, and nothing configures it at runtime. Each app signs in against its own Keycloak realm, because customers and staff are separate populations ([ADR-050](../../decisions/adr/ADR-050-separate-staff-identity-realm/)). A Flux `ResourceSet` delivers each app on the `duynh` chart, as part of `apps-local`.

### The two applications

| Item | Storefront | Admin Portal |
|---|---|---|
| **Repository** | `frontend` | **`admin-service`**, not `frontend` |
| **Image** | `ghcr.io/duynhlab/frontend/frontend` | `ghcr.io/duynhlab/admin-service/admin-service` |
| **ResourceSet** | `rs-frontend` (`frontend-rs.yaml`) | `rs-backoffice` (`backoffice-rs.yaml`) |
| **Namespace** | `frontend` | `backoffice` |
| **Cluster host** | `local.duynh.me` | `backoffice.duynh.me` |
| **local-stack** | `:3001` | `:3009` |
| **Realm and client** | `duynhlab` and `customer-spa` | `duynhlab-staff` and `admin-portal` |
| **Audience it calls** | `/private/` and `/public/` | `/protected/` |
| **Deep doc** | None. This page is the whole platform view. | [Admin portal](admin-portal/README.md) |
| **API consumption** | `public` + `private`, covered by the journeys in [service communication](../communication.md) | [Admin Portal API consumption](../api/admin.md): 27 operations, 7 services |

The naming trap is worth stating once: **the repository of the operator portal is `admin-service`**, which reads like a Go microservice and is not one. The compose build context is `../../admin-service`, and the image path repeats the name (`admin-service/admin-service`). That is the same multi-level shape every service image uses.

### The build-arg contract

This is the one mechanism to understand. Both apps are static bundles. There is no runtime configuration: the API base URL and the whole Keycloak triple are compiled **into the JavaScript** when the image is built. The four build args are baked into `VITE_*` at **image-build time**.

```mermaid
flowchart LR
  ARGS["4 build args<br/>API_BASE_URL · KEYCLOAK_URL<br/>KEYCLOAK_REALM · KEYCLOAK_CLIENT_ID"]
  BUILD["docker build<br/>ARG → VITE_* → vite build"]
  IMG[("Image<br/>bundle + Nginx")]
  CHART["duynh chart<br/>passes NO build args"]
  BROWSER["Operator / customer<br/>browser"]

  ARGS --> BUILD --> IMG
  CHART -.->|"deploys the image as-is"| IMG
  IMG --> BROWSER

  classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  class ARGS,BROWSER external
  class BUILD service
  class IMG data
  class CHART platform
```

Two consequences follow, and both have bitten this platform:

- **A tag is only deployable if its build carried the right four values.** The chart passes none of them. Pinning a tag that was built for local development gives an operator a portal that loads and then talks to `localhost` from their own browser. `backoffice-rs.yaml` carries that warning inline. The values are enforced in the CI of each app (`build-args` in its `build.yml`), never here.
- **Each arg is baked only when provided.** The Dockerfile guards on `${VAR+x}` rather than exporting a blanket `ENV`. An unset arg leaves the in-code default in place instead of writing an empty string over it.

### Serving and delivery

In local-stack, Compose publishes both apps directly on their own port. Only their API calls go through the edge, on `:8080`.

Both images are Nginx serving a static bundle with SPA fallback, listening on **port 80**, not 8080. Both manifests set `containerPort: 80` and `service.port: 80` explicitly. The old `mop` chart defaulted to 8080, and that default silently won once (the bug the storefront hit first). The port is therefore stated rather than left to any chart default.

Liveness and readiness both `httpGet /health`. Delivery is a Flux `ResourceSet` per app, and `apps-local` waits until `rs-frontend` and `rs-backoffice` are ready. Neither ResourceSet sets `spec.wait`, so ready means that its `HelmRelease` was applied, not that the pod is healthy. A bundle that never becomes ready shows on the `HelmRelease`, not on `apps-local`.

## On this platform

| Object | File |
|--------|------|
| ResourceSet `rs-frontend` (storefront) | [`kubernetes/apps/frontend-rs.yaml`](repo:homelab/kubernetes/apps/frontend-rs.yaml) |
| ResourceSet `rs-backoffice` (Admin Portal) | [`kubernetes/apps/backoffice-rs.yaml`](repo:homelab/kubernetes/apps/backoffice-rs.yaml) |
| Flux Kustomization `apps-local`, which waits for both ResourceSets | [`clusters/local/apps.yaml`](repo:homelab/kubernetes/clusters/local/apps.yaml) |
| NetworkPolicy file for `identity`, which names the missing `frontend` and `backoffice` policies | [`identity.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/identity.yaml) |
| NetworkPolicy files, one per service namespace | [`kubernetes/infra/configs/network-policies/`](repo:homelab/kubernetes/infra/configs/network-policies/) |
| Observability configuration | [`kubernetes/infra/configs/observability/`](repo:homelab/kubernetes/infra/configs/observability/) |

## Limits

Each gap is verified against the manifests, not assumed.

| Item | Limit |
|------|-------|
| **NetworkPolicy** | Neither namespace has one. The NetworkPolicy folder has a file per service namespace and none for `frontend` or `backoffice`. The `identity` file says so itself: *"Still NOT listed: frontend and backoffice"*. |
| **Dashboard and alert** | Neither app has one. Nothing in the observability configuration names `frontend` or `admin-service`. A bundle that 404s is visible only as edge 4xx. |
| **Edge parity of the static bundles in local-stack** | None. Compose serves both bundles directly. In the cluster each is an `HTTPRoute` behind the gateway. The host routing and the response headers of those routes can only be tested on Kind. |

## Related

- [Admin portal](admin-portal/README.md): the operator portal in depth.
- [Envoy Gateway](../../networking/envoy-gateway.md): the edge both apps sit behind.
- [Keycloak](../../security/keycloak.md): realms, clients, and how they are imported.
- [Admin Portal API consumption](../api/admin.md): the 27 `/protected/` operations the portal calls, by service and screen.
- [Identity and tokens](../identity.md): the verification contract these apps obtain tokens for.
- [Application delivery](../../platform/application-delivery.md): ResourceSets and the Flux chain.
- [RFC-0023](../../decisions/rfc/RFC-0023/README.md): the portal.
- [RFC-0025](../../decisions/rfc/RFC-0025/README.md): the convergence of the storefront onto the stack of the portal.
