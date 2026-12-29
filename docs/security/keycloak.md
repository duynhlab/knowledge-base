---
type: explanation
summary: "How Keycloak, the platform's only token issuer, is deployed, reached, operated and watched."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Keycloak

Keycloak is the platform's only token issuer. This page covers deployment, operations and monitoring. The [identity contract](../services/identity.md) covers realms, claims, `user_id`, the `OIDC_*` environment pair and which service verifies each token.

## Why it exists

Keycloak replaced a hand-rolled `auth-service` that owned an RS256 signer,
refresh-token families, and a JWKS endpoint. That service is gone entirely
(RFC-0024 P5): no manifest, no namespace, no database, no edge route.

What the platform uses Keycloak for is narrow, and much less than Keycloak can do:

- Issue and refresh access tokens for two browser clients over Authorization
  Code + PKCE.
- Publish a JWKS per realm, which the edge and eleven services fetch to verify
  signatures.
- Hold realm roles (`customer`, `backoffice_admin`) and the demo users.
- **Staff SSO for infra tools** ([ADR-062](../decisions/adr/ADR-062-staff-groups-sso/)):
  the staff realm carries the team groups (`infra-team`/`sre-team`/`dev-team`)
  and three confidential clients: `grafana` (generic_oauth, groups → org
  role), `openbao` (auth/oidc, groups → external groups → team policies) and
  `flux-web` (the Flux Operator web UI at ui.duynh.me: Web Config OIDC,
  groups impersonated as Kubernetes groups → flux-web-admin/-user
  ClusterRoleBindings). Their
  secrets are realm-import `${ENV}` placeholders fed from OpenBAO via ESO,
  never literals in git. Login and admin **events are enabled** on the staff
  realm and land in VictoriaLogs through the JSON console log.

Deliberately **not** used: self-registration, password recovery, identity
brokering, user federation, fine-grained authorization services, and the Envoy
Gateway `oidc` filter (the browser drives the flow instead;
[ADR-043](../decisions/adr/ADR-043-oidc-browser-workload-trust/)).

## How it works

A single hand-written Deployment in the `identity` namespace imports two realms from a ConfigMap. Keycloak stores its state in the `keycloak` database on `platform-db` and deliberately bypasses the connection pooler that every application service goes through.

### Architecture

Who talks to Keycloak, and on which port:

```mermaid
flowchart LR
  browser["Browser"]
  subgraph edgeNs["ns envoy-gateway"]
    eg["Envoy Gateway"]
  end
  subgraph identityNs["ns identity"]
    kc["Keycloak<br/>:8080 http · :9000 management"]
    realm["ConfigMap<br/>keycloak-realm<br/>2 realm JSONs"]
  end
  subgraph svcNs["11 service namespaces"]
    svc["Go services<br/>pkg/authmw"]
  end
  subgraph platformNs["ns platform"]
    db[("platform-db-rw<br/>database: keycloak")]
  end
  subgraph monNs["ns monitoring"]
    vmagent["VMAgent"]
    otel["otel-collector"]
    graf["Grafana"]
  end

  browser -->|"HTTPS id.duynh.me"| eg
  eg -->|":8080 login + JWKS"| kc
  svc -->|":8080 JWKS"| kc
  realm -.->|"one-shot import<br/>on first start"| kc
  kc -->|"JDBC :5432<br/>no pooler"| db
  vmagent -->|"scrape :9000/metrics"| kc
  kc -->|"OTLP gRPC spans"| otel
  graf -->|":8080 token + userinfo"| kc

  classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef collector fill:#e0f2fe,color:#0c4a6e,stroke:#1971c2;
  classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
  class eg edge
  class svc service
  class kc,realm,graf platform
  class db data
  class vmagent,otel collector
  class browser external
```

`:9000` is the management port: health probes and `/metrics`. It is never
exposed at the edge, and in local-stack it is not even published to the host.

### Flux position

```text
controllers-local ─┐
databases-local  ──┼─→ keycloak-local ─→ envoy-gateway-config-local
secrets-local    ──┤
monitoring-local ──┘
```

Two dependencies determine startup order:

- `databases-local` first, because Keycloak cannot start without its database,
  its role, and the credential copied into `identity`.
- `envoy-gateway-config-local` **after** `keycloak-local`, because the edge's
  `SecurityPolicy` objects carry `remoteJWKS` URLs. If the edge configured
  before Keycloak resolved, every guarded route would fail closed.

The full graph is in [Flux waves](../platform/flux-waves.md#waves).

### Database, and why the pooler is bypassed

Keycloak connects **direct to `platform-db-rw:5432`**, not through the PgBouncer
pooler (`platform-db-pooler-rw`) that the application services on `platform-db`
use. Its Agroal connection pool needs
long-lived connections and server-side prepared statements, both of which
transaction pooling breaks (RFC-0022 OQ#8,
[ADR-041](../decisions/adr/ADR-041-keycloak-platform-idp/)).

This is a deliberate, documented exception. Do not "fix" it by routing Keycloak
through the pooler for consistency.

### Realm delivery

Both realms ship as keys in the `keycloak-realm` ConfigMap and are imported by
`start --import-realm` on container start.

**Import is one-shot.** Keycloak imports a realm only if it does not already
exist. There is no reconciliation loop, no Keycloak Operator, and no
`KeycloakRealmImport` CR, so **editing the ConfigMap does not change a running
realm**. Applying realm changes means either a manual edit through the admin
console (which then drifts from git) or the reset procedure below.

That is the single biggest operational limitation of this deployment. It is
acceptable today because the realms hold only demo users.

### One SSO client, four owners

Every confidential client (`grafana`, `openbao`, `flux-web`) crosses four
GitOps owners; this is the whole chain: nothing else holds secret material:

```mermaid
flowchart LR
  seed["openbao-bootstrap Job<br/>seeds random secret"]:::platform --> kv[("OpenBAO KV<br/>oidc-clients")]:::data
  kv -->|ESO| kcs["Secret keycloak-oidc-clients<br/>(identity)"]:::data
  kv -->|ESO| app["App config Secret<br/>(tool namespace)"]:::data
  kcs -->|"${ENV} placeholder"| realm["realm import<br/>configmap-realm.yaml"]:::service
  app --> tool["Tool (Grafana / OpenBAO UI /<br/>Flux web UI)"]:::service
  realm -.->|"live realm: one-shot —<br/>kcadm procedure below"| tool
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
```

### Network reachability

The NetworkPolicy file for `identity` holds `deny-all-ingress`
plus one `allow-internal-callers` policy with four rules:

| From | To port | Why |
|------|---------|-----|
| ns `monitoring` | 9000 | VMAgent scrape |
| ns `monitoring` | 8080 | Grafana staff SSO: the token and userinfo calls go to the in-cluster Service |
| ns `envoy-gateway` | 8080 | The `id.duynh.me` route + the edge's `remoteJWKS` fetches |
| 11 service namespaces | 8080 | In-service `pkg/authmw` / `staffauthmw` JWKS fetches |

The eleven namespaces are `analytics`, `cart`, `checkout`, `inventory`,
`notification`, `order`, `payment`, `product`, `review`, `shipping`, `user`:
the exact set of in-service verifiers (`analytics` verifies only the staff
realm). The rule was added on 2026-08-22 to close an outage: without it no service
could fetch the JWKS, and every private and protected route returned `401`. Its
first version listed seven namespaces and missed three of the ten verifiers of
that day; `analytics` came later. **Adding another in-service verifier means
editing this policy**, or that service fails closed.

`frontend` and `backoffice` are deliberately absent: the browser holds the
token, so those pods never fetch a JWKS.

Both policies are `policyTypes: [Ingress]` only. **There is no egress policy for
`identity`**, so Keycloak's outbound traffic to `platform-db` and the collector
is unrestricted. Reciprocal ingress on the database side lives in
`network-policies/platform.yaml`.

## Operations

### Verify a deployment is healthy

```bash
kubectl -n identity get deploy,pod,svc
kubectl -n identity logs deploy/keycloak --tail=50 | grep -i "realm\|listening"
kubectl -n flux-system get kustomization keycloak-local
```

**Expected**: one `keycloak` pod `1/1 Running`; the log shows both realms
imported *or* already existing; the Kustomization is `Ready=True`.

### Verify both realms

```bash
for r in duynhlab duynhlab-staff; do
  echo "--- $r"
  curl -sk "https://id.duynh.me/realms/$r/.well-known/openid-configuration" \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["issuer"])'
  curl -sk "https://id.duynh.me/realms/$r/protocol/openid-connect/certs" \
    | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["keys"]), "key(s)")'
done
```

**Expected**: the `issuer` echoes the public host for each realm, and each JWKS
returns at least one key. Checking only the customer realm would pass while the
staff realm is broken. Always do both.

### Mint a token

Direct Access Grants are disabled on every client that the realm files define, so
the platform's clients have no password grant.
Use the PKCE helper; see
[Identity and Tokens § Getting a token](../services/identity.md#getting-a-token-for-tests).

### Check the connection pool

```bash
kubectl -n identity port-forward deploy/keycloak 9000:9000 &
curl -s localhost:9000/metrics | grep -E '^agroal_(active|available|awaiting)_count'
```

**Expected**: `agroal_awaiting_count 0`. A non-zero value for two minutes fires
`KeycloakDbPoolExhausted` (runbook at
`docs/runbooks/keycloak/KeycloakDbPoolExhausted.md`).

### Rotate the database credential

The credential lives in OpenBAO at
`secret/local/databases/platform-db/keycloak` and is projected by two
ExternalSecrets (one per namespace). Rotate at the source, let both refresh, then
restart the Deployment: Keycloak reads `KC_DB_PASSWORD` from env at startup, so
a synced secret alone changes nothing. See
[openbao.md](openbao.md).

### Add a confidential client to a live realm

The realm import is one-shot, so a client added to
`configmap-realm.yaml` never reaches an already-imported realm, and the
reset procedure below is a full cluster rebuild. The alternative,
exercised for `flux-web` (2026-08-27), is to make the live realm match git
with `kcadm`. Order matters: seed the client secret in OpenBAO first (the
[live-seed runbook](../runbooks/secrets/add-secret-live-cluster.md)), let ESO
sync it, then create the client with that same value so both sides agree. The
commands change the live staff realm. In the Secret key, `<client>` uses `_` for
`-`: the key of `flux-web` is `flux_web_client_secret`.

```bash
POD=$(kubectl get pod -n identity -l app.kubernetes.io/name=keycloak -o name | head -1)
KU=$(kubectl get secret keycloak-bootstrap-admin -n identity -o jsonpath='{.data.username}' | base64 -d)
KP=$(kubectl get secret keycloak-bootstrap-admin -n identity -o jsonpath='{.data.password}' | base64 -d)
SECRET=$(kubectl get secret keycloak-oidc-clients -n identity -o jsonpath='{.data.<client>_client_secret}' | base64 -d)
kc() { kubectl exec -n identity "$POD" -- /opt/keycloak/bin/kcadm.sh "$@"; }

kc config credentials --server http://localhost:8080 --realm master --user "$KU" --password "$KP"

# Idempotent: bail if it already exists
kc get clients -r duynhlab-staff -q clientId=<client> --fields id --format csv --noquotes

ID=$(kc create clients -r duynhlab-staff -i \
  -s clientId=<client> -s enabled=true -s protocol=openid-connect \
  -s publicClient=false -s "secret=$SECRET" \
  -s standardFlowEnabled=true -s implicitFlowEnabled=false \
  -s directAccessGrantsEnabled=false -s serviceAccountsEnabled=false \
  -s 'redirectUris=["https://<host>/oauth2/callback"]' \
  -s 'webOrigins=["https://<host>"]')

# groups membership mapper — identical to the other staff clients
kc create "clients/$ID/protocol-mappers/models" -r duynhlab-staff \
  -s name=groups -s protocol=openid-connect \
  -s protocolMapper=oidc-group-membership-mapper -s consentRequired=false \
  -s 'config."claim.name"=groups' -s 'config."full.path"=false' \
  -s 'config."id.token.claim"=true' -s 'config."access.token.claim"=true' \
  -s 'config."userinfo.token.claim"=true'
```

Verify the result matches git field-for-field (`kc get clients -r
duynhlab-staff -q clientId=<client>`), because from here on the ConfigMap and
the live realm are reconciled by hand until the next rebuild.

Two scope rules every staff client follows (both learned as live login
failures on flux-web): request only `openid profile email`: `groups` is not
a client scope here (the claim comes from the mapper above), and
`offline_access` needs a realm role staff users are deliberately not granted.

### Reset and reseed the realms

The destructive procedure, needed because realm import is one-shot. **This wipes
application data**: every store here holds demo data by design (the greenfield
contract in RFC-0022).

Both paths build the stores from zero. The cluster path is an ordinary rebuild,
and a cluster built this way passed the Kind gate on 2026-08-25
([RFC-0024](../decisions/rfc/RFC-0024/)).

**local-stack**:

```bash
cd local-stack
docker compose stop checkout-worker order-worker
docker compose down -v          # drops volumes: Postgres, Temporal, realms
docker compose up -d --build    # realm import + migrate + seed
```

**Cluster**:

1. Confirm the `ResourceSetInputProvider`s pin the intended image tags, and that
   the frontend tag was built with `KEYCLOAK_URL=https://id.duynh.me`.
2. `make validate`.
3. `make down && make up`: this deletes the cluster and every store in it. CNPG
   creates the databases again (`keycloak` comes from its `Database` and
   `DatabaseRole` objects), Temporal starts with no history, and the realm
   ConfigMap imports on first start.
4. `make seed` when the cluster is ready. `make up` does not load the demo data.

**Verification after either path:**

- Both realms imported (the two-realm check above).
- String subjects end to end: log in as `alice` / `password123`, place an order,
  and confirm the same UUID appears across HTTP → gRPC → DB → the Temporal
  workflow input in namespace `mop`.
- Both workers running and the fulfillment saga completing.
- The full A/B/C E2E release audit (`local-stack/docs/e2e-audit.md`),
  mandatory before tagging.

## Observability

Both environments use the following signals unless a row specifies otherwise.

| Signal | Producer | Pipeline | Consumer |
|--------|----------|----------|----------|
| Metrics | Keycloak `:9000/metrics` (`KC_METRICS_ENABLED`, user-event metrics tagged `realm,clientId`) | `ServiceMonitor keycloak` → auto-converted to `VMServiceScrape` | VictoriaMetrics → Grafana, vmalert |
| Traces | Keycloak OTLP exporter (`KC_TRACING_ENABLED`, ParentBased ratio 0.1 cluster / 1.0 local) | otel-collector | VictoriaTraces + ClickHouse |
| Logs | JSON console (`KC_LOG_CONSOLE_OUTPUT=json`), log stream `service` = `keycloak` | Vector | VictoriaLogs |
| SLO | `keycloak_user_events_total`, `http_server_requests_seconds` | Sloth `PrometheusServiceLevel keycloak-login` renders the SLI recording rules | Two burn-rate alerts in `slo-alerts.yaml`: `KeycloakLoginHighErrorRate`, `KeycloakAuthHighLatency` |

- **Dashboard**: `Keycloak — Identity`, uid `keycloak-identity`: overview
  (logins/min, auth failure ratio, p95, SLO compliance), latency, auth events by
  type/error/realm, and infrastructure (Agroal pool, JVM heap, GC).
- **Threshold alerts**: five, each with a `runbook_url` and a runbook file under
  `docs/runbooks/keycloak/`: `KeycloakDown`,
  `KeycloakRestartLoop`, `KeycloakLoginFailureRatioHigh`,
  `KeycloakTokenLatencyHigh`, `KeycloakDbPoolExhausted`. Catalogued in
  [alert-catalog.md § Keycloak identity](../observability/alerting/alert-catalog.md#keycloak-identity).
- **SLOs**: `login-availability` at 99.9 % (login events carrying a non-empty
  `error` label: Keycloak 26.x emits no `login_error` event, so the ratio is
  built from the error label) and `auth-latency` at 95 % under 250 ms.
- local-stack carries four of the five threshold alerts; `KeycloakRestartLoop` needs
  kube-state-metrics and so is cluster-only.

## On this platform

| Component | Configuration |
|---|---|
| **Image** | `quay.io/keycloak/keycloak:26.8.3`, digest-pinned (same digest in the cluster and local-stack) |
| **Shape** | Raw `Deployment`, `replicas: 1`, no Helm chart, no Keycloak Operator |
| **Namespace** | `identity`, a platform component, not an app-tier service |
| **Realms** | `duynhlab` (customers) · `duynhlab-staff` (workforce, [ADR-050](../decisions/adr/ADR-050-separate-staff-identity-realm/)) |
| **Database** | `keycloak` on `platform-db`, **direct to `platform-db-rw`**, pooler bypassed |
| **Edge** | `https://id.duynh.me`, fully public, no auth, no rate limit |
| **Signals** | ServiceMonitor on `:9000` · 5 threshold alerts + 5 runbooks · Sloth `keycloak-login` · dashboard `keycloak-identity` |
| **Environments** | Local Kind cluster + local-stack compose. **No production deployment**: `clusters/production/` is a stub |
| **Design record** | [RFC-0022](../decisions/rfc/RFC-0022/) (design) · [RFC-0024](../decisions/rfc/RFC-0024/) P1/P3/P5 (execution) · [ADR-041](../decisions/adr/ADR-041-keycloak-platform-idp/) |

### Deployment inventory

| Object | File |
|---|---|
| `Kustomization keycloak-local`. Flux entry point; `timeout: 10m`, health-gated on the Deployment | [`kubernetes/clusters/local/keycloak.yaml`](repo:homelab/kubernetes/clusters/local/keycloak.yaml) |
| `Namespace identity`. No `app-tier` label, so app-tier default-deny generation does not apply | [`kubernetes/infra/controllers/namespaces.yaml`](repo:homelab/kubernetes/infra/controllers/namespaces.yaml) |
| `Deployment keycloak`. The server: `start --import-realm`, `replicas: 1` | [`kubernetes/infra/controllers/keycloak/deployment.yaml`](repo:homelab/kubernetes/infra/controllers/keycloak/deployment.yaml) |
| `Service keycloak`. ClusterIP, ports `http` 8080 + `management` 9000 | [`kubernetes/infra/controllers/keycloak/service.yaml`](repo:homelab/kubernetes/infra/controllers/keycloak/service.yaml) |
| `ConfigMap keycloak-realm`. Both realm JSONs, mounted read-only at `/opt/keycloak/data/import` | [`kubernetes/infra/controllers/keycloak/configmap-realm.yaml`](repo:homelab/kubernetes/infra/controllers/keycloak/configmap-realm.yaml) |
| `ExternalSecret keycloak-bootstrap-admin`. Bootstrap admin from OpenBAO `secret/local/infra/keycloak/admin` | [`kubernetes/infra/controllers/keycloak/external-secret.yaml`](repo:homelab/kubernetes/infra/controllers/keycloak/external-secret.yaml) |
| `Database` + `DatabaseRole` + `ExternalSecret`. The declarative CNPG triplet: database `keycloak`, owner role, credential | [`kubernetes/infra/configs/databases/clusters/platform-db/services/keycloak.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/services/keycloak.yaml) |
| `ExternalSecret` (identity ns copy). Same OpenBAO path, second namespace: the Deployment reads it locally | [`.../platform-db/secrets/platform-db-keycloak-secret-identity-ns.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/secrets/platform-db-keycloak-secret-identity-ns.yaml) |
| `HTTPRoute keycloak`. `id.duynh.me` → `keycloak:8080` | [`kubernetes/infra/configs/envoy-gateway/routes/keycloak.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/keycloak.yaml) |
| 14 `SecurityPolicy`. Edge JWT for the guarded routes of each namespace and realm, `remoteJWKS` against both realms | [`kubernetes/infra/configs/envoy-gateway/policies/security-jwt.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/security-jwt.yaml) |
| `NetworkPolicy` ×2. Default-deny ingress + four explicit allows | [`kubernetes/infra/configs/network-policies/identity.yaml`](repo:homelab/kubernetes/infra/configs/network-policies/identity.yaml) |
| A/B/C E2E release audit | [`local-stack/docs/e2e-audit.md`](repo:homelab/local-stack/docs/e2e-audit.md) |

Runtime configuration: requests `500m` CPU / `1Gi` memory, limit `1536Mi`
memory and **no CPU limit**; probes all on `:9000` (`/health/started` with a
5-minute startup budget, then `/health/ready` and `/health/live`); JSON console
logging; OTLP tracing at 10 % ratio in-cluster.

## Limits

| Item | Limit |
|-----|-------------|
| **No production deployment** | `clusters/production/` is a stub. Everything above is Kind + compose. |
| `replicas: 1`, no PDB, no HPA, no anti-affinity | A single pod restart takes down **all new logins**. Existing tokens keep working until they expire. |
| No CPU limit | Memory is capped at `1536Mi`; CPU is not. A hot JVM can starve neighbours on the node. |
| Realm import is one-shot | No drift detection, no reconciliation. See [Realm delivery](#realm-delivery). |
| Bootstrap admin is never removed | The ExternalSecret keeps it alive; Keycloak warns about it indefinitely. |
| Edge does not verify `aud`, and has no rate limit | Any realm-signed token passes the edge; the public login surface has no throttle or CIDR fence. |
| No egress NetworkPolicy for `identity` | Outbound traffic from Keycloak is unrestricted. |
| Little log parsing, no trace-based signals | In the cluster only `level` becomes a VictoriaLogs field; the rest of the JSON stays in the message. Spans are collected but nothing alerts on them. |
| `OTEL_RESOURCE_ATTRIBUTES` says `deployment.environment.name=production` | Set on the **local** cluster, to satisfy the vmagent promote allowlist. Misleading when read at face value. |
| local-stack realm JSONs are separate files | They are kept in step with the cluster ConfigMap by hand. They differ on purpose in redirect URIs, web origins, client display names and client secrets. |
| Local Grafana/OpenBAO client secrets in local-stack are dev literals | The cluster generates them randomly in OpenBAO; the compose realm uses placeholder strings, same class as the other committed dev creds below. |
| Credentials are committed in git | The OpenBAO bootstrap ConfigMap and realm JSONs carry dev-only passwords in plaintext. Acceptable for a demo platform, disqualifying for anything real. |

## Related

### On this site

- [Identity and Tokens](../services/identity.md): the application-facing contract
- [Envoy Gateway](../networking/envoy-gateway.md): edge routing, policy attachment, the JWT policies
- [Flux waves](../platform/flux-waves.md): the full Flux dependency graph
- [Network policies](../networking/network-policies.md) · [OpenBAO](openbao.md)
- [Alert catalog](../observability/alerting/alert-catalog.md) · runbooks in `docs/runbooks/keycloak/`
- [RFC-0022](../decisions/rfc/RFC-0022/) · [RFC-0024](../decisions/rfc/RFC-0024/) · [ADR-041](../decisions/adr/ADR-041-keycloak-platform-idp/) · [ADR-050](../decisions/adr/ADR-050-separate-staff-identity-realm/)

### External references

- [Keycloak server documentation](https://www.keycloak.org/documentation)
