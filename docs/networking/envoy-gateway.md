---
type: explanation
summary: "Envoy Gateway translates Gateway API routes and policies into proxy configuration."
verified: "2026-12-30 homelab@95b11f43"
---

# Envoy Gateway

Envoy Gateway is the platform edge: a Gateway API control plane that compiles declarative routing and policy resources into Envoy configuration, and the one component every external request passes through before it reaches a service. This page is for anyone who adds a route or a policy, or who needs to know what the edge checks. It leaves out the procedures, which are in [Change and verify Envoy Gateway](envoy-gateway-operations.md), and certificate mechanics, which are in [cert-manager](cert-manager.md).

## Why it exists

The north-south edge has to answer four questions on every request, and the
platform wants those answers in git rather than in a running process:

1. **Does this path exist?** Routing is an allowlist, not a default. A path with
   no route is a 404 from the edge, and nothing behind it is contacted.
2. **May this caller proceed?** On a guarded route the edge validates the token before
   it forwards the request, so an unauthenticated request never reaches the service.
3. **Is this request within its budget?** Body size and request rate are capped
   at the edge, where a rejection costs one proxy decision.
4. **What happened?** Every request produces a span and a structured log line
   from the proxy's own point of view, independent of what any service reports.

Envoy answers all four, and Envoy Gateway is the piece that lets those answers
be *declared*: Gateway API resources in, Envoy configuration out, reconciled
continuously.

## How it works

### The resource model

Six kinds, in two groups. Gateway API defines the routing skeleton; Envoy
Gateway's extension APIs supply what the skeleton cannot express.

Blue is Gateway API, portable across implementations. Purple is an Envoy Gateway
extension kind. Solid arrows point from a resource to the resource it names.

```mermaid
flowchart TD
  gc["GatewayClass<br/>platform"]
  ep["EnvoyProxy: platform<br/>infrastructure + telemetry"]
  gw["Gateway: platform<br/>listeners"]
  cors["SecurityPolicy: cors-policy<br/>CORS baseline"]
  hr["HTTPRoute<br/>path matches, one per surface"]
  jwt["SecurityPolicy: jwt-edge + jwt-edge-staff<br/>edge JWT, two realms (ADR-050)"]
  cidr["SecurityPolicy: admin-cidr-internal<br/>admin-surface client-CIDR fence"]
  btp["BackendTrafficPolicy: btp-api + btp-admin<br/>rate limit + body cap"]
  be["Service backendRefs (cluster)<br/>Backend FQDN (compose only)"]
  svc["application services + platform UIs"]

  gc -->|"parametersRef<br/>namespace load-bearing"| ep
  gw -->|gatewayClassName| gc
  hr -->|"parentRefs + sectionName"| gw
  hr -->|backendRefs| be
  be --> svc
  cors -->|targetRefs| gw
  jwt -->|targetRefs| hr
  cidr -->|targetRefs| hr
  btp -->|targetRefs| hr

  classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  class gc,gw,hr edge
  class ep,be,cors,jwt,cidr,btp platform
  class svc service
```

The diagram names the cluster objects. The local `EnvoyProxy` is called
`platform-edge`. Counts live in [Resource inventory](#resource-inventory), which is one
table per kind and can be checked against the manifests in a single pass.

**GatewayClass** names the controller that will act on a Gateway, and, through
`parametersRef`, the implementation config to act with. **Gateway** declares
listeners: protocol, port, and which namespaces may attach routes.
**HTTPRoute** attaches to a listener and maps matches to backends.

The extensions fill three gaps. **EnvoyProxy** describes the proxy itself
(replicas, resources, telemetry): things Gateway API deliberately leaves to
implementations. **Backend** names an upstream by FQDN, for environments with no
Kubernetes `Service` to reference. **SecurityPolicy** and
**BackendTrafficPolicy** are policy attachments: they carry authentication,
CORS, rate limiting, and body caps, and they bind to a target by reference
rather than being embedded in the route.

#### Policy attachment, and the two rules that surprise people

Policies attach by `targetRefs` and compose *hierarchically*: Gateway-level
policy forms a baseline, route-level policy refines it. Two behaviours follow
that are worth knowing before writing a second policy:

- **A route-level policy of the same kind replaces the Gateway-level one by
  default.** It does not layer. Setting `mergeType: StrategicMerge` is what
  makes the route policy merge onto the baseline instead. Without it, attaching
  a route-level `SecurityPolicy` for JWT silently removes that route's inherited
  CORS.
- **Two policies of the same kind on the same target do not merge at all.** The
  conflict is resolved by creation order (oldest wins), and the loser is
  reported as not-accepted in its status. A second policy contributes nothing,
  quietly.

### Two control planes, one dialect

The platform runs Envoy Gateway in both of its provider modes. This is the
single most useful property of the component here: the local release gate and the
cluster edge consume *the same resource dialect*, so a routing or policy mistake
is found on a laptop rather than in a cluster.

```mermaid
flowchart LR
  subgraph cl["Cluster — Kubernetes provider"]
    kapi[("Kubernetes API")]
    cp1["Envoy Gateway<br/>controller"]
    dp1["Envoy Deployment<br/>2 replicas"]
    ksvc["Service references"]
  end
  subgraph lo["local-stack — standalone provider"]
    files[("YAML files<br/>/config")]
    cp2["Envoy Gateway<br/>binary"]
    dp2["Envoy child process<br/>same container"]
    bfqdn["Backend FQDN<br/>endpoints"]
  end

  kapi -->|watch| cp1
  cp1 -->|xDS| dp1
  ksvc --> dp1
  files -->|watch| cp2
  cp2 -->|xDS| dp2
  bfqdn --> dp2

  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  class cp1,cp2 platform
  class dp1,dp2 edge
  class kapi,files,ksvc,bfqdn data
```

The differences are confined to where resources come from and how the data plane
is supervised:

| Aspect | Kubernetes provider | Standalone provider |
|--------|--------------------|--------------------|
| Resource source | Kubernetes API, watched | Files, watched (`provider.custom.resource.file.paths`) |
| Data plane | `Deployment` the controller manages | Child process of the control-plane container |
| Upstream reference | `Service` in `backendRefs` | `Backend` with `fqdn` endpoints |
| Namespaces | Real | All namespace-less resources land in one default namespace |
| Maturity | Stable | **Experimental upstream**, suitable for a local gate, not for production |

Standalone mode needs `extensionApis.enableBackend: true`, or the `Backend` kind
stays unimplemented and every route resolves to nothing.

### Request path

```mermaid
sequenceDiagram
  participant B as Browser / curl
  participant E as Envoy (edge)
  participant K as Keycloak realm
  participant S as Service
  participant C as OTel Collector

  B->>E: OPTIONS /checkout/v1/private/... (preflight)
  E-->>B: 204 — CORS filter answers before authentication
  Note over E,K: JWKS fetched and refreshed by the proxy,<br/>not provisioned into it
  E->>K: GET /protocol/openid-connect/certs
  B->>E: POST /checkout/v1/private/... + Bearer token
  E->>E: jwt_authn verifies signature, issuer, expiry
  E->>E: local rate limit + 10Mi body cap
  E->>S: forward, injecting traceparent + x-request-id
  S-->>E: response
  E-->>B: response + X-RateLimit-* headers
  E->>C: OTLP gRPC span (edge is the trace root)
  E->>E: JSON access log line to stdout
```

Filter order is the part to internalise: **CORS answers preflights before
`jwt_authn` runs**. That ordering is required rather than convenient: a browser
preflight carries no `Authorization` header by definition, so authentication
ahead of CORS would reject every preflight and the real request would never be
sent.

### Routing is audience-scoped

A service path names one of four audiences: `/public/` (anonymous), `/private/`
(signed-in customer), `/protected/` (staff) and `/internal/` (east-west only).
The edge publishes the first three and **must never publish the fourth**. Some internal
endpoints take the target user from the path, and some accept writes with no
authentication of their own, because their only intended caller is another
service inside the network.

This makes the route prefix itself a security boundary. Each `PathPrefix`
therefore stops *after* the audience segment (`/cart/v1/private`, never
`/cart/`). Gateway API's segment-wise matching is what makes this safe:
`/cart/v1/private` matches that segment and its children but never
`/cart/v1/privatefoo`. A request to any `/internal/` path matches no route at
all, which is why it is answered `404` by the edge. The audit asserts exactly
that, and distinguishes it from a service's own 404 by the empty `route_name`
in the access log.

### Telemetry the edge produces

The edge is a first-class telemetry producer, more than a hop that requests pass
through. Three signals, each with a detail that matters:

**Traces.** The edge is the trace **root** (the first span of every
browser-driven trace), and it propagates W3C `traceparent` to the upstream, so
the service's span is parented rather than starting a second disconnected trace.
The sampler is `ParentBased`, so `samplingRate` only decides what the edge does
when *it* starts a trace; an already-sampled inbound trace is always honoured.
The `service.name` of its spans is not configured anywhere: Envoy Gateway derives it from the
Gateway's identity as `<gateway>.<namespace>`. Discover that value rather than
assuming it, because renaming the Gateway changes it.

The tracing provider speaks **OTLP gRPC only**. The Go services all export over
OTLP HTTP, so a collector configured for HTTP alone serves the entire fleet
perfectly while giving the edge nowhere to send anything, with no error on the
request path. Both receivers must be enabled.

**Access logs.** A custom JSON format, because field *names* are a contract that
log pipelines and dashboards select on. Two fields do the diagnostic work:
`response_flags` (how Envoy itself disposed of the request: `UAEX` denied by an
auth filter, `UF`/`UC` upstream connect failure, `NR` no route, `-` upstream
answered normally) and `route_name`/`upstream_cluster`, which carry the matched
route's identity into the log line.

**Metrics.** Envoy's Prometheus endpoint exposes proxy-internal stats. RED
metrics for edge traffic are derived downstream from spans by the collector's
spanmetrics connector, so the two are complementary rather than redundant.

### Signals, and who consumes them

| Signal | Producer | Pipeline | Consumer |
|--------|----------|----------|----------|
| Traces | Envoy, `ParentBased(TraceIDRatio)`, 50 % cluster baseline, 100 % local | OTLP **gRPC** → otel-collector | VictoriaTraces + ClickHouse; spanmetrics connector derives edge RED |
| Access logs | Envoy, custom JSON | Two sinks: stdout (`File`) for `kubectl logs`, and OTLP → collector ([ADR-060](../decisions/adr/ADR-060-envoy-access-log-transport/)) | ClickHouse only. The collector filters these lines out of its VictoriaLogs pipeline (ADR-061) |
| Metrics | Envoy Prometheus stats endpoint | VMAgent scrape | VictoriaMetrics |

Consumers that exist today:

- **Dashboards:** "Envoy Gateway — Edge Overview" (uid `eg-edge`), plus four
  vendored upstream boards under
  `configs/observability/grafana/dashboards/envoy-gateway/` (Gateway Global,
  Envoy Global, Envoy Clusters, Resources Monitor).
- **Recording rules:** 10, all prefixed `edge:` or `edge_cluster:`
  (`edge:rq_5xx_ratio:rate5m`, `edge:latency_ms:p95_5m`, …). Alerts and
  dashboards read the rules, not raw stats, so a stat rename is a one-file fix.
- **Alerts:** 16 in
  `prometheusrules/envoy-gateway/alerts.yaml`, catalogued in
  [alert-catalog.md § Envoy Gateway edge](../observability/alerting/alert-catalog.md#envoy-gateway-edge): `EdgeDown`,
  `Edge5xxRatioHigh`/`Critical`, `EdgeLatencyP95High`/`Critical`,
  `EdgeNoTraffic`, `Edge429RatioHigh`, `EdgeUpstreamUnhealthy`,
  `EdgeUpstreamNoHealthyEndpoints`, `EdgeUpstreamTimeoutRatioHigh`,
  `EdgeCertExpiringSoon`/`EdgeCertExpired`,
  `EdgeJWKSFetchFailing`, `EdgeAuthDeniedRatioHigh`,
  `EnvoyGatewayControllerDown`, `EnvoyGatewayReconcileErrors`.
- **Runbooks:** 13 under
  [`runbooks/envoy-gateway/`](../runbooks/envoy-gateway/README.md);
  the `High`/`Critical` pairs share one runbook each.

Two of those alerts guard quiet failures: `EdgeJWKSFetchFailing` watches the
key fetch that every guarded route depends on, and
`EdgeNoTraffic` catches the silent-misconfiguration class where the edge serves
200s while emitting nothing. A third joined them on 2026-09-08:
`EdgeUpstreamTimeoutRatioHigh` is the checkout CPU-limit incident expressed as a
metric: one route's backend crossing the 15 s `requestTimeout` served 504/UT
while the edge-wide 5xx ratio never moved, so no alert fired. The cert pair from
the same audit covers the hop cert-manager cannot see: a renewed Secret that
never reaches the fleet over SDS leaves the `Certificate` Ready and the listener
on the old certificate.

## Design decisions

Constraints that are already recorded in the design records, repeated here
because each one has bitten a change to this directory.

**Envoy Gateway is the edge, and Gateway API is the config model**
([ADR-044](../decisions/adr/ADR-044-envoy-gateway-platform-edge/), superseding
ADR-006's Kong binding). Two amendments to that ADR are live constraints today:

- **CRDs are delivered as vendored manifests with Flux server-side apply, not
  Helm.** The CRD Helm release Secret measured ~2.06 MB at v1.8.3 against a 1 MiB
  ceiling, and client-side `kubectl apply` hit the 256 KB annotation limit. The
  accepted cost is several megabytes of generated YAML in git.
- **Adding `mergeType` to `cors-policy`, or re-targeting any merging policy at
  the `Gateway`, is an admission failure** since the v1.9.0 / Gateway API v1.6.1
  bump. The Gateway-level baseline stays as it is.

**Rate limiting is local token buckets, not a global rate-limit service**
([ADR-045](../decisions/adr/ADR-045-local-first-edge-rate-limiting/)). No RLS, no
Redis at the edge, so there is no stateful edge component and a whole class of
failure cannot occur. The honest cost: a bucket is **per instance and
aggregate**, not per caller, so with 2 replicas the effective ceiling is double
the configured number and one noisy client can consume another's budget. The
cluster sizing was raised 2/s → 25/s per instance on 2026-08-22 after the original
number turned out to compare two incomparable things; `scripts/k6/ratelimit.js`
now asserts it. The local edge runs one instance with 50/s, so both edges have
the same ceiling.

**Exactly one selector-less rate-limit rule per policy.** A rule without
`clientSelectors` is the catch-all descriptor. Two of them are a duplicate, the
policy is refused, and a refused `BackendTrafficPolicy` becomes a 500 direct
response on **every** route it targeted.

**The edge does not verify the audience.** No `SecurityPolicy` declares
`audiences`, deliberately: the edge is a coarse pre-check and `pkg/authmw` is
authoritative, so the edge must never reject a token the services would accept.
The contract is owned by [identity.md](../services/identity.md#two-layers-and-what-each-one-actually-checks).

**The OIDC filter is not adopted.** Envoy Gateway can drive the whole
Authorization Code flow at the edge; the browser does it instead via
`keycloak-js` ([ADR-043](../decisions/adr/ADR-043-oidc-browser-workload-trust/)),
which keeps the edge stateless and session-free.

**The local gate runs the same dialect, and that was a conditional decision**
([ADR-046](../decisions/adr/ADR-046-e2e-gate-kind-fallback/), `Adoption:
Complete`). The standalone-spike arm was taken and passed, so the E2E gate stayed
on compose and the second config dialect (a 283-line `kong.yml`) is gone. The
Kind-fallback arm was never needed.

## On this platform

| Object | File |
|---|---|
| Local resources | [`local-stack/gateway/eg/`](repo:homelab/local-stack/gateway/eg/) |
| Cluster resources | [`kubernetes/infra/configs/envoy-gateway/`](repo:homelab/kubernetes/infra/configs/envoy-gateway/) |
| E2E release audit | [`local-stack/docs/e2e-audit.md`](repo:homelab/local-stack/docs/e2e-audit.md) |

The deployed edge, in summary:

| Component | Configuration |
|------|-------|
| Control plane | Envoy Gateway v1.10.1, on the cluster (chart digest-pinned) and on the local standalone edge (compose image digest-pinned) |
| Data plane | Envoy proxy, configured over xDS by the control plane |
| API surface | Gateway API standard channel, bundle-version `v1.6.1` (`GatewayClass`, `Gateway`, `HTTPRoute`) + Envoy Gateway extensions (`Backend`, `EnvoyProxy`, `SecurityPolicy`, `BackendTrafficPolicy`) |
| Cluster config | `kubernetes/infra/configs/envoy-gateway/`, Kubernetes provider, 2 replicas, NodePort 30080/30443 |
| Local config | `local-stack/gateway/eg/`, standalone provider, one Envoy child process, published on `:8080`; `envoyproxy/gateway:v1.10.1` (bumps ride the compose E2E audit) |
| Edge authentication | `SecurityPolicy.jwt` with `remoteJWKS` against **two realms**: `duynhlab` (customer `/private/` surfaces) and `duynhlab-staff` (Backoffice `/protected/` surfaces, ADR-050); no key material in git |
| Edge telemetry | OTLP **gRPC** traces, JSON access log on **two** sinks, stdout (`File`) and OTLP to the collector ([ADR-060](../decisions/adr/ADR-060-envoy-access-log-transport/)), Prometheus stats endpoint |
| Edge `service.name` in traces | Derived as `<gateway>.<namespace>`: `platform.envoy-gateway` on the cluster, `platform.envoy-gateway-system` locally |
| Resources | 40 HTTPRoutes defined / **36 reconciled** (`routes/mcp.yaml` disabled) + 34 policy objects, [inventory](#resource-inventory) |
| Design records | [ADR-044](../decisions/adr/ADR-044-envoy-gateway-platform-edge/) (edge) · [ADR-045](../decisions/adr/ADR-045-local-first-edge-rate-limiting/) (rate limiting) · [ADR-046](../decisions/adr/ADR-046-e2e-gate-kind-fallback/) (the gate), see [Design decisions](#design-decisions) |

**Verified:** local edge end-to-end on 2026-08-12: root span, trace continuity, access log field set, edge JWT 401/200.

**Cluster status:** the edge reconciles on Kind and passed the end-to-end Kind gate on 2026-09-29, with every HTTPRoute and policy Accepted and the Gateway Programmed. Later runs are in the [Kind audit history](repo:homelab/docs/operations/kind-e2e-audit.md#kind-audit-history).

### Resource inventory

Verified against `kubernetes/infra/configs/envoy-gateway/`. Every count here is a
`grep` away from being re-checked. Do that rather than trusting the number.

#### Core resources

| Object | File | What it fixes |
|--------|------|---------------|
| `GatewayClass platform` | `gatewayclass.yaml` | One class, one Gateway; `parametersRef` points at the `EnvoyProxy`. **The `namespace` field there is load-bearing** |
| `EnvoyProxy platform` | `envoyproxy.yaml` | Data-plane shape: 2 replicas + PDB `minAvailable: 1`, NodePort 30080/30443, JSON access log, OTLP tracing at 50 % (cluster baseline; 100 % on Kind), Prometheus stats |
| `Certificate platform-edge-tls` | `certificate.yaml` | The wildcard edge certificate, see [TLS](#tls-at-the-edge) |
| `Gateway platform` | `gateway.yaml` | Two listeners on `*.duynh.me`: `http:80` and `https:443` (Terminate) |
| `HTTPRoute https-redirect` | `gateway.yaml` | Attaches to the `http` listener only, and 301s everything to HTTPS |
| `Service edge` | `edge-service.yaml` | **Stable in-cluster name for the proxy fleet** (ADR-062): the EG-generated Service is name-hashed, so nothing in git can reference it; this one selects the same pods and forwards `443 → 10443` |
| `ConfigMap kube-system/coredns` | `coredns.yaml` | The **issuer hairpin**: a `rewrite` maps `id.duynh.me` → `edge.envoy-gateway.svc` so pods can reach the public issuer (OpenBAO's `oidc_discovery_url` cannot split URLs) |

**The CoreDNS row deserves a second look.** It is the one object here that
lives outside this namespace and outside Gateway API. kubeadm creates that
ConfigMap at cluster init; Flux takes it over by server-side apply (the file
carries the live-captured default Corefile verbatim plus one `rewrite stop`
block, and CoreDNS's default `reload` plugin picks edits up without a
restart). On a rebuild kubeadm writes its default again and Flux converges it
back within one reconcile. Split-horizon DNS is the whole trick: in-cluster,
`id.duynh.me` *is* the edge.

#### Routes

**40 HTTPRoutes are defined; 36 reconcile.** The four in `routes/mcp.yaml` are
commented out of `kustomization.yaml` (disabled 2026-08-21 with `mcp-local`).
Their backends are gone, so leaving them active would resolve a route and then
503.

| File | Routes | Hostnames | Edge JWT | Rate limit | CIDR fence |
|------|:-----:|-----------|:--------:|:----------:|:----------:|
| `routes/api.yaml` | 19 | `gateway.duynh.me` | 14 of 19 | `btp-api` on the 12 public and private routes, none on the 7 `/protected/` routes | N/A |
| `routes/monitoring.yaml` | 8 | `grafana`, `vmui`, `vmalert`, `karma`, `victoriatraces`, `pyroscope`, `logs`, `slo` | N/A | `btp-admin` | ✅ |
| `routes/infra.yaml` | 4 | `ui`, `source`, `openbao`, `kyverno` | N/A | `btp-admin` | ✅ |
| `routes/frontend.yaml` | 1 | `local.duynh.me` | N/A | N/A | N/A |
| `routes/backoffice.yaml` | 1 | `backoffice.duynh.me` | N/A | N/A | N/A |
| `routes/keycloak.yaml` | 1 | `id.duynh.me` | N/A | N/A | N/A |
| `routes/temporal.yaml` | 1 | `temporal.duynh.me` | N/A | N/A | N/A |
| `gateway.yaml` | 1 | `*.duynh.me` (`http` listener) | N/A | N/A | N/A |
| `routes/mcp.yaml` | 4 | `vm-mcp`, `vl-mcp`, `flux-mcp`, `grafana-mcp` | N/A | `btp-admin` | ✅ |

The last row is **not reconciled**. `frontend`, `backoffice`, `id` and
`temporal` carrying no fence and no limit is deliberate in each case: the first
two are static assets, Keycloak owns its own security headers and must be
publicly reachable, and `temporal-ui` is recorded as an accepted exception in its
own file.

#### The API surface

The 19 API routes, and which realm guards each. This is the table to read before
changing a prefix: the prefix *is* the security boundary
([Routing is audience-scoped](#routing-is-audience-scoped)).

| Route | Namespace | Path prefix | Edge JWT |
|-------|-----------|-------------|----------|
| `api-user-public` | user | `/user/v1/public` | none, anonymous |
| `api-product` | product | `/product/v1/public` | none, anonymous |
| `api-review-public` | review | `/review/v1/public` | none, anonymous |
| `api-shipping` | shipping | `/shipping/v1/public` | none, anonymous |
| `api-payment-webhooks` | payment | `/payment/v1/public/payments/webhooks` | none, **HMAC over the raw body is the credential** |
| `api-user-private` | user | `/user/v1/private` | `duynhlab` |
| `api-cart` | cart | `/cart/v1/private` | `duynhlab` |
| `api-order` | order | `/order/v1/private` | `duynhlab` |
| `api-review-private` | review | `/review/v1/private` | `duynhlab` |
| `api-notification` | notification | `/notification/v1/private` | `duynhlab` |
| `api-payment-private` | payment | `/payment/v1/private` | `duynhlab` |
| `api-checkout-private` | checkout | `/checkout/v1/private` | `duynhlab` |
| `api-user-protected` | user | `/user/v1/protected` | `duynhlab-staff` |
| `api-product-protected` | product | `/product/v1/protected` | `duynhlab-staff` |
| `api-inventory-protected` | inventory | `/inventory/v1/protected` | `duynhlab-staff` |
| `api-order-protected` | order | `/order/v1/protected` | `duynhlab-staff` |
| `api-payment-protected` | payment | `/payment/v1/protected` | `duynhlab-staff` |
| `api-shipping-protected` | shipping | `/shipping/v1/protected` | `duynhlab-staff` |
| `api-analytics-protected` | analytics | `/analytics/v1/protected` | `duynhlab-staff` |

No `/protected/` route has a `BackendTrafficPolicy` on the cluster: no rate
limit, no body cap, and no timeout, retry or health check set at the edge. The
local edge attaches `btp-api` to all 19 routes, so the two edges differ here.

Every one of the 19 also carries a `ResponseHeaderModifier` security-headers
filter (`nosniff`, `strict-origin-when-cross-origin`, `X-Frame-Options: DENY`,
HSTS). The UI routes send the same set, with two exceptions. `keycloak` has no filter,
because Keycloak sets its own headers. `backoffice` sends `X-Frame-Options:
SAMEORIGIN` plus `Content-Security-Policy: frame-ancestors 'self'`: keycloak-js
`check-sso` loads `/silent-check-sso.html` in a same-origin iframe on every
reload with a live session, and `DENY` blocks that frame and leaves the portal
blank.

#### Policies

**34 policy objects.** Policy `targetRefs` are same-namespace only, which is why
one logical policy appears once per namespace rather than once overall. The
repeated names below are not duplicates.

| Kind | Name | Count | Attaches to | Carries |
|------|------|:-----:|-------------|---------|
| `SecurityPolicy` | `cors-policy` | 1 | the **Gateway** | The CORS baseline every route inherits; exposes `X-RateLimit-*` so the SPA can read its quota |
| `SecurityPolicy` | `jwt-edge` | 7 | customer `/private/` routes | `remoteJWKS` against realm `duynhlab` |
| `SecurityPolicy` | `jwt-edge-staff` | 7 | staff `/protected/` routes | `remoteJWKS` against realm `duynhlab-staff` (ADR-050) |
| `SecurityPolicy` | `admin-cidr-internal` | 5 | admin UI routes in `monitoring`, `flux-system`, `rustfs`, `openbao`, `policy-reporter` | `defaultAction: Deny` + a private/in-cluster allow list |
| `BackendTrafficPolicy` | `btp-api` | 9 | the public and private API routes, per namespace (none in `analytics` or `inventory`, which have only a `/protected/` route) | Local rate limit 25/s **per instance**, 10Mi body cap, retries, timeouts, active + passive health checks |
| `BackendTrafficPolicy` | `btp-admin` | 5 | the same 5 admin namespaces | Local rate limit 600/min per instance |

All 14 JWT policies and all 5 CIDR policies set `mergeType: StrategicMerge`.
Without it they would silently drop the inherited CORS baseline. No JWT policy
declares `audiences`; that is deliberate and explained in
[Design decisions](#design-decisions).

#### TLS at the edge

One `Certificate`, `platform-edge-tls`, covers the whole edge: commonName
`duynh.me` with dnsNames `duynh.me` and `*.duynh.me`, ECDSA P-256,
`rotationPolicy: Always`, 90-day duration renewed 15 days out. The `https`
listener references the resulting Secret.

The issuer differs by environment and that difference is a **patch, not a second
manifest**: the base names `letsencrypt-prod`, and
`clusters/local/envoy-gateway-config.yaml` patches it to the self-signed
`homelab-ca` because Kind has no real `duynh.me` zone for an ACME DNS-01
challenge to complete against. Certificate mechanics, trust distribution, and
rotation live in [cert-manager.md](cert-manager.md), not here.

#### Flux position

```text
gateway-api-crds-local ─┐
cert-manager-local ─────┴─→ envoy-gateway-local ─┐
cert-manager-local ──────────────────────────────┤
keycloak-local ──────────────────────────────────┴─→ envoy-gateway-config-local ─┐
secrets-local ───────────────────────────────────────────────────────────────────┴─→ openbao-oidc-config-local
```

`envoy-gateway-config-local` waits on **cert-manager** (the listener needs its
Secret) and on **keycloak-local** (every JWT policy carries a `remoteJWKS` URL:
configuring the edge before the JWKS endpoint resolves would fail every guarded
route closed). It also owns the local-only patches: the `homelab-ca` issuer
swap, 100 % trace sampling, and the node selector and toleration that keep Envoy
on the control-plane node, where Kind maps the host ports. **`openbao-oidc-config-local`** hangs off it
(ADR-062): that Job's `auth/oidc/config` write makes OpenBAO fetch the
discovery document through the CoreDNS hairpin above, so the edge must be
serving first. Full graph: [Flux waves](../platform/flux-waves.md#waves).

## Limits

| Item | Limit |
|---|---|
| Staff API routes | No `BackendTrafficPolicy` targets the seven `/protected/` routes on the cluster |
| Rate limit scope | A bucket is per instance and aggregate, not per caller. With 2 replicas the effective ceiling is double the configured number |
| Audience check | The edge does not verify the audience. `pkg/authmw` is authoritative |
| Standalone provider | Experimental upstream. Suitable for a local gate, not for production |
| `routes/mcp.yaml` | Its four routes are defined but not reconciled |

## Related

### On this site

- [Change and verify Envoy Gateway](envoy-gateway-operations.md), the change procedure, the verification checks and the failure modes
- [`docs/services/communication.md`](../services/communication.md), edge exposure and the per-service contracts
- [`docs/services/identity.md`](../services/identity.md), the token contract the edge pre-checks and the services enforce
- [Keycloak (platform)](../security/keycloak.md), the JWKS endpoint every JWT policy depends on
- [cert-manager](cert-manager.md), how `platform-edge-tls` is issued and trusted
- [kind-e2e-audit.md](repo:homelab/docs/operations/kind-e2e-audit.md), the cluster twin of the compose gate
- [Alert catalog § Envoy Gateway edge](../observability/alerting/alert-catalog.md#envoy-gateway-edge) · [edge runbooks](../runbooks/envoy-gateway/README.md)
- Design records: [RFC-0024](../decisions/rfc/RFC-0024/) · [ADR-044](../decisions/adr/ADR-044-envoy-gateway-platform-edge/) (the edge) · [ADR-045](../decisions/adr/ADR-045-local-first-edge-rate-limiting/) (rate limiting) · [ADR-046](../decisions/adr/ADR-046-e2e-gate-kind-fallback/) (the gate) · [ADR-050](../decisions/adr/ADR-050-separate-staff-identity-realm/) (staff realm) · [ADR-060](../decisions/adr/ADR-060-envoy-access-log-transport/) (access-log transport)

### External references

- [Envoy Gateway documentation](https://gateway.envoyproxy.io/docs/), upstream
- [Gateway API](https://gateway-api.sigs.k8s.io/), the portable API this builds on
