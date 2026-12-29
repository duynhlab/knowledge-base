---
type: reference
summary: "How a secret travels from OpenBAO through External Secrets Operator to a workload, which secrets exist and how they rotate, and where certificates and trust come from."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Secrets, TLS and trust

Applications consume Kubernetes Secrets that External Secrets Operator (ESO) syncs from OpenBAO, while cert-manager issues certificates and trust-manager distributes the internal CA bundle. This page is for operators who look up the source, the consumer and the rotation of a platform credential. It leaves out the OpenBAO internals, which are in [OpenBAO](./openbao.md).

## Conventions

### Doc wording guardrail

When editing secrets docs, keep current and planned behavior separate:
**Deployed today** (verified against `kubernetes/` manifests) · **Local Kind
only** (fine for learning, unsafe for production) · **Planned** (RFC-0008 /
ADR target) · **Rejected** (historical alternative: keep the rationale, never
present as active).

## Local configuration and production targets

| Topic | Current local Kind state | Production target |
|---|---|---|
| Secret store | OpenBAO HA, 3 Raft pods, PVC-backed | Same HA shape, production seal/TLS hardening |
| App secret delivery | ESO reads OpenBAO KV v2 for static secrets; every service runtime password comes from a **database engine static role** ([ADR-025](../decisions/adr/ADR-025-pgdog-passthrough-dynamic-db-creds/), [ADR-089](../decisions/adr/ADR-089-postgresql-access-contract/)) | Per-request dynamic roles for humans and jobs |
| OpenBAO endpoint | Plain HTTP in-cluster (`tlsDisable: true`) | TLS via cert-manager (planned: RFC-0020 Slice 1) |
| OpenBAO unseal | `awskms` auto-unseal via the floci KMS emulator (pods self-unseal at boot); `openbao-init-keys` holds the recovery key; root token revoked, its stored copy is inert ([ADR-024](../decisions/adr/ADR-024-floci-kms-emulator-auto-unseal/)) | Real cloud KMS (swap floci `endpoint`) |
| TLS issuer split | Local `platform-edge-tls` is signed by `homelab-ca` | Prod `platform-edge-tls` from Let's Encrypt via Cloudflare DNS-01 (planned: no production cluster deploys the edge yet) |
| Trust distribution | trust-manager distributes `homelab-ca-bundle` to labeled namespaces | Same, with rotation runbooks |
| Unsafe local choices | Dev values seeded from Git, recovery key in a Kubernetes Secret, KMS emulator without authentication, plaintext listener | Remove before production; tracked by RFC-0008 |

## OpenBAO and ESO responsibilities

The platform uses **OpenBAO** (MPL 2.0 fork of HashiCorp Vault) as the source of
truth for secrets, with **External Secrets Operator (ESO)** syncing secrets to
Kubernetes. This approach:

- Centralizes secret management in OpenBAO
- Eliminates plaintext secrets in Git (a goal: some dev values are still seeded from Git)
- Provides audit trails for secret access
- Enables secret rotation without redeployment
- Runs an HA cluster (3-node Raft), not dev mode

## Architecture

### Platform pipeline

```mermaid
graph TD
subgraph homelab["Homelab Secrets, TLS, and Trust Pipeline"]
    direction TB
    flux(Flux Kustomizations):::platform
    bootstrap(openbao-bootstrap Job):::worker
    bao(OpenBAO HA Raft<br/>namespace: openbao):::service
    css(ClusterSecretStores<br/>openbao · openbao-db):::platform
    eso(External Secrets Operator<br/>namespace: external-secrets-system):::platform
    es(ExternalSecret / ClusterExternalSecret):::platform
    k8ssecret[(Kubernetes Secret)]:::data
    apps(Application Pods):::service
    cfsecret[(cloudflare-api-token<br/>namespace: cert-manager)]:::data
    cm(cert-manager<br/>ClusterIssuers + Certificates):::platform
    edgecert[(platform-edge-tls<br/>namespace: envoy-gateway)]:::edge
    tm(trust-manager Bundle<br/>homelab-ca-bundle):::platform
    cabundle[(ConfigMap homelab-ca-bundle<br/>monitoring only · no workload mounts it yet)]:::data
    dbcert[(PostgreSQL server + pooler certificates<br/>and per-namespace *-db-ca-trust · ADR-089)]:::data

    staff(Operators<br/>staff OIDC login — ADR-062):::service

    flux -->|"applies manifests"| bootstrap
    bootstrap -->|"init, seed KV v2, policies, revoke root"| bao
    staff -->|"auth/oidc → team policies"| bao
    bao -->|"Kubernetes auth · KV v2 + database static-creds reads"| css
    css -->|"store reference"| eso
    eso -->|"reconciles app secrets"| es
    es -->|"writes"| k8ssecret
    k8ssecret -->|"env / volume / secretKeyRef"| apps
    eso -->|"syncs DNS-01 token"| cfsecret
    cfsecret -->|"Cloudflare API token"| cm
    cm -->|"local: homelab-ca (reconciled)<br/>prod: Let's Encrypt DNS-01"| edgecert
    cm -->|"homelab CA source"| tm
    cm -->|"homelab-ca"| dbcert
    tm -->|"namespaceSelector: needs-trust=true"| cabundle
end

classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
```

The Draw.io view below draws the same pipeline with what keeps OpenBao running:
- floci auto-unseal and the one-shot bootstrap Job;
- the two ClusterSecretStores, and the database engine rotating the ten
  runtime passwords every 720 h;
- where the Secrets land;
- the edge certificate and the homelab CA bundle.

It follows the manifests where the Mermaid is looser: the listener is plain HTTP
(TLS is planned), and the CA bundle reaches only `monitoring`, with no consumer
yet.

[![Secrets, TLS and trust pipeline: floci and the bootstrap Job keep OpenBao running; ESO turns KV and static creds into Kubernetes Secrets for services, platform components, CNPG and cert-manager](diagrams/pipeline.svg)](diagrams/pipeline.svg)

Source: [`secrets/pipeline.drawio`](diagrams/pipeline.drawio) · [PNG](diagrams/img/pipeline.png)

### ESO sync path

This diagram answers how a value reaches a pod. KV values refresh every hour;
database static-creds (the ten runtime passwords) every 15 seconds.

```mermaid
flowchart LR
    subgraph K8s["Kind cluster · homelab"]
        subgraph OpenBAOBox["OpenBAO (HA Raft)"]
            KV["KV v2 Secrets Engine"]
            DBE["Database engine<br/>static-creds"]
        end
        ESO["External Secrets Operator"]
        CSS["ClusterSecretStore openbao"]
        CSSDB["ClusterSecretStore openbao-db"]
        CES["ClusterExternalSecret"]
        ES["ExternalSecret"]
        Secret["Kubernetes Secret"]
        App["Application Pod"]
    end

    KV --> CSS
    DBE --> CSSDB
    CSS --> ESO
    CSSDB --> ESO
    ESO --> CES
    ESO --> ES
    CES --> ES
    ES --> Secret
    Secret --> App
```

### Legend

```mermaid
graph LR
subgraph legend["Legend"]
    l_edge["Edge / ingress-facing asset"]:::edge
    l_service["Service / workload"]:::service
    l_worker["Worker / Job"]:::worker
    l_platform["Platform controller / CRD"]:::platform
    l_data[(Secret / ConfigMap / data)]:::data
    l_external["External dependency"]:::external
    l_planned["Planned target"]:::planned
end

classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
```

### Components

| Component | Purpose | Namespace | Version |
|-----------|---------|-----------|---------|
| OpenBAO (HA) | Secret storage (3-node Raft) | `openbao` | 2.7.4 (chart 0.30.9) |
| External Secrets Operator | Sync secrets to K8s | `external-secrets-system` | 2.15.0 |
| ClusterSecretStore | OpenBAO connection config | cluster-scoped | `openbao` (KV v2) + `openbao-db` (database engine, KV v1 read, ADR-025) |
| ClusterExternalSecret | Shared secrets across namespaces | cluster-scoped | S3 and ClickHouse credentials |
| ExternalSecret | Per-secret definition | app namespaces | Creates K8s Secrets |

OpenBAO runs HA with Raft integrated storage (3 replicas, 10Gi PVC per node),
Kubernetes auth for ESO (`eso-reader` role), KV v2 at path `secret/`, and
a declarative stdout audit device → Vector → VictoriaLogs + ClickHouse. Local Kind **auto-unseals** via the
floci KMS emulator (`seal "awskms"`, RFC-0008 / ADR-024): pods self-unseal at boot,
root token revoked; production target is a real cloud KMS. See
[OpenBAO Architecture](./openbao.md) for internals.

### Deployed flow

| Step | Component | What happens |
|---|---|---|
| 1 | Flux | Applies OpenBAO, ESO, cert-manager, trust-manager, and their config Kustomizations in dependency order |
| 2 | OpenBAO bootstrap | Ensures the floci KMS alias, initializes OpenBAO (**awskms auto-unseal**: pods self-unseal), enables KV v2, Kubernetes auth, the `oidc` mount, policies (`eso-read`, `infra-team`, `sre-team`, `db-configurator`, `oidc-configurator`), seeds learning secrets, then **revokes the root token** |
| 2b | openbao-oidc-config Job | A later Flux wave (after the edge) writes `auth/oidc/config` against the staff realm + team external groups: the ADR-062 human door; no root token (k8s-auth role from step 2) |
| 3 | ClusterSecretStores | `openbao` (KV v2) and `openbao-db` (raw `database/` engine paths) point ESO at `http://openbao.openbao.svc.cluster.local:8200` with Kubernetes auth role `eso-reader` |
| 4 | ESO | Reads OpenBAO paths and materializes Kubernetes Secrets: KV with `refreshInterval: 1h`, the runtime database passwords (`database/static-creds/<svc>-runtime`) with `15s` |
| 5 | cert-manager | Uses `cloudflare-api-token` only for prod Let's Encrypt DNS-01; local Kind patches `platform-edge-tls` to `homelab-ca` (the patch in `envoy-gateway-config.yaml`) |
| 6 | trust-manager | Combines Mozilla CAs and the committed `homelab-ca` PEM into `homelab-ca-bundle` ConfigMaps |
| 7 | Workloads | Consume Kubernetes Secrets or mount trust bundles; they do not call OpenBAO directly. No workload mounts the CA bundle yet |

## Secret organization

Secrets are organized with a **hybrid strategy**, for maintainability and
scalability:

| Category | Location | Mechanism | Rationale |
|----------|----------|-----------|-----------|
| **DB credentials** | `configs/databases/clusters/*/secrets/` | ExternalSecret | Co-located with the DB cluster they serve |
| **Pooler credentials** | none | n/a | PgBouncer authenticates to PostgreSQL with a CNPG client certificate (`auth_query`); PgDog passes each client's password through (ADR-025) |
| **Backup credentials** | `configs/secrets/cluster-external-secrets/` | ClusterExternalSecret | Shared across the labeled namespaces |
| **Other shared secrets** | `configs/secrets/cluster-external-secrets/` | ClusterExternalSecret | S3 and ClickHouse credentials, and any secret that several namespaces need |

### Path naming convention

All secret paths follow a standardized 4-level hierarchy:

```text
secret/{environment}/{category}/{service-or-component}/{resource}
```

| Level | Values | Purpose |
|-------|--------|---------|
| `{environment}` | `local`, `staging`, `prod` | Environment isolation; same paths across envs |
| `{category}` | `databases`, `services`, `infra` | Top-level grouping; maps to the `eso-read` policy paths |
| `{service-or-component}` | `product-db`, `payment`, `keycloak`, `clickhouse`, `rustfs` | Database cluster, service or infra component |
| `{resource}` | `cart-migrator`, `webhook-hmac`, `admin`, `cnpg` | Login or type of secret |

For the **full canonical KV catalog** (all paths that the bootstrap seeds) see
[Static secrets in KV v2](./openbao-deployment.md#static-secrets-in-kv-v2).

**Note:** `secret/local/infra/cloudflare/api-token` (key `api_token`): on **local Kind**
the `openbao-bootstrap` Job seeds a **dev placeholder** so the ExternalSecret
syncs; on **prod** the real token is operator-supplied (not in Git) and
re-seeded after every fresh cluster; see
[OpenBAO initial setup § Step 6](../runbooks/secrets/openbao-initial-setup.md#step-6-seed-bootstrap-only-cloudflare-token-operator).

### Kubernetes secret catalog

The label `app.kubernetes.io/managed-by: external-secrets` identifies the
OpenBAO-backed secrets.

#### Database secrets (ExternalSecret per cluster)

| K8s Secret | Namespace | Source |
|------------|-----------|--------|
| `platform-db-{user,shipping,review,notification}-runtime-secret` | each service's ns, platform | `database/static-creds/<svc>-runtime` via store `openbao-db` (ADR-025 static role, 720h rotation, ESO refresh 15s) |
| `platform-db-user-migrator-secret` | user, platform | `secret/data/local/databases/platform-db/user-migrator` (random per cluster; RFC-0029) |
| `platform-db-notification-migrator-secret` | notification, platform | `secret/data/local/databases/platform-db/notification-migrator` (random per cluster; RFC-0029) |
| `platform-db-shipping-migrator-secret` | shipping, platform | `secret/data/local/databases/platform-db/shipping-migrator` (random per cluster; RFC-0029) |
| `platform-db-review-migrator-secret` | review, platform | `secret/data/local/databases/platform-db/review-migrator` (random per cluster; `review_migrator`, RFC-0029) |
| `platform-db-temporal-secret` | temporal, platform | `secret/data/local/databases/platform-db/temporal` |
| `platform-db-keycloak-secret` | identity, platform | `secret/data/local/databases/platform-db/keycloak` |
| `platform-db-peerdb-catalog-secret`, `peerdb-catalog` | platform, peerdb | `secret/data/local/databases/platform-db/peerdb-catalog` (random per cluster) |
| `platform-db-db-authz-secret` | platform | `secret/data/local/databases/platform-db/db-authz` (random per cluster) |
| `platform-db-vault-rotator-secret` | platform | `secret/data/local/databases/platform-db/vault-rotator` (random per cluster; CNPG + OpenBAO database configurator) |
| `product-db-secret` | product | `secret/data/local/databases/product-db/product` (bootstrap role `product`, NOLOGIN; RFC-0029) |
| `product-db-db-authz-secret` | product | `secret/data/local/databases/product-db/db-authz` (random per cluster) |
| `product-db-peerdb-{order,checkout,payment}-secret` | peerdb, product | `secret/data/local/databases/product-db/peerdb-<db>` (random per cluster) |
| `product-db-analytics-heartbeat-secret` | product | `secret/data/local/databases/product-db/analytics-heartbeat` (random per cluster) |
| `product-db-vault-rotator-secret` | product | `secret/data/local/databases/product-db/vault-rotator` (random per cluster; CNPG + OpenBAO database configurator) |
| `product-db-{product,inventory,cart,order,checkout,payment}-runtime-secret` | each service's ns, product | `database/static-creds/<svc>-runtime` via store `openbao-db` (ADR-025 static role, 720h rotation, ESO refresh 15s) |
| `product-db-product-migrator-secret` | product | `secret/data/local/databases/product-db/product-migrator` (random per cluster; RFC-0029) |
| `product-db-cart-migrator-secret` | cart, product | `secret/data/local/databases/product-db/cart-migrator` (random per cluster; RFC-0029) |
| `product-db-order-migrator-secret` | order, product | `secret/data/local/databases/product-db/order-migrator` (random per cluster; RFC-0029) |
| `product-db-inventory-migrator-secret` | inventory, product | `secret/data/local/databases/product-db/inventory-migrator` (random per cluster; RFC-0029) |
| `product-db-checkout-migrator-secret` | checkout, product | `secret/data/local/databases/product-db/checkout-migrator` (random per cluster; RFC-0029) |
| `product-db-payment-migrator-secret` | payment, product | `secret/data/local/databases/product-db/payment-migrator` (random per cluster; RFC-0029) |

Each product-db runtime and migrator Secret exists in `product` (the migrator
one is the role catalog Job's input; the runtime one is mounted by nothing
there except product's own pods) and, for every service outside `product`, as a
copy in the service's namespace
(`product-db/secrets/product-db-<svc>-{runtime,migrator}-secret-<svc>-ns.yaml`).
`order-worker` and `checkout-worker` mount their service's runtime Secret as a
file. PgDog holds no copy (passthrough auth).

#### Shared secrets (ClusterExternalSecret)

**ClusterExternalSecrets** deploy a shared credential to several namespaces. Most select
the namespaces by label, and three name them:

| ClusterExternalSecret | Selector | Namespaces | Purpose |
|----------------------|----------------|-------------------|---------|
| `pg-backup-rustfs-cnpg` | `platform.duynhlab/backup: "cnpg"` | cart, order, platform, product, user | CNPG/Barman, used in platform and product: `ACCESS_KEY_ID`, `ACCESS_SECRET_KEY` |
| `clickhouse-credentials` | `platform.duynhlab/clickhouse: "true"` | monitoring | ClickHouse admin login |
| `pyroscope-rustfs` | `platform.duynhlab/s3-pyroscope: "true"` | monitoring | Pyroscope S3 (RustFS) credentials |
| `clickhouse-rustfs` | `platform.duynhlab/clickhouse: "true"` | monitoring | ClickHouse S3 (RustFS) cold-tier credentials, bucket `clickhouse-otel` |
| `peerdb-rustfs` | `platform.duynhlab/s3-peerdb: "true"` | peerdb | PeerDB S3 (RustFS) staging credentials |
| `clickhouse-pg-stat-ch` | by name | monitoring, flux-system | ClickHouse `pg_stat_ch` login; Flux substitutes the copy in `flux-system` into the CNPG Clusters |
| `clickhouse-analytics-ingest` | by name | monitoring, peerdb | ClickHouse login of the PeerDB peer |
| `clickhouse-analytics-reader` | by name | monitoring, analytics | ClickHouse login of analytics-service |

Every cluster backs up via Barman, so `cnpg` is the only **backup** label value.

**Adding backup credentials to a new namespace**: add the label to the namespace
in `kubernetes/infra/controllers/namespaces.yaml`:

```yaml
metadata:
  labels:
    platform.duynhlab/backup: "cnpg"   # CloudNativePG / Barman backup credentials
```

**Namespace labels have one owner**: `platform.duynhlab/backup` is set only in
`controllers/namespaces.yaml`. The ResourceSet templates under
`kubernetes/apps/domains/` render no Namespace.

#### Infrastructure ExternalSecrets (per-namespace)

| K8s Secret | Namespace | Source path (OpenBAO) | Defined at |
|------------|-----------|-----------------------|------------|
| `cloudflare-api-token` | `cert-manager` | `secret/data/local/infra/cloudflare/api-token` | `configs/secrets/cluster-external-secrets/cloudflare.yaml` (kind `ExternalSecret` despite the directory: the ClusterIssuer needs it in one namespace) |
| `payment-webhook-hmac` | `payment` | `secret/data/local/services/payment/webhook-hmac` | `configs/secrets/payment-webhook-external-secrets.yaml`: the HMAC key mockpay signs webhooks with and payment verifies |
| `keycloak-bootstrap-admin` | `identity` | `secret/data/local/infra/keycloak/admin` | `controllers/keycloak/external-secret.yaml` |
| `keycloak-oidc-clients` | `identity` | `secret/data/local/infra/keycloak/oidc-clients` | `controllers/keycloak/external-secret-oidc-clients.yaml` |
| `grafana-oidc-client` | `monitoring` | `secret/data/local/infra/keycloak/oidc-clients` | `configs/observability/grafana/external-secret-oidc.yaml` |
| `flux-web-config` | `flux-system` | `secret/data/local/infra/keycloak/oidc-clients` | `configs/flux-web/external-secret.yaml` |
| `rustfs-credentials` | `rustfs` | `secret/data/local/infra/rustfs/root` | `controllers/storage/rustfs/external-secret.yaml` |
| `rustfs-consumer-credentials` | `rustfs` | `secret/data/local/infra/rustfs/{cnpg,pyroscope,clickhouse,peerdb}` | `controllers/storage/rustfs/external-secret.yaml` |

## Rotation schedule

| Credential | Type | Rotation today | Target |
|-----------|------|----------------|--------|
| Service runtime DB creds (10) | Database-engine static role | Automatic, `rotation_period=720h`; scheduler-driven rotation audited on 2026-10-19 | Same: [rotation runbook](../runbooks/postgresql/rotate-cnpg-service-password.md) |
| Migrator / `db_authz` / Temporal / Keycloak / PeerDB / CDC heartbeat DB creds (KV) | Static | Manual: [rotate-static-secret](../runbooks/secrets/rotate-static-secret.md) | Manual on a schedule (ADR-089) |
| ESO OpenBAO token | Kubernetes-auth service token | Auto (auth TTL) | Same |
| S3/backup creds (KV) | Static | Manual (`bao kv put` via staff OIDC login) | Static roles where supported |
| Root token | Initial token of the bootstrap | Revoked at the end of the bootstrap. A new one needs an existing privileged token ([Recovery keys](./openbao.md#recovery-keys-at-initialization)) | Same |

**Pooler passwords:** neither pooler holds one. PgDog uses passthrough auth
(`enabled_allow_change`, ADR-025) and PgBouncer `auth_query`, so a rotation
needs no pooler change.

## Monitoring

External Secrets Operator exposes Prometheus metrics, scraped by the
`external-secrets` ServiceMonitor in the `monitoring` namespace.

| Metric | Description | Proposed threshold |
|--------|-------------|--------------------|
| `externalsecret_sync_calls_error` | Total sync failures | Any increase |
| `externalsecret_status_condition{condition="Ready",status="False"}` | Unhealthy ExternalSecrets | Any value > 0 |
| `externalsecret_reconcile_duration` | Duration of the last reconcile (a gauge, in nanoseconds) | Above 30 seconds |

**Note:** The thresholds above are proposed. No PrometheusRule implements them yet
(a recorded gap; no OpenBAO/ESO alerts exist, consistent with the
[runbooks index gap note](../runbooks/README.md)).

Verify ESO sync status:

```bash
kubectl get externalsecret -A
kubectl get clusterexternalsecret
kubectl get clustersecretstore
```

## Where it lives

| Object | File |
|---|---|
| Namespace labels | [`kubernetes/infra/controllers/namespaces.yaml`](repo:homelab/kubernetes/infra/controllers/namespaces.yaml) |
| ResourceSet templates | [`kubernetes/apps/domains/`](repo:homelab/kubernetes/apps/domains/) |

## Limits

| Current | Planned / not yet deployed |
|---|---|
| KV v2 static secrets + database engine **static roles** for all ten service runtime logins (720h rotation; [ADR-025](../decisions/adr/ADR-025-pgdog-passthrough-dynamic-db-creds/), [ADR-089](../decisions/adr/ADR-089-postgresql-access-contract/)) | A rotation schedule for the logins that stay in KV; per-request dynamic roles |
| Kubernetes auth for ESO **+ OIDC for humans (shipped; [ADR-062](../decisions/adr/ADR-062-staff-groups-sso/))** | AppRole for CI/CD |
| Best-effort audit to stdout | Durable, fail-closed audit storage |
| Local floci KMS emulator (`awskms` auto-unseal, root token revoked; [ADR-024](../decisions/adr/ADR-024-floci-kms-emulator-auto-unseal/)) | Real cloud KMS (swap `endpoint`) |
| HTTP in-cluster OpenBAO listener | TLS listener and ESO `caBundle` |
| Dev placeholder Cloudflare token on local | Operator-supplied production token outside Git |

### Hardening workstreams

| Workstream | Why it matters | Source of truth |
|---|---|---|
| TLS for OpenBAO | Prevent plaintext OpenBAO traffic and allow ESO `caBundle` validation | [RFC-0020](../decisions/rfc/RFC-0020/) Slice 1 (planned) |
| Real cloud KMS | Swap the floci emulator's `endpoint` for a managed KMS (auto-unseal itself shipped: ADR-024) | [RFC-0008](../decisions/rfc/RFC-0008/) |
| Rotation of the KV database logins | Migrators, `db_authz`, Temporal, Keycloak, PeerDB and the CDC heartbeat rotate by hand, with no schedule yet; all ten runtime logins already rotate (ADR-025, ADR-089) | [Static roles and planned dynamic credentials](./openbao.md#static-roles-and-planned-dynamic-credentials) |
| Break-glass access | Staff OIDC is the only working admin path. The recovery-key ceremony answers 403, so an outage of Keycloak or the edge locks admins out | [RFC-0008](../decisions/rfc/RFC-0008/) |
| Durable audit | Make secret access reconstructable after incidents | [ADR-004](../decisions/adr/ADR-004-enable-openbao-audit-logging/) |
| Cloudflare token handling | Keep production DNS-01 token outside Git and re-seed fresh clusters safely | [Seed bootstrap-only token](../runbooks/secrets/openbao-initial-setup.md) |

## Related

### On this site

| Need | Canonical doc |
|---|---|
| Understand the platform secrets, TLS and trust chain | [Platform pipeline](#platform-pipeline) |
| Understand OpenBAO internals: HA/Raft, seal, auth, engines, policies | [OpenBAO Architecture](./openbao.md) |
| Add, rotate, or troubleshoot an ESO-managed secret | [Runbooks](../runbooks/secrets/) |
| Understand cert-manager, Let's Encrypt DNS-01, and `platform-edge-tls` | [cert-manager + Let's Encrypt](../networking/cert-manager.md) |
| Understand `homelab-ca-bundle`, namespace opt-in, and CA rotation | [Trust distribution with trust-manager](../networking/cert-manager.md#trust-distribution-with-trust-manager) |
| Study production hardening targets | [§ Limits](#limits) and [RFC-0008](../decisions/rfc/RFC-0008/) |
| Review accepted decisions | [ADR-004](../decisions/adr/ADR-004-enable-openbao-audit-logging/) and [ADR-005](../decisions/adr/ADR-005-openbao-ha-raft/) |

- [OpenBAO Architecture](./openbao.md): OpenBAO internals and learning notes.
- [Runbooks](../runbooks/secrets/): add, rotate, bootstrap, and troubleshoot secrets.
- [cert-manager + Let's Encrypt + trust-manager](../networking/cert-manager.md): TLS issuance for `platform-edge-tls` and CA bundle distribution. [TLS topology](../networking/tls-hops.md#tls-topology): which hops are TLS today and whether they are verified.
- [OpenBAO file reference](./openbao-deployment.md#where-it-lives): canonical manifest paths.
- [RFC-0008](../decisions/rfc/RFC-0008/): production secrets hardening and parity matrix.
