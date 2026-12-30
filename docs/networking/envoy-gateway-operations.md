---
type: how-to
summary: "Change edge routing and policies and verify the resulting data plane."
verified: "2026-12-30 homelab@95b11f43"
---

# Change and verify Envoy Gateway

This page shows how to change a route or a policy on the cluster edge or the local standalone edge, and how to prove that the edge still behaves. It is for anyone who edits the edge resources. It leaves out how the edge works and why, which is in [Envoy Gateway](envoy-gateway.md).

## Steps

1. Edit the resources: `kubernetes/infra/configs/envoy-gateway/` for the
   cluster, `local-stack/gateway/eg/` for local. Adding a file locally means
   adding it to `paths` in `standalone.yaml`; the file provider parses every
   non-hidden file in a watched directory as Gateway API YAML, so the control
   plane's own config cannot live in a watched directory.
2. `make validate`.
3. Bring the local stack up and run the
   E2E release audit (`local-stack/docs/e2e-audit.md`). Route and policy
   changes are exactly what its Phase A and Phase C rows exist to catch;
   validation alone has never caught any of the
   [failure modes](#failure-modes-worth-knowing).
4. Keep the two environments' field names and route names aligned. A log field
   or route name that means different things in the two places makes every
   cross-environment comparison unreliable.

## Where it lives

| Object | File |
|---|---|
| Cluster resources | [`kubernetes/infra/configs/envoy-gateway/`](repo:homelab/kubernetes/infra/configs/envoy-gateway/) |
| Local resources | [`local-stack/gateway/eg/`](repo:homelab/local-stack/gateway/eg/) |
| E2E release audit | [`local-stack/docs/e2e-audit.md`](repo:homelab/local-stack/docs/e2e-audit.md) |

## Verify

An edge can serve traffic correctly and be misconfigured in ways no request
reveals. The [EnvoyProxy attachment check](#the-envoyproxy-actually-attached) exists entirely for that class. Run these nine checks, in order, after any change under
`configs/envoy-gateway/` or `local-stack/gateway/eg/`.

### The control plane accepted its config

```bash
# cluster
kubectl -n envoy-gateway get gatewayclass,gateway,envoyproxy
kubectl -n envoy-gateway get gateway platform -o jsonpath='{range .status.conditions[*]}{.type}={.status}{"\n"}{end}'
kubectl -n envoy-gateway get gateway platform -o jsonpath='{range .status.listeners[*]}{.name}={.attachedRoutes}{"\n"}{end}'
# local-stack
curl -s http://localhost:8099/readyz
```

**Expected**: the `GatewayClass` is `Accepted`, the `Gateway` reports
`Programmed=True` **and** `Accepted=True`, and every listener shows its
attached-route count. Locally, `readyz` returns OK.

### Every route and policy was accepted

```bash
kubectl get httproute -A -o custom-columns='NS:.metadata.namespace,NAME:.metadata.name,HOSTS:.spec.hostnames[*]'
kubectl get securitypolicy,backendtrafficpolicy -A
```

**Expected**: **36** HTTPRoutes (not 40: `routes/mcp.yaml` is disabled), and
**34** policy objects. A policy present but not `Accepted` is the quiet failure
described in [Policy attachment](envoy-gateway.md#policy-attachment-and-the-two-rules-that-surprise-people).
Check its status conditions, because a losing policy contributes nothing
without erroring.

### The EnvoyProxy actually attached

```bash
kubectl -n envoy-gateway logs deploy/envoy-gateway | grep -c 'failed to find envoyproxy'
# local-stack
docker compose logs gateway 2>&1 | grep -c 'failed to find envoyproxy'
```

**Expected**: `0`. Any other number means `parametersRef` resolved nothing, so
the proxy is running with defaults: no access log, no tracing, and **no
indication on the request path**. Every route still answers 200. This has
happened here; it is the reason the check exists.

### The data plane serves, and redirects

```bash
curl -so /dev/null -w '%{http_code}\n' http://localhost:8080/product/v1/public/products
curl -sI http://gateway.duynh.me/product/v1/public/products | head -1
```

**Expected**: `200` from the data plane, and `301` from the plain-HTTP listener
(the `https-redirect` route). A `200` over plain HTTP means the redirect route
lost its listener binding.

### Edge JWT denies and admits

```bash
curl -so /dev/null -w 'no token: %{http_code}\n'  http://localhost:8080/cart/v1/private/cart
TOKEN=$(local-stack/scripts/keycloak-token.sh)
curl -so /dev/null -w 'with token: %{http_code}\n' \
  -H "Authorization: Bearer $TOKEN" http://localhost:8080/cart/v1/private/cart
```

**Expected**: `401` then `200`. Repeat against a `/protected/` route with a
**staff** token: a customer token there must be rejected as wrong-issuer, which
is the whole point of two realms.

### `/internal/` is not published

```bash
curl -so /dev/null -w '%{http_code}\n' http://localhost:8080/user/v1/internal/users
```

**Expected**: `404` **from the edge** because no route matches. Distinguish it from a
service's own 404 by the empty `route_name` in the access log. Anything other
than 404 here is a security finding, not a routing bug.

### Rate limiting returns 429 with headers

```bash
seq 200 | xargs -P 20 -I{} curl -so /dev/null -w '%{http_code}\n' \
  http://localhost:8080/product/v1/public/products | sort | uniq -c
```

**Expected**: both 200s and 429s, with `X-RateLimit-*` (draft-03) on the responses.
A slow client that stays under the ceiling sees no 429, so the requests run in
parallel. The local edge has one instance with a 50/s bucket. The cluster has 25/s
**per instance** on two instances. `make e2e-ratelimit GATE=compose` asserts the same. See
[Design decisions](envoy-gateway.md#design-decisions) for why that number, and why it is not a
per-caller guarantee.

### Telemetry is arriving

```bash
# local-stack
curl -s http://localhost:8080/product/v1/public/products >/dev/null
docker compose logs --tail=5 gateway | grep -o '"response_flags":"[^"]*"'
```

**Expected**: a JSON access-log line per request with `response_flags` present
(`-` when the upstream answered normally). Then confirm a root span reached
VictoriaTraces with `service.name` = `<gateway>.<namespace>`. **Discover** that
value rather than assuming it.

### The full gate

`make e2e GATE=compose` asserts the HTTP-shaped rows of the audit, including the
route and JWT rows above. The rate limit has its own target, `make e2e-ratelimit`. The complete gate is
the E2E release audit (see [Where it lives](#where-it-lives)); its cluster twin is
[kind-e2e-audit.md](repo:homelab/docs/operations/kind-e2e-audit.md).

## Troubleshooting

### Failure modes worth knowing

Each of these was observed on a running edge, and none is visible to manifest
validation.

| Symptom | Cause | Signal |
|---------|-------|--------|
| Every route answers 200, edge emits **zero spans and no JSON access log** | `parametersRef` omitted its `namespace`, so the controller resolved the `EnvoyProxy` in the wrong namespace and attached none | `failed to find envoyproxy <ns>/<name>` once at startup; otherwise only a trace query notices |
| **Every route** answers 500, backends healthy | A local rate limit with more than one rule lacking `clientSelectors`. A selector-less rule is the catch-all descriptor, two are a duplicate, and a refused policy becomes a 500 direct response on every targeted route | Blast radius is the whole edge, not the limiter. The shape of the symptom hides the cause |
| Edge answers nothing, container appears up | Standalone only: the control plane must self-sign xDS material before it can talk to its own Envoy child, and it downloads the Envoy binary at runtime | A certgen step must exit 0 before the gateway starts; the first boot after a volume wipe needs outbound internet |
| Nothing listening on the mapped port | A listener declared below port 1024 is bound at +10000 (so `80` listens on `10080`), which lets Envoy run without elevated capability | Port mapping targets a port nothing bound |
| An access-log field is always `null` | The operator sources an `x-envoy-*` response header; those are disabled by default, so the proxy never emitted it | Field present, value null on 100% of lines |
| A private route loses CORS after adding JWT | Route-level policy replaced the Gateway-level baseline instead of merging | Browser preflight fails on exactly the routes the SPA needs most |

### Troubleshooting by symptom

The table above names causes; these are the commands that confirm one.

**A route returns 404 and you expected it to exist**

```bash
kubectl get httproute -A | grep <name>
kubectl -n <ns> describe httproute <name> | sed -n '/Status/,$p'
```

Look at `Parents[].Conditions`: `ResolvedRefs: False` means the backend Service
name or port is wrong; `Accepted: False` means the hostname or listener binding
is. A route that is missing entirely may be one of the four in `routes/mcp.yaml`,
which are commented out of the kustomization.

**A route returns 401 with a valid-looking token**

```bash
kubectl -n <ns> describe securitypolicy jwt-edge | sed -n '/Status/,$p'
kubectl -n identity get endpoints keycloak
```

Check the issuer in the policy against the `iss` in the token: the two realms
are the usual mix-up. If the JWKS endpoint is unreachable the edge fails closed:
`EdgeJWKSFetchFailing` fires, and the identity NetworkPolicy is the first thing to
check ([Keycloak § Network reachability](../security/keycloak.md#network-reachability)).

**Every route on the edge returns 500**

```bash
kubectl -n <ns> describe backendtrafficpolicy btp-api | sed -n '/Status/,$p'
```

Almost always a second selector-less rate-limit rule. See
[Design decisions](envoy-gateway.md#design-decisions). The blast radius is the whole edge, which
disguises the cause.

**Browser preflight fails on exactly the routes the SPA needs**

```bash
kubectl -n <ns> get securitypolicy -o yaml | grep -A2 mergeType
```

A route-level `SecurityPolicy` without `mergeType: StrategicMerge` replaced the
Gateway-level CORS baseline instead of merging onto it.

**The edge serves fine but Grafana shows no edge traffic**

Run the [EnvoyProxy attachment check](#the-envoyproxy-actually-attached) first. An unattached
`EnvoyProxy` produces exactly this. If that is clean, confirm the collector has
an OTLP **gRPC** receiver enabled; the edge speaks gRPC only, while every Go
service exports over HTTP, so an HTTP-only collector serves the fleet perfectly
and gives the edge nowhere to send anything.

## Related

- [Envoy Gateway](envoy-gateway.md): the resource model, the request path and the design decisions.
- [Kind end-to-end audit](repo:homelab/docs/operations/kind-e2e-audit.md): the cluster twin of the compose gate.
- [Edge runbooks](../runbooks/envoy-gateway/README.md): one page for each edge alert.
