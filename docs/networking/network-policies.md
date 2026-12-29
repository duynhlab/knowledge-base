---
type: explanation
summary: "How NetworkPolicy fences traffic between the platform's namespaces, and which namespace may call which on which port."
verified: "2026-12-29 homelab@3bf76ae5"
---

# NetworkPolicies

NetworkPolicy is the platform's east-west micro-segmentation: every fenced namespace denies all ingress, then admits named caller namespaces on named ports. This page is for anyone who adds a call between services or debugs a connection that times out inside the cluster. It covers ingress into the app-tier namespaces (app HTTP `:8080`, gRPC `:9090`), Keycloak in `identity` (`:8080`, `:9000`) and the DB-tier ports (poolers, CNPG status, exporters). The Kyverno policies are in the [policy catalog](../security/policy-catalog.md), and the audiences a route can have are in [audience segments](../services/communication.md#audience-segments).

## How it works

The cluster is the fence for `internal` audiences. An internal route is reachable only from explicitly allowed namespaces. Being absent from the Ingress is not what protects it.

Every fenced namespace runs a `deny-all-ingress` baseline plus explicit allow policies. NetworkPolicies are **additive**: Kubernetes evaluates them as a **union (logical OR)**. The net effect is a strict allowlist. Only the sources named in an allow policy can reach the pods on the listed ports. Everything else is dropped.

```mermaid
flowchart TD
    PKT[/"Ingress packet → pod"/] --> Q{"Source + port listed in an<br/>allow policy selecting this pod?"}
    Q -->|yes| OK(["Permitted"]):::ok
    Q -->|no| DROP(["Dropped — deny-all-ingress<br/>baseline, no rule permits it"]):::no

    classDef ok fill:#e6f4ea,stroke:#1f7a33,color:#0d3d18
    classDef no fill:#fdeaea,stroke:#b3261e,color:#5c0f0a
```

### The three policy shapes

| Layer | Resource | Selector | Effect |
|-------|----------|----------|--------|
| **Baseline** | `deny-all-ingress` | `podSelector: {}` (all pods), `policyTypes: [Ingress]`, no rules | Once any policy selects a pod, **all** ingress is denied unless another policy allows it. |
| **Namespace-wide allowlist** | `allow-internal-callers` | `podSelector: {}`, ingress `from` a fixed set of `namespaceSelector`s per port | Adds the permitted sources back for every pod in the namespace. |
| **Pod-scoped allowlist** | `allow-product-grpc`, `allow-inventory-grpc`, `allow-inventory-protected-http`, `peerdb-to-cdc-pooler` | `podSelector` on `app.kubernetes.io/name` (`cnpg.io/poolerName` for the CDC pooler), ingress `from` `namespaceSelector`s | Adds sources back **only for the selected pods**. Other pods in the same namespace (for example PgDog, which also listens on `:9090`) stay behind the deny-all. |

Most namespaces use a single namespace-wide `allow-internal-callers`. A namespace is not always exactly "deny-all + allow-internal-callers":

- `product` runs all three shapes. PgDog also listens on `:9090` there (openmetrics), so a namespace-wide `:9090` allow would hand the metrics port to app callers. The pod-scoped `allow-product-grpc` admits callers only to the service pods themselves. The CDC pooler has a pod-scoped allow of its own, `peerdb-to-cdc-pooler`.
- `inventory` runs **only** pod-scoped allows (`allow-inventory-grpc`, `allow-inventory-protected-http`). A pod there without the `app.kubernetes.io/name: inventory` label receives no ingress at all.

### Who owns the baseline

The baseline `deny-all-ingress` in every `platform.duynhlab.dev/tier: app` namespace is **generated** by the Kyverno `default-deny-networkpolicy` GeneratingPolicy (generateExisting, synchronize, orphanDownstreamOnPolicyDelete). A new app namespace is fenced by default, even before its explicit allow policy lands.

The generator is the **only** owner of that object. Until 2026-09-30 the allow manifests also committed a copy, so Flux and Kyverno fought over one object. Those copies are gone, and `make validate` refuses one for an app-tier namespace.

`identity` is not labelled `tier: app`. Its baseline is a committed `deny-all-ingress`, owned by Flux.

### Enforcement

The policies are implemented and enforced. Flux reconciles the manifests, and **kindnet enforces NetworkPolicy** on the local Kind cluster (K8s 1.35.8). The policies are the active boundary there today: any ingress not explicitly allowed is dropped. No extra CNI (Cilium/Calico) is required.

Enforcement was first verified on Kind K8s 1.34.3 during the bring-up hardening pass. It was re-measured on 1.35.8 on 2026-09-29 (RFC-0032) with a denied and an allowed probe per port:

| Probe | Result |
|-------|--------|
| `user`→`inventory:9090` | closed |
| `user`→`inventory:8080` | closed |
| `order`→`inventory:9090` | open |
| `envoy-gateway`→`inventory:8080` | open |

## Who may call whom

The matrix lists the allowed **ingress** callers per callee namespace, one row per namespace. `envoy-gateway` is the Envoy Gateway proxy fleet and carries the north-south traffic. RFC-0024 P2.3 re-pointed every edge allow to it from the retired `kong` namespace. The other callers mirror the east-west call graph. Ports are TCP.

| Callee ns | Allowed callers (policy) | Why |
|-----------|--------------------------|-----|
| **identity** (Keycloak) | `envoy-gateway` → `:8080`; `monitoring` → `:9000` **and `:8080`** (ADR-062 Grafana OAuth backchannel); the eleven `pkg/authmw` namespaces → `:8080` | The edge serves the `id.duynh.me` route and fetches the JWKS for its `remoteJWKS` SecurityPolicy. VMAgent scrapes the management interface. The eleven `pkg/authmw` services fetch the same JWKS themselves. Details: [the token issuer](#the-token-issuer). |
| **analytics** | `envoy-gateway` → `:8080` | Serves only the staff `/protected/` route. No gRPC port and no in-cluster caller. |
| **user** | `envoy-gateway` → `:8080` | Browser-only today. No service-to-service caller. |
| **product** | `envoy-gateway` → `:8080`; `checkout` → `:9090` (**pod-scoped** `allow-product-grpc`) | Checkout re-validates prices via `product.v1` (RFC-0015). `order` was deliberately **removed** from the gRPC allow: RFC-0021 P4 deleted the saga's product stock activities, and keeping the allow would let a rolled-back build silently reserve stock at product again. DB-tier allows: [table below](#db-tier-allows). |
| **cart** | `envoy-gateway`, `order` → `:8080`; `checkout` → `:9090` | `order` reads the cart during checkout. The checkout service reads it over `cart.v1` gRPC only (RFC-0015), never the HTTP API. |
| **order** | `envoy-gateway` → `:8080`; `checkout` → `:9090` | Browser inbound via the edge. Checkout's confirm handoff calls `order.v1/CreateOrder` (RFC-0015, ADR-018). Order itself calls *out* to cart/shipping/notification/payment/inventory. |
| **checkout** | `envoy-gateway` → `:8080` | gRPC **client** only (cart/product/order/shipping/inventory). Nothing dials into it on `:9090`. The worker takes no app traffic at all. |
| **inventory** | `checkout`, `order`, `product` → `:9090` (**pod-scoped** `allow-inventory-grpc`); `envoy-gateway` → `:8080` (**pod-scoped** `allow-inventory-protected-http`) | East-west inventory is gRPC-only (RFC-0021): checkout's confirm path and the order saga's stock activities reserve stock, and product reads availability (`BatchGetAvailability`, live since RFC-0021 P4). The edge's only HTTP surface is the protected Backoffice route (RFC-0023). |
| **review** | `envoy-gateway`, `product` → `:8080` + `:9090` | `product` aggregates reviews into product details. |
| **notification** | `envoy-gateway`, `order`, `shipping` → `:8080` + `:9090` | Order and shipping publish notifications (order-created, shipment updates). |
| **shipping** | `envoy-gateway`, `order` → `:8080` + `:9090`; `checkout` → `:9090` | `order` looks up and creates shipments. Checkout prices shipping via `shipping.v1/GetQuote` (RFC-0015 P3), gRPC only. |
| **payment** | `envoy-gateway` → `:8080`; `order` → `:9090`; intra-ns `payment` → `:8080` | Payment moves money, so its allows are the tightest. The edge reaches only the HTTP API (private routes + the public webhook receiver), the gRPC money transport admits only the order saga worker, and `mockpay`↔`payment` is fenced intra-namespace (ADR-008). |

**Note:** The matrix is **deny-by-default**. A caller not listed for a callee cannot reach it, even within the cluster. Adding a new east-west call means adding the caller's namespace to the callee's allow policy, not only opening a route at the edge.

Two rows stand out:

- The checkout service is a pure gRPC **client** east-west. Nothing dials into it on `:9090`, while it appears as a `:9090` caller on cart, order, product, shipping, and inventory.
- `payment` is the tightest namespace-wide fence: `envoy-gateway`→`:8080` only, `order`→`:9090` only, plus the intra-namespace `payment`↔`mockpay` pair on `:8080`.

### The token issuer

Keycloak in the `identity` namespace is the token issuer (RFC-0024). Four sources hold an ingress allow into `identity`:

| Source | Port | Why |
|--------|------|-----|
| `envoy-gateway` | `:8080` | The `id.duynh.me` route, and the edge SecurityPolicy `remoteJWKS` fetches of `/realms/duynhlab/protocol/openid-connect/certs`. |
| `monitoring` | `:9000` | Keycloak management and metrics. `:9000` is reachable from `monitoring` alone. |
| `monitoring` | `:8080` | Grafana's `generic_oauth` backchannel, added with [ADR-062](../decisions/adr/ADR-062-staff-groups-sso/). `token_url`/`api_url` hit the in-cluster Service. Without this allow every SSO code exchange dies at kindnet. |
| The eleven service namespaces that run `pkg/authmw` | `:8080` | Their own JWKS fetch. |

The allow for the service namespaces does not widen a boundary casually. [Service communication](../services/communication.md) names the edge check **coarse** and the in-service `pkg/authmw` verifier **authoritative**. `authmw` is fail-closed, so a JWKS it cannot reach rejects every token. Before the allow existed, **every `private` and `protected` route in the cluster answered 401**. The Kind gate's K4.10 row found it, and it is the reason K4.5 onward had never passed on a cluster. The edge check is kept. It is the coarse first pass, not the only one.

`frontend` and `backoffice` are still **not** admitted: they are SPAs, and the browser holds the token.

### DB-tier allows

The DB-hosting namespaces (`platform`, `product`) each host a CloudNativePG cluster. They also allow the operator, the metrics scraper, and the pooler traffic they depend on. Without these allows the operator cannot reach the database pods, and `databases-local` / `apps-local` never reconcile.

| Callee ns | Allowed source | Ports | Why |
|-----------|----------------|-------|-----|
| **platform** | `cloudnative-pg` operator | `:8000` (status), `:5432` | Operator extracts instance status + manages SQL. |
| **platform** | `user`, `notification`, `shipping`, `review` (cross-ns) | `:5432` | Platform apps share `platform-db` via the CNPG PgBouncer `Pooler` `platform-db-pooler-rw` (ADR-026, which replaced `pgdog-platform`). PgBouncer listens on 5432, so runtime and migration traffic use the same port. |
| **platform** | `temporal` (cross-ns) | `:5432` | Temporal server connects **direct** to `platform-db-rw` (no pooler). |
| **platform** | `peerdb` (cross-ns) | `:5432` | PeerDB connects **direct** to its catalog `peerdb_catalog` on `platform-db-rw` (RFC-0030). |
| **platform** | `identity` (cross-ns) | `:5432` | Keycloak connects **direct** to `platform-db-rw`, no pooler (RFC-0022 OQ#8 / ADR-041). |
| **platform** | `openbao` (cross-ns) | `:5432` | OpenBAO database secrets engine rotates the four platform-db runtime passwords (static roles, ADR-025 / ADR-089). |
| **platform** | `pgroles-system` (cross-ns) | `:5432` | pgroles operator applies the PostgresPolicies that own in-database grants (ADR-088). |
| **platform** | intra-namespace | `:5432`, `:8000` | CNPG HA replica WAL streaming + PgBouncer → Postgres + operator status probe. (`:6432` is gone: ADR-026 removed PgDog from `platform`.) |
| **platform** | `monitoring` | `:9187` (postgres exporter), `:9127` (PgBouncer exporter, ADR-026) | VMAgent scrapes the postgres/pooler exporters. |
| **product** | `cloudnative-pg` operator | `:8000` (status), `:5432` | Operator extracts instance status + manages SQL. |
| **product** | `cart`, `order`, `payment`, `checkout`, `inventory` (cross-ns) | `:6432` (PgDog), `:5432` (`product-db-rw`) | Sibling apps use the PgDog pooler for runtime + the primary for migration initContainers. Every runtime, `payment`'s included, reaches PgDog over client TLS (`sslmode=verify-full`, ADR-089). |
| **product** | `openbao` (cross-ns) | `:5432` | OpenBAO database secrets engine rotates the six product-db runtime passwords (static roles, ADR-025 / ADR-089). |
| **product** | `pgroles-system` (cross-ns) | `:5432` | pgroles operator applies the PostgresPolicies that own in-database grants (ADR-088). |
| **product** | `peerdb` (cross-ns, **pod-scoped** `peerdb-to-cdc-pooler`) | `:5432` | PeerDB reads the CDC sources through `product-db-pooler-cdc` only. The database pods admit nothing from `peerdb`. |
| **product** | intra-namespace | `:5432`, `:6432`, `:8000` | CNPG replica WAL streaming + product-service → PgDog + PgDog and the CDC pooler → Postgres + operator status probe. |
| **product** | `monitoring` | `:9187` (postgres exporter), `:9090` (PgDog openmetrics) | VMAgent scrapes the postgres/pooler exporters. |

The diagram shows the same allows, one box per namespace, with the identity tier and the floci KMS pod added. It answers one question: **who may reach the data and identity tier, and on which port.** The app-to-app mesh is in [Allowed ingress](#allowed-ingress).

[![NetworkPolicy allows into the product, platform and identity namespaces and the floci pod, by source namespace and port](diagrams/network-policies.svg)](diagrams/network-policies.svg)

Source: [`security/network-policies.drawio`](diagrams/network-policies.drawio) · [PNG](diagrams/img/network-policies.png)

## Allowed ingress

This section answers one question: **which app-mesh ingress is allowed?** Edges are ingress allows, drawn caller → callee, HTTP `:8080` / gRPC `:9090` only. The DB-tier allows (operator → DB, app → pooler, monitoring → exporter, and `identity`'s `monitoring → :9000` scrape) are in [DB-tier allows](#db-tier-allows) and the matrix.

```mermaid
flowchart LR
    EDGE([Envoy Gateway edge]):::gw
    IDP["identity<br/>(Keycloak)"]:::idp
    USER[user]
    PRODUCT[product]
    CART[cart]
    ORDER[order]
    CHECKOUT[checkout]
    INV[inventory]
    REVIEW[review]
    NOTIF[notification]
    SHIP[shipping]
    PAYMENT[payment]:::pay
    ANALYTICS[analytics]

    %% North-south: the gateway's ingress allows
    EDGE --> USER & PRODUCT & CART & ORDER & CHECKOUT & REVIEW & NOTIF & SHIP & PAYMENT & ANALYTICS
    EDGE -->|"id.duynh.me + remoteJWKS"| IDP
    EDGE -->|":8080 Backoffice only"| INV

    %% The eleven pkg/authmw services fetch the JWKS themselves.
    %% Their verifier is the authoritative one and is fail-closed, so this is not
    %% redundancy with the edge -- without it every private route answers 401.
    USER & CART & ORDER & CHECKOUT & REVIEW & NOTIF & PAYMENT & PRODUCT & INV & SHIP & ANALYTICS -->|":8080 JWKS"| IDP

    %% Staff SSO backchannel (ADR-062): Grafana exchanges the OAuth code and
    %% reads userinfo against the in-cluster Service.
    MON[monitoring] -->|":9000 metrics · :8080 OAuth backchannel"| IDP

    %% East-west business calls
    ORDER -->|read cart| CART
    CHECKOUT -->|":9090 cart.v1"| CART
    CHECKOUT -->|":9090 order.v1 CreateOrder"| ORDER
    CHECKOUT -->|":9090 product.v1 pod-scoped"| PRODUCT
    CHECKOUT -->|":9090 shipping.v1 GetQuote"| SHIP
    CHECKOUT & ORDER & PRODUCT -->|":9090 inventory.v1 pod-scoped"| INV
    PRODUCT -->|aggregate reviews| REVIEW
    ORDER -->|publish| NOTIF
    SHIP -->|publish| NOTIF
    ORDER -->|create shipment| SHIP
    ORDER -->|":9090 pay saga"| PAYMENT

    classDef gw fill:#5b21b6,color:#fff,stroke:#3b0d6e
    classDef idp fill:#b36b00,color:#fff,stroke:#5c3600
    classDef pay fill:#0d5c3d,color:#fff,stroke:#063020
```

What to read from the graph:

- One arrow does **not** exist: nothing → `checkout` on `:9090`. Checkout is a gRPC client, never a server to the mesh.
- The eleven `pkg/authmw` namespaces reach `identity:8080`. Without that allow every authenticated route answers `401`.
- The `pod-scoped` labels mark allows that admit callers only to the service pods (`allow-product-grpc`, `allow-inventory-grpc`), not the whole namespace.
- Internal-audience routes ride these same hops. The NetworkPolicy is the fence, never a route rule.

The next diagram answers the same question, drawn per namespace:

- the gateway's twelve north-south allows (eleven services + identity) collapse into one arrow into the fenced frame;
- east-west calls are drawn caller → callee, with their ports;
- the moving dashes follow the calls.

[![NetworkPolicy: allowed app-mesh ingress between envoy-gateway and the service namespaces, caller to callee](diagrams/app-mesh.svg)](diagrams/app-mesh.svg)

Source: [`security/app-mesh.drawio`](diagrams/app-mesh.drawio) · [PNG](diagrams/img/app-mesh.png)

## On this platform

Kyverno generates the baselines and Flux reconciles the committed allow policies. Together they give each namespace its net allowlist, which kindnet enforces.

```mermaid
flowchart LR
    KY["Kyverno<br/>default-deny-networkpolicy"] -->|generates| DENY["deny-all-ingress<br/>(tier:app namespaces)"]
    FLUX["Flux Kustomization<br/>network-policies-local"] -->|reconciles| ALLOW["allow policies<br/>(one file per namespace)"]
    DENY --> NET["Net allowlist per namespace"]
    ALLOW --> NET
    NET -->|"enforced by kindnet<br/>(K8s 1.35.8)"| EFF["Effective boundary"]
```

| Object | File |
|--------|------|
| Allow policies, one file per callee namespace | [`kubernetes/infra/configs/network-policies/analytics.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/analytics.yaml), [`cart.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/cart.yaml), [`checkout.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/checkout.yaml), [`identity.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/identity.yaml), [`inventory.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/inventory.yaml), [`notification.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/notification.yaml), [`order.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/order.yaml), [`payment.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/payment.yaml), [`platform.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/platform.yaml), [`product.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/product.yaml), [`review.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/review.yaml), [`shipping.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/shipping.yaml), [`user.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/user.yaml) |
| Kustomize entry for the allow policies | [`kubernetes/infra/configs/network-policies/kustomization.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/kustomization.yaml) |
| GeneratingPolicy `default-deny-networkpolicy` (generated baseline) | [`kubernetes/infra/configs/kyverno/cluster-policies/default-deny-networkpolicy.yaml`](repo:homelab/kubernetes/infra/configs/kyverno/cluster-policies/default-deny-networkpolicy.yaml) |
| NetworkPolicy `peerdb-to-cdc-pooler` (CDC pooler) | [`kubernetes/infra/configs/databases/clusters/product-db/cdc/pooler.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/cdc/pooler.yaml) |
| NetworkPolicy `floci-allow-openbao` (secrets tier) | [`kubernetes/infra/controllers/secrets/floci/networkpolicy.yaml`](repo:homelab/kubernetes/infra/controllers/secrets/floci/networkpolicy.yaml) |
| Flux Kustomization `network-policies-local` (reconciliation) | [`kubernetes/clusters/local/network-policies.yaml`](repo:homelab/kubernetes/clusters/local/network-policies.yaml) |
| Edge isolation sweep (verification) | [`scripts/edge-isolation-sweep.sh`](repo:homelab/scripts/edge-isolation-sweep.sh) |

**Allow policies.** The files cover the **11 service namespaces** plus `platform` (DB tier) and `identity` (Keycloak). Most files carry one `allow-internal-callers`. `product` and `inventory` add the pod-scoped policies described in [the three policy shapes](#the-three-policy-shapes). Only `identity.yaml` commits a `deny-all-ingress`. Every other baseline is generated.

**Generated baseline.** The GeneratingPolicy generates `deny-all-ingress` into every `tier: app` namespace (the 11 service namespaces + `platform`) and is their sole owner. Measured on Kind on 2026-09-30: a deleted baseline is back in ~1 s, and a newly labelled namespace gets one in ~1 s. `identity` is not `tier: app` and relies on its committed baseline.

**CDC pooler policy.** `peerdb-to-cdc-pooler` ships with the CDC pooler in the `databases-local` wave, not with the other allow policies.

**Secrets-tier policy.** `floci-allow-openbao` lives in namespace `openbao` and is pod-scoped to the floci KMS emulator. Only pods in the `openbao` namespace may reach `:4566`. Anyone who can reach floci can decrypt OpenBAO's root key.

**Reconciliation.** The Flux Kustomization `network-policies-local` sets `path: ./configs/network-policies`, `prune: true`, `wait: true` and `dependsOn: controllers-local`, because the namespaces must exist first. `databases-local` depends on this Kustomization, so operators initialise behind an already-fenced network.

**Verification.** `scripts/edge-isolation-sweep.sh` guards the edge allow list. Manifest mode greps the policy file of each namespace in the `EDGE_ALLOWS` list of the script for its expected `envoy-gateway` allow. `analytics` is not in that list, so check its file by hand. A missed file is a silent traffic blackhole: the route resolves, the pod is healthy, and every request times out at the CNI. `--live` mode TCP-probes each backend port from a pod in the `envoy-gateway` namespace.

### How the identity allow list is scoped

The list of `pkg/authmw` namespaces admitted to `identity` on `:8080` first held seven. It was scoped by enumerating the Deployments that carried `OIDC_JWKS_URL`, and it excluded `product`/`shipping`/`inventory` as having "no in-service verifier". That was corrected on 2026-08-22: all three build `pkg/authmw` in `cmd/main.go`. What they lacked was the env pair, so they used compiled defaults pointing at the public host. The list follows the services that build `pkg/authmw`, which now include `analytics`, not the manifests that set a variable.

### Add or change an allowed caller

1. Edit the **callee's** file under [`kubernetes/infra/configs/network-policies/`](repo:homelab/kubernetes/infra/configs/network-policies/). Add a `namespaceSelector` for the caller's namespace under the right allow policy: the namespace-wide `allow-internal-callers`, or the pod-scoped policy if the callee fences per pod like `product`/`inventory`.
2. Run `make validate`, then `make flux-push` (or `make sync`). Flux reconciles. Run `scripts/edge-isolation-sweep.sh` when the edge allow list changes.
3. Update the [caller matrix](#who-may-call-whom) and the [topology diagram](#allowed-ingress) on this page.

## Limits

| Item | Limit |
|------|-------|
| mTLS on the gRPC port | Not wired. The gRPC callees (`shipping`, `review`, `notification`, `cart`, `order`, `product`, `inventory`, and `payment`, the latter `:9090` from `order` only) fence `:9090` alongside `:8080`, but the services use plaintext `insecure` credentials today. mTLS is the remaining Phase-3 item, deferred until it is wired app-side. cert-manager config lands with that. |
| Egress | Not fenced. Policies are ingress-only, so egress (including kube-dns) is unfenced today. Egress fencing is out of scope for now. |
| Metrics scrape paths | Allowed on ingress only. The scrape paths (monitoring → `:9187`/`:9127`/`:9090`, and → Keycloak `:9000`) already have allow rules. |

## Related

- [Policy catalog](../security/policy-catalog.md): the Kyverno catalog, including the policy that generates the baseline.
- [Audience segments](../services/communication.md#audience-segments): what `internal`, `private` and `protected` mean for a route.
- [gRPC security](../services/communication.md#security): the `:9090` caller fences from the services' side.
- [ADR-062](../decisions/adr/ADR-062-staff-groups-sso/): the staff SSO decision behind the `monitoring` → `identity:8080` allow.
