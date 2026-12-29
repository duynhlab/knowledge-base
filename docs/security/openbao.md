---
type: explanation
summary: "How OpenBAO stores, unseals, authenticates and issues credentials on the platform, and which parts are deployed on local Kind or still planned."
verified: "2026-12-29 homelab@3bf76ae5"
---

# OpenBAO architecture

This page explains the OpenBAO internals for platform operators: storage and HA, sealing, authentication, secret engines and policies, with the current local Kind behavior and production-target learning notes. Much of it describes the **production target**. What the local Kind cluster actually runs today, the KV paths and the manifests are in the [deployment reference](openbao-deployment.md).

## Why it exists

OpenBAO HA replaced HashiCorp Vault in dev mode as the secret store of the platform.

**OpenBAO** is an open-source fork of HashiCorp Vault, created after the BSL license change in 2023. It is:

- **MPL 2.0 licensed**: an OSI-approved open-source licence
- **API-compatible with Vault** for what the platform uses: ESO connects through its Vault provider, and Kubernetes auth works the same way
- **OpenSSF Sandbox project**: hosted by the Open Source Security Foundation, part of the Linux Foundation
- **Familiar to Vault users**: the CLI is `bao` instead of `vault`, with the same REST API paths (`/v1/...`)
- **Actively maintained**: the platform deploys OpenBAO 2.7.4 with the OpenBAO Helm chart, pinned at 0.30.9

### Migration from Vault dev mode

The migration is finished: no Vault runs on the platform. The third column is the production target, and the last one is what local Kind runs today.

| Problem | Vault dev mode | OpenBAO production target | OpenBAO on local Kind |
|---------|---------------|-------------------|---|
| Data persistence | ❌ In-memory, lost on restart | ✅ Raft PVC, survives reboots | Deployed |
| Unseal | ❌ Always unsealed with root token | ✅ Auto-unseal via a cloud KMS | Deployed with the floci KMS emulator |
| TLS | ❌ HTTP only | ✅ TLS everywhere | Planned: the listener is plain HTTP |
| High availability | ❌ Single node | ✅ 3-node Raft cluster | Deployed |
| Root token | ❌ Static `root` in Git | ✅ Revoked after init, operator access via OIDC | Deployed |
| DB credentials | ❌ Static `postgres/postgres` | ✅ Dynamic, TTL-based, per-service | Partly: static roles rotate the ten runtime logins. Per-request credentials are planned |
| Multi-environment | ❌ One flat namespace | ✅ KV path prefixes: `secret/local/`, `secret/staging/`, `secret/prod/` | Only `secret/local/` exists |
| License | ❌ BSL (non-OSS) | ✅ Apache 2.0 |

This table is the canonical **Vault → OpenBAO** comparison (the legacy
`vault.md` dev-mode doc has been retired). The decision and the rejected
alternatives are recorded in
[ADR-005](../decisions/adr/ADR-005-openbao-ha-raft/); the dev-vs-prod
seal/TLS/credential tradeoffs and how to close them are in
[RFC-0008](../decisions/rfc/RFC-0008/) and the [deployment reference](openbao-deployment.md).

## How it works

Three PVC-backed Raft peers form a quorum behind the in-cluster service. External Secrets Operator (ESO) authenticates with a Kubernetes service account, reads the KV engine and writes Kubernetes Secrets for pods to consume.

On local Kind, pods self-unseal at boot using the floci KMS emulator (RFC-0008 / ADR-024). The database engine rotates ten runtime logins across both clusters, with one static role per login (ADR-025, ADR-089). Staff sign in with OIDC through the `duynhlab-staff` realm. Group membership determines their team policies (ADR-062).

In the diagram, dashed **(planned)** nodes and edges are designed but not yet deployed (per-request dynamic DB creds, AppRole, real cloud KMS). Everything else is live on local Kind.

### Secret delivery and availability

```mermaid
flowchart TD
    subgraph consumers["Consumers"]
        operators["Operators<br/>human login"]:::external
        cicd["CI/CD pipelines"]:::external
        eso["External Secrets Operator<br/>ClusterSecretStores openbao + openbao-db"]:::platform
        pods["App / infra / DB pods<br/>read env + volumes"]:::service
    end

    subgraph obns["Namespace: openbao"]
        svc["openbao Service<br/>:8200 HTTP (TLS planned)"]:::platform
        subgraph raft["OpenBAO HA — Raft quorum, PVC-backed"]
            bao0[("openbao-0<br/>active")]:::data
            bao1[("openbao-1<br/>standby")]:::data
            bao2[("openbao-2<br/>standby")]:::data
        end
        subgraph engines["Secret engines"]
            kv["KV v2 · secret/<br/>static creds"]:::platform
            db["Database · database/<br/>10 runtime static roles (720h)"]:::platform
            dyn["Database · per-request<br/>dynamic creds (planned)"]:::planned
            transit["Transit · transit/<br/>(planned, unused)"]:::planned
        end
        subgraph authm["Auth methods"]
            k8sauth["kubernetes/<br/>ESO service accounts"]:::platform
            oidc["oidc/<br/>Keycloak duynhlab-staff<br/>groups → team policies (ADR-062)"]:::platform
            approle["approle/ (planned)"]:::planned
        end
    end

    floci[("floci KMS emulator<br/>awskms auto-unseal (Kind)")]:::data
    kms["Cloud KMS auto-unseal<br/>(planned, prod)"]:::planned
    k8ssecret[("Kubernetes Secret<br/>managed-by external-secrets")]:::data
    cnpg[("CNPG platform-db / product-db")]:::data

    eso -->|"login (SA token)"| k8sauth
    eso -->|"read KV + static-creds"| svc
    svc --> raft
    raft --- engines
    raft --- authm
    eso -->|"materialize"| k8ssecret
    k8ssecret --> pods
    floci -->|"unwrap root key (awskms)"| raft
    operators -->|"SSO — Keycloak staff realm"| oidc
    cicd -.->|"planned"| approle
    db -->|"rotate runtime passwords<br/>as vault_rotator · sslmode=require"| cnpg
    dyn -.->|"per-request creds (planned)"| cnpg
    kms -.->|"replaces floci in prod (planned)"| raft

    subgraph legend["Legend"]
        lpf["platform / control plane"]:::platform
        ldt["data / persistent store"]:::data
        lsv["consumer service"]:::service
        lex["external actor"]:::external
        lpl["planned — not deployed"]:::planned
    end

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
```

### Storage backends

OpenBAO encrypts all data before writing to storage. The backend only holds
ciphertext, so the choice affects availability and operations, not
confidentiality.

| Backend | Use it for | Homelab status |
|---------|-----------|----------------|
| Integrated Raft (recommended) | Built-in distributed storage, no external database. Three peers form a quorum. | Deployed: 3-node HA, 10Gi PVC per node |
| PostgreSQL | Database-backed storage with HA. Availability follows that database. | Not used |
| PebbleDB | Single-node deployments only. No HA. | Not used |
| In-memory | Development and tests. Nothing survives a restart. | Not used |

Vault's Consul and MySQL backends are not in OpenBAO.

### Raft peers and quorum

```mermaid
sequenceDiagram
    autonumber
    participant Client as Client (ESO / Human)
    participant Active as openbao-0 (Active)
    participant Standby1 as openbao-1 (Standby)
    participant Standby2 as openbao-2 (Standby)
    participant Raft as Raft Log (PVC)

    Client->>Active: HTTP :8200 (TLS planned) — write request
    Active->>Raft: Append log entry
    Active->>Standby1: Replicate (port 8201)
    Active->>Standby2: Replicate (port 8201)
    Standby1-->>Active: ACK
    Standby2-->>Active: ACK
    Active-->>Client: Response

    note over Standby1,Standby2: A standby serves a read that needs no storage write.\nIt forwards everything else to the active node (mTLS, port 8201)

    note over Active: If Active crashes:
    Standby1->>Standby2: Leader election
    Standby1->>Raft: Becomes new Active
```

## Sealing and unsealing

Unsealing is the process of decrypting the root key so OpenBAO can serve requests. OpenBAO always starts **sealed**.

### Shamir and auto-unseal

```mermaid
flowchart LR
    subgraph local["local Kind — DEPLOYED (RFC-0008 / ADR-024)"]
        floci[("floci KMS emulator<br/>alias/openbao-unseal")]
        floci -->|"awskms unwrap at boot"| baoL["OpenBAO self-unseals<br/>no Shamir key, no CronJob"]
    end

    subgraph prod["Auto-Unseal (EKS/GKE) — planned"]
        kms["AWS KMS / GCP KMS<br/>(key never leaves KMS)"]
        env["IRSA / Workload Identity<br/>(no static credentials)"]
        kms --> env --> baoP["OpenBAO self-unseals<br/>on pod start"]
    end

    subgraph recovery["Recovery key — authorization only"]
        sk["Recovery key (1 share)<br/>in openbao-init-keys"]
        sk -->|"authorizes"| baoS["root token generation<br/>unseal API after a manual seal"]
        sk -.->|"cannot decrypt"| rk["root key"]
    end

    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
    class floci,baoL data;
    class kms,env,baoP planned;
```

On this platform OpenBAO no longer uses the Shamir + unsealer-CronJob path: pods
**self-unseal at boot** via `seal "awskms"` pointed at the floci emulator
(`alias/openbao-unseal`). Production swaps floci's `endpoint` for a real cloud KMS.

Shamir's algorithm now only splits the **recovery key**. That key authorizes operations
such as root token generation. It cannot decrypt the root key, so it cannot unseal
OpenBAO when the KMS key is lost. A permanently lost KMS key means the cluster cannot
be recovered, even from a Raft snapshot.

### The awskms seal is a plugin (OpenBAO 2.7+)

OpenBAO 2.7 removed the provider seals (`awskms`, `gcpckms`, `azurekeyvault`, …)
from its binary; they ship as external **KMS plugins** in the `openbao-plugins`
collection. The server config therefore declares the plugin next to the seal, and
the two names must match:

```hcl
plugin_directory     = "/openbao/data/plugins"
plugin_auto_download = true

plugin "kms" "awskms" {
  image = "ghcr.io/openbao/openbao-plugin-kms-aws:v0.1.0@sha256:fe9fb948…"
}

seal "awskms" { … unchanged, still pointing at floci … }
```

How it behaves, as measured on Kind on 2026-09-29:

- **First start:** each server downloads the plugin from GHCR *before* it unseals
  and logs `Auto Seal: awskms (builtin: false, …)`. A failed download fails startup
  (`plugin_download_behavior` defaults to `fail`), so a registry outage shows up as
  a crash rather than a sealed server that looks healthy.
- **Restart:** the binary is cached on the Raft PVC (`/openbao/data/plugins`), so a
  restarted pod logs `plugin is cached on disk, skipping download` and unseals with
  no network call to GHCR.
- **Pinning:** the image is pinned by its multi-arch index digest. `sha256sum` is
  deliberately unset because it is a per-architecture binary checksum and would break
  an arm64 host.
- **Upgrading the plugin** means changing the digest. Upgrading OpenBAO is changing
  the chart pin in `helmrelease.yaml`, which is no longer a floating range.

### Recovery keys at initialization

With auto-unseal, `operator init` issues **recovery keys** (break-glass) instead of
Shamir unseal keys: the KMS wraps/unwraps the root key, so nodes self-unseal at boot.
In production the recovery key is split into shares, and each share is encrypted with one
operator's PGP key, so no single operator holds the full key. The first command below is
the production target. Both initialize a new, empty cluster and are not for a running one:

```bash
# Production: KMS auto-unseal, recovery key split across operators' PGP keys
bao operator init \
  -recovery-shares=5 \
  -recovery-threshold=3 \
  -recovery-pgp-keys="keybase:devops1,keybase:devops2,keybase:devops3,keybase:devops4,keybase:devops5" \
  -root-token-pgp-key="keybase:devops-lead"

# Local Kind (this platform, floci awskms): single recovery key, stored in openbao-init-keys
bao operator init -recovery-shares=1 -recovery-threshold=1
```

**Deployed here (RFC-0008 / ADR-024):** the bootstrap Job runs the local form above,
configures OpenBAO, then **revokes the root token** (its copy in `openbao-init-keys`
becomes inert). Day-2 admin uses the staff OIDC login with the `infra-team` policy.

**Note:** The recovery key alone does not give access on this platform. Since OpenBAO 2.6
`bao operator generate-root` calls an authenticated endpoint, and the older unauthenticated
endpoints are disabled by default. The command answered `403 permission denied` on Kind on
2026-08-07 (2.6.1) and 2026-08-25 (2.6.2), and the server config does not change those
defaults. If the OIDC login is down, restore Keycloak and the edge first. The listener option
that enables the older endpoints again is in
[If the issuer or the edge is down](../runbooks/secrets/add-secret-live-cluster.md#if-the-issuer-or-the-edge-is-down).

### Provisioning the floci KMS alias

`seal "awskms"` resolves `alias/openbao-unseal` via `DescribeKey` **at OpenBAO server
startup**, so the alias must already exist in floci, or every OpenBAO pod crashes with
`Error configuring seal "awskms": Alias not found`. Two non-obvious consequences:

1. **Chicken-and-egg → a Job in OpenBAO's own Flux wave.** The alias **cannot** be
   created by the `openbao-bootstrap` Job's main script, because that first waits for
   OpenBAO `:8200`, which never comes up without the alias. A dedicated **`floci-kms-init`
   Job** creates the
   KMS key + alias, talking **only to floci** (unsigned AWS-JSON over `wget`; floci is
   zero-auth). **Its placement is load-bearing:** it lives in the `floci` overlay of the
   **`controllers-local`** wave, next to the floci Deployment and the OpenBAO HelmRelease.
   If it instead lived in `secrets-local` (which `dependsOn: controllers-local`,
   `wait: true`) it could only run *after* the OpenBAO HR is Ready, which never happens
   without the alias → a hard deadlock on a clean boot. Co-located, the Job creates the
   alias while OpenBAO crash-retries, so both converge in one wave.
   `controllers-local` `wait: true` is satisfied meanwhile because OpenBAO's readiness
   probe is deliberately permissive (`sealedcode=200&uninitcode=200` → a running-but-sealed
   pod counts Ready).
2. **`enableServiceLinks: false` on floci.** The floci pod carries this because
   Kubernetes otherwise injects a `FLOCI_PORT=tcp://<clusterIP>:4566` service-link env
   (from the same-named Service) that floci's Quarkus config reads as its port and
   crashes ("expected an integer, got tcp://…").

```mermaid
sequenceDiagram
    participant J as floci-kms-init Job
    participant F as floci (KMS)
    participant B as OpenBAO pods
    J->>F: CreateKey + CreateAlias(alias/openbao-unseal)
    Note over B: same wave — crash-retries only if it starts before the alias
    B->>F: seal awskms — DescribeKey(alias/openbao-unseal)
    F-->>B: key info → unwrap root key → self-unseal
```

## Authentication methods

### How OpenBAO authenticates clients

OpenBAO verifies a client's identity before it issues a token. Each auth method
suits a different kind of client. The status column shows what this platform
deploys today.

| Method | Best for | Key features | Homelab status |
|--------|----------|--------------|----------------|
| Kubernetes (`auth/kubernetes/`) | Pods running in Kubernetes or OpenShift | Service account tokens, automatic. OpenBAO validates them through the TokenReview API. | Deployed: ESO logs in with its service account (`eso-reader`) |
| OIDC (`auth/oidc/`) | Human users, SSO | Browser or CLI login through an identity provider such as Keycloak, OpenShift OAuth, Azure AD, or Okta | Deployed: Keycloak `duynhlab-staff` realm, groups mapped to team policies ([ADR-062](../decisions/adr/ADR-062-staff-groups-sso/)) |
| LDAP (`auth/ldap/`) | Enterprise directories | Active Directory, OpenLDAP. Users and groups map to policies. | Not used |
| AppRole (`auth/approle/`) | CI/CD, automation | Role ID plus Secret ID | Planned: GitHub Actions (`cicd-deploy` policy, [Policies](#policies)) |
| Userpass (`auth/userpass/`) | A small set of named users without an identity provider | Username and password stored in OpenBAO | Not used: OIDC covers human access |
| Cert (`auth/cert/`) | Clients holding a TLS client certificate | Login with a certificate that chains to a trusted CA | Not used: needs the TLS listener, which is disabled (`tlsDisable: true`) |
| JWT (`auth/jwt/`) | Workloads or CI with signed JWTs from a trusted issuer | Validates JWTs against an issuer. The `oidc` mount name is an alias of the same method. | Not used: the staff login uses `auth/oidc/` |
| AWS, Azure, GCP | Workloads running on the matching cloud | Authenticate with the cloud provider's identity. They are external plugins, not part of the OpenBAO binary. | Not used: the platform runs on Kind with no cloud identity |
| Token (`auth/token/`) | Direct access and bootstrap | Simple, but the token itself is the credential, so it is the least secure option | Bootstrap only: the root token is revoked after init ([Sealing and unsealing](#sealing-and-unsealing)) |

```mermaid
flowchart TD
    subgraph consumers["Consumers"]
        eso_sa["ESO ServiceAccount\nexternal-secrets/external-secrets-system"]
        infra["infra-team member\n(Keycloak staff realm SSO)"]
        sre["sre-team member\n(Keycloak staff realm SSO)"]
        devx["dev-team member\n(Keycloak staff realm SSO)"]
        gha["GitHub Actions\n(CI/CD — planned)"]
    end

    subgraph authmethods["OpenBAO Auth Methods"]
        k8sauth["Kubernetes Auth\nauth/kubernetes/\nValidates K8s SA tokens\nvia TokenReview API"]
        oidcauth["OIDC Auth — auth/oidc/ (ADR-062)\nKeycloak realm duynhlab-staff\ngroups claim → external identity groups"]
        approlauth["AppRole Auth\nauth/approle/ (planned)\nrole_id + secret_id for CI/CD"]
    end

    subgraph policies["Policies Issued"]
        p_eso["eso-read\nread secret/{data,metadata}/local/{databases,infra,services,auth}/*\nread database/static-creds/&lt;svc&gt;-runtime (10)"]
        p_infra["infra-team\nfull access (renamed from devops-admin)"]
        p_sre["sre-team\nread-only secret/local/infra/*"]
        p_default["default only\n(dev-team maps to no policy — deliberate)"]
        p_cicd["cicd-deploy (planned)"]
    end

    eso_sa --> k8sauth --> p_eso
    infra --> oidcauth --> p_infra
    sre --> oidcauth --> p_sre
    devx --> oidcauth --> p_default
    gha -.->|"planned"| approlauth -.-> p_cicd
```

### Kubernetes authentication for ESO

ESO authenticates to OpenBAO using its Kubernetes ServiceAccount token. OpenBAO validates the token against the Kubernetes TokenReview API.

```mermaid
sequenceDiagram
    autonumber
    participant ESO as ESO Pod
    participant K8s as Kubernetes API (TokenReview)
    participant BAO as OpenBAO

    ESO->>K8s: TokenRequest for ServiceAccount external-secrets\n(serviceAccountRef in the store)
    ESO->>BAO: POST /v1/auth/kubernetes/login\n{role: "eso-reader", jwt: "<SA token>"}
    BAO->>K8s: POST /apis/authentication.k8s.io/v1/tokenreviews\n{token: "<SA token>"}
    K8s-->>BAO: TokenReview response\n{authenticated: true, serviceaccount: "external-secrets"}
    BAO->>BAO: Verify bound_service_account_names\nVerify bound_service_account_namespaces
    BAO-->>ESO: Vault token\n{policies: ["eso-read"], ttl: "1h"}
    ESO->>BAO: GET /v1/secret/data/local/databases/product-db/product\nAuthorization: Bearer <token>
    BAO-->>ESO: Secret data
    ESO->>K8s: Create/Update K8s Secret
```

**Note:** Reviewer-JWT pitfall: when configuring `auth/kubernetes/config`, **omit** `token_reviewer_jwt` and set `disable_local_ca_jwt=false`. OpenBAO will then call `TokenReview` using its own pod's auto-rotated SA token (long-lived projected token, refreshed by kubelet).

If you instead pass `token_reviewer_jwt=@/var/run/secrets/.../token` from the bootstrap Job's pod, that token is bound by `BoundServiceAccountTokenVolume` to ~1 h. After it expires every login fails with `permission denied` and ESO breaks platform-wide. See [Reviewer JWT auth failure](../runbooks/secrets/reviewer-jwt-auth-failure.md) for the runtime recovery procedure.

### Staff SSO with OIDC (deployed, ADR-062)

One identity for every infra tool: the same staff-realm token model Grafana
uses. The server-side discovery fetch reaches the PUBLIC issuer host through
the in-cluster hairpin (CoreDNS rewrite → `edge` Service), trusted via the
CA of the live `homelab-ca` issuer (the `openbao-idp-trust` Certificate), because OpenBAO's single
`oidc_discovery_url` must equal the token issuer and cannot split URLs the way
Grafana does. Config is written by the `openbao-oidc-config` Job (the second
ADR-025 pattern-A configurator: k8s auth, no root token), one Flux wave
after the edge is serving.

```mermaid
sequenceDiagram
    autonumber
    participant Op as Operator (UI or CLI)
    participant BAO as OpenBAO
    participant KC as Keycloak (realm duynhlab-staff)

    Op->>BAO: UI: Method "OIDC" · CLI: bao login -method=oidc
    BAO->>KC: fetch .well-known/openid-configuration<br/>(https://id.duynh.me — CoreDNS hairpin → edge)
    BAO-->>Op: Redirect browser to authorization_endpoint
    Op->>KC: Log in with a staff account of the infra-team group
    KC-->>BAO: code → tokens (claims: groups=["infra-team"])
    BAO->>BAO: groups claim → external identity group infra-team<br/>(group-alias on the oidc mount)
    BAO-->>Op: token {policies: default + infra-team, ttl: 1h}
    Op->>BAO: bao token lookup → identity_policies: [infra-team]
    note over Op,BAO: sre-team → read-only infra KV<br/>dev-team → default only (deliberate)
```

## Secret engines

Secrets engines store, generate, or encrypt data. Each engine is mounted at a
path, and the status column shows which mounts this platform enables.

| Engine | Mount | What it does | Homelab status |
|--------|-------|--------------|----------------|
| KV (v2) | `secret/` | Static secret storage with optional versioning | Deployed: static credentials, [Static secrets in KV v2](openbao-deployment.md#static-secrets-in-kv-v2) |
| Database | `database/` | Generates or rotates credentials for databases | Deployed: static roles rotate 10 runtime logins (720h). Per-request dynamic roles are planned, [Static roles and planned dynamic credentials](#static-roles-and-planned-dynamic-credentials). |
| PKI | `pki/` | Certificate Authority that issues TLS certificates | Not used: certificates come from cert-manager ([cert-manager.md](../networking/cert-manager.md)) |
| Transit | `transit/` | Encryption as a Service: encrypt and decrypt data without storing keys in the caller | Planned, unused (see [How it works](#how-it-works) diagram) |
| SSH | `ssh/` | Signs SSH keys and issues one-time passwords | Not used |

See the [KV v2 paths, keys and consumers](openbao-deployment.md#static-secrets-in-kv-v2).

### Static roles and planned dynamic credentials

**✅ Deployed: pattern-A static roles on both clusters** ([ADR-025](../decisions/adr/ADR-025-pgdog-passthrough-dynamic-db-creds/) records the pattern choice, [ADR-089](../decisions/adr/ADR-089-postgresql-access-contract/) the one-writer rule; [RFC-0008](../decisions/rfc/RFC-0008/) the roadmap).
The database secrets engine is **enabled** and rotates all ten service runtime
logins: four on platform-db and six on product-db. Everything below describing
*per-request dynamic* roles is still **planned**; migrators, `db_authz`, `vault_rotator`,
Temporal, Keycloak, the PeerDB roles and the CDC heartbeat role stay on KV v2 static
credentials.

**What is deployed today.** The engine rotates the passwords of *fixed* PostgreSQL
roles instead of minting per-request users:

- The bootstrap pre-provisions the pieces the engine needs without root: the
  `db-configurator` policy + Kubernetes-auth role (bound to SA
  `openbao-db-configurator` in ns `platform` and ns `product`) and `eso-read`
  grants on `database/static-creds/<svc>-runtime` for all ten runtimes
  (`openbao-bootstrap/configmap.yaml`).
- One `openbao-db-config` Job per cluster
  (`configs/databases/clusters/{platform-db,product-db}/openbao-db-config.yaml`),
  each in its cluster's namespace so it reads its own `vault_rotator` Secret and
  neither cluster can block the other. They run in the **databases wave**, after
  the cluster is up, because `database/config` validates the live PG connection,
  which the bootstrap (secrets wave) cannot. Each logs in via Kubernetes auth (no
  root token), enables the engine, reads its PostgreSQL administrator credential
  from the ESO-managed `<cluster>-vault-rotator-secret`, writes
  `database/config/<cluster>` (postgresql plugin, `sslmode=require`,
  `allowed_roles` its `<svc>-runtime` roles), and creates one static role per
  runtime login with `rotation_period=720h`. `vault_rotator` holds `ADMIN` on
  each runtime role (bootstrap SQL in `instance.yaml`), which is all
  `ALTER ROLE … PASSWORD` needs.
- ESO reads the rotated credential through a **second ClusterSecretStore `openbao-db`**
  (`configs/secrets/cluster-secret-store-db.yaml`): the default `openbao` store is
  pinned to the KV v2 mount, so this store uses `version: "v1"` with no `path` to read
  the raw engine path `database/static-creds/<svc>-runtime` verbatim (KV-v2 semantics
  would insert `/data/` and 403).
- `<cluster>-<svc>-runtime-secret` ExternalSecrets (the cluster's namespace and
  the service's namespace, `refreshInterval: 15s`) materialise it. The service mounts the Secret as
  a directory and reads `DB_PASSWORD_FILE` on every new connection; its container has
  no `DB_PASSWORD` env. The `DatabaseRole` has no `passwordSecret`, so OpenBAO is the
  only writer.
- **Rotation window.** OpenBAO changes the password in PostgreSQL at once; a pod
  sees it after the next ESO refresh (every 15 s) plus the kubelet's Secret-volume sync (up to
  its sync period, 1 m by default). Open connections are unaffected; a *new*
  connection inside that window fails authentication. Measured numbers live in the
  ADR-089 history.

The diagram draws platform-db. product-db is the same shape in namespace
`product`: its own `vault_rotator`, `openbao-db-config` Job and
`database/config/product-db` with six static roles.

```mermaid
flowchart LR
    kv[("KV secret/local/databases/<br/>platform-db/vault-rotator<br/>(random per cluster)")]:::data
    adm["ExternalSecret → Secret<br/>platform-db-vault-rotator-secret<br/>(store openbao, ns platform)"]:::platform
    dbrole["DatabaseRole vault_rotator<br/>(CNPG sets its password)"]:::platform
    job["openbao-db-config Job<br/>(databases wave, k8s auth<br/>db-configurator — no root)"]:::platform
    eng["database/config/platform-db<br/>static roles notification · user<br/>shipping · review -runtime (720h)"]:::platform
    pg[("platform-db (CNPG)<br/>&lt;svc&gt;_runtime · vault_rotator")]:::data
    store["ClusterSecretStore openbao-db<br/>(v1 — raw engine paths)"]:::platform
    es["ExternalSecrets<br/>platform-db-&lt;svc&gt;-runtime-secret<br/>(2 ns each, 15s)"]:::service

    kv --> adm
    adm -->|"passwordSecret"| dbrole
    dbrole --> pg
    adm -->|"admin credential (stdin)"| job
    job -->|"enable + configure"| eng
    eng -->|"as vault_rotator (ADMIN on each runtime):<br/>ALTER ROLE ... PASSWORD (720h)"| pg
    store -->|"read database/static-creds/&lt;svc&gt;-runtime"| eng
    es --> store

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
```

The rest of this section is the **planned** end-state: the engine generating
short-lived, unique PostgreSQL credentials on demand, so no static application
passwords need exist. ESO does not renew a lease. Each refresh requests a new
credential, and the old one ends with its lease.

#### Per-request dynamic credentials (planned)

```mermaid
sequenceDiagram
    autonumber
    participant ESO as External Secrets Operator
    participant BAO as OpenBAO (Database Engine)
    participant PG as PostgreSQL (product-db)
    participant App as Application Pod

    note over ESO,App: Every refresh (interval shorter than the lease TTL)

    ESO->>BAO: GET /v1/database/creds/product-app-rw\n(using K8s auth token)
    BAO->>PG: CREATE ROLE "v-k8s-product-app-rw-1711584000"\nWITH LOGIN PASSWORD 'Xk9mN3pQ...'\nVALID UNTIL '2026-03-27T15:00:00Z'
    BAO->>BAO: Record lease_id (TTL: 1h)\nSchedule revocation at expiry
    BAO-->>ESO: {username: "...", password: "...", lease_id: "...", ttl: "1h"}
    ESO->>K8s: Update K8s Secret product-db-product-creds
    App->>K8s: Mount secret (env/volume)
    App->>PG: Connect with new credentials

    note over BAO,PG: On previous lease expiry:
    BAO->>PG: DROP ROLE "v-k8s-product-app-rw-<old-ts>"
    note over PG: Old user automatically removed
```

#### Database connection configuration (planned)

```mermaid
flowchart LR
    subgraph cnpg_setup["planned — product-db Connection Setup (one-time)"]
        vault_admin["vault_admin user\n(created in PG with CREATEROLE)\nstored as static role\nin OpenBAO"]
        db_engine["OpenBAO Database Engine\ndatabase/config/product-db\nconnection_url: postgres://...\nallowed_roles: *-app-rw, *-readonly"]
        vault_admin --> db_engine
    end

    subgraph roles["planned — Dynamic Roles (per database)"]
        r1["product-app-rw\nCREATE, SELECT, INSERT,\nUPDATE, DELETE\nTTL: 1h / max: 24h"]
        r2["product-readonly\nSELECT only\nTTL: 8h / max: 24h"]
        r3["cart-app-rw\nTTL: 1h"]
        r4["order-app-rw\nTTL: 1h"]
    end

    subgraph consumers2["Consumers"]
        eso2["ESO → App Pods\n(via ExternalSecret)"]
        dev2["Developers\n(bao read database/creds/...)"]
        data2["Data Team\n(bao read database/creds/*-readonly)"]
    end

    db_engine --> r1 & r2 & r3 & r4
    r1 & r3 & r4 --> eso2
    r1 & r2 & r3 & r4 --> dev2
    r2 --> data2
```

#### Role SQL templates

**Read-Write role** (application service):
```sql
-- Creation statement (executed by OpenBAO when credential requested)
CREATE ROLE "{{name}}" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}';
GRANT CONNECT ON DATABASE product TO "{{name}}";
GRANT USAGE ON SCHEMA public TO "{{name}}";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "{{name}}";
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "{{name}}";

-- Revocation statement (executed by OpenBAO on lease expiry)
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM "{{name}}";
DROP ROLE IF EXISTS "{{name}}";
```

**Read-only role** (data team / analytics):
```sql
-- Creation statement
CREATE ROLE "{{name}}" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}';
GRANT CONNECT ON DATABASE product TO "{{name}}";
GRANT USAGE ON SCHEMA public TO "{{name}}";
GRANT SELECT ON ALL TABLES IN SCHEMA public TO "{{name}}";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO "{{name}}";

-- Revocation statement
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM "{{name}}";
DROP ROLE IF EXISTS "{{name}}";
```

## Database credential workflows

**Current state.** No database password is in Git: migrator, `db_authz`,
`vault_rotator`, Temporal, Keycloak, PeerDB and CDC heartbeat passwords are random per
cluster in KV v2,
and OpenBAO rotates all ten service runtime passwords through static roles
([Static roles and planned dynamic credentials](#static-roles-and-planned-dynamic-credentials)). Per-request dynamic application users ([Database users in the planned design](#database-users-in-the-planned-design), [Credential flow for CloudNativePG product-db](#credential-flow-for-cloudnativepg-product-db) runtime part, [Leases, renewal and revocation](#leases-renewal-and-revocation)) are
still **planned**.

### Original problems and how they were closed

Historical: the problems below are the pre-RFC-0012 state that motivated this
design. The right column says what is deployed today and what is still planned.

```mermaid
flowchart TD
    subgraph problem["Original issues (historical)"]
        p1["❌ cart + order users\ncreated with hardcoded\nPASSWORD 'postgres'\nin postInitSQL"]
        p2["❌ All passwords = 'postgres'\nNo differentiation"]
        p3["❌ No rotation\nPasswords never change"]
        p4["❌ No team access\nDevs need DBA access\nto connect to DB"]
    end

    subgraph solution["Resolution"]
        s1["✅ deployed: owner, migrator, runtime\nroles per service (RFC-0029)\nno password in Git"]
        s2["✅ deployed: random per-cluster\nKV passwords; runtime logins\nare static roles"]
        s3["✅ deployed: static-role rotation\n720h, ESO refresh 15s"]
        s4["planned: dev 8h creds\nand data-team read-only\n(OIDC itself is deployed)"]:::planned
    end

    p1 -->|"Fixed: DatabaseRole + catalog Job"| s1
    p2 -->|"Fixed: random seeds + DB engine"| s2
    p3 -->|"Fixed: static role rotation"| s3
    p4 -.->|"planned: OIDC + dynamic roles"| s4

    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
```

### Database users in the planned design

**Planned** user model. Today the application user is the fixed
`<svc>_runtime` login whose password a static role rotates ([Static roles and planned dynamic credentials](#static-roles-and-planned-dynamic-credentials)), and the
owner is a `NOLOGIN` `<svc>_owner` that the migrator becomes at login
([authorization](../databases/postgresql/authorization.md)).

```mermaid
erDiagram
    POSTGRESQL_CLUSTER {
        string name
        string operator
        string version
    }

    DB_OWNER {
        string username
        string purpose "DDL + golang-migrate migrations"
        string managed_by "KV v2 static (ESO)"
        string rotation "90 days static role"
    }

    APP_USER {
        string username "v-k8s-{svc}-app-rw-{ts}"
        string purpose "Application read/write"
        string managed_by "DB Engine dynamic"
        string ttl "1h / max 24h"
    }

    READONLY_USER {
        string username "v-k8s-{svc}-readonly-{ts}"
        string purpose "Data team / analytics"
        string managed_by "DB Engine dynamic"
        string ttl "8h / max 24h"
    }

    MONITOR_USER {
        string username "{svc}_monitor"
        string purpose "pg_stat metrics only"
        string managed_by "KV v2 static"
        string rotation "manual"
    }

    POSTGRESQL_CLUSTER ||--o{ DB_OWNER : "1 per database"
    POSTGRESQL_CLUSTER ||--o{ APP_USER : "1 per service pod"
    POSTGRESQL_CLUSTER ||--o{ READONLY_USER : "per team member session"
    POSTGRESQL_CLUSTER ||--o{ MONITOR_USER : "1 per exporter"
```

### Credential flow for CloudNativePG product-db

This sequence answers how a product-db runtime password is created and
rotated today. platform-db follows the same steps in namespace `platform`.

```mermaid
sequenceDiagram
    autonumber
    participant Flux as Flux (GitOps)
    participant BAO as OpenBAO
    participant ESO as ESO
    participant Sec as Kubernetes Secrets
    participant CNPG as CloudNativePG Operator
    participant Cfg as openbao-db-config Job
    participant PG as PostgreSQL (product-db)
    participant App as Service pod

    note over Flux,App: Bootstrap (cluster creation)
    Flux->>ESO: Apply KV ExternalSecrets (bootstrap product, vault-rotator, db-authz, migrators)
    ESO->>BAO: Read secret/local/databases/product-db/...
    ESO->>Sec: Create basic-auth Secrets (cnpg.io/reload)
    Flux->>CNPG: Apply Cluster product-db (initdb.secret product-db-secret)
    CNPG->>PG: Runtime DatabaseRoles (attributes only), db_authz, vault_rotator, Databases
    note over PG: The role catalog Job creates each owner and migrator
    Flux->>Cfg: Apply Job in namespace product
    Cfg->>BAO: Write database/config/product-db and six static roles (720h)
    BAO->>PG: ALTER ROLE svc_runtime PASSWORD, as vault_rotator

    note over Flux,App: Runtime
    ESO->>BAO: Read database/static-creds/svc-runtime every 15 s
    ESO->>Sec: Update product-db-svc-runtime-secret
    Sec-->>App: kubelet refreshes the mounted file
    App->>PG: New connection reads DB_PASSWORD_FILE (through PgDog, verify-full)

    note over Flux,App: Rotation (every 720h or bao write -f database/rotate-role/svc-runtime)
    BAO->>PG: ALTER ROLE svc_runtime PASSWORD (new value)
    ESO->>BAO: Next read returns the new password
    ESO->>Sec: Update the Secret, the pod file follows
```

### Credential strategy for CloudNativePG (`platform-db`, `product-db`)

Every cluster now runs on **CloudNativePG**, so credentials follow the same
pattern everywhere: runtime passwords come from the database engine's static
roles, and every other platform-managed login password comes from OpenBAO KV v2, all
synced by ESO. Each service's runtime role and database are
declared in its **RFC-0012 file** (`ExternalSecret`s + `DatabaseRole` + `Database`)
that the operator applies; the owner and migrator roles come from the role catalog
Job. No service uses an operator-generated credential: CloudNativePG generates one only
for `platform`, the owner of the neutral bootstrap database in `platform-db`.

**Historical:** the retired Zalando operator managed its own K8s secrets
(`{user}.{cluster}.credentials.postgresql.acid.zalan.do`). The former `auth-db`,
`shared-db`, and `temporal-db` clusters were consolidated into **`platform-db`**
(RFC-0018). The `shared-db/*` compat paths were retired when the platform-db
services moved to the RFC-0029 roles; Temporal uses `platform-db/temporal`.

```mermaid
flowchart LR
    subgraph cnpg_platform["platform-db (CloudNativePG)"]
        p_shared["user / notification / shipping / review\nruntime: static-creds/svc-runtime\nmigrator: KV platform-db/svc-migrator"]
        p_temporal["temporal owner\n(platform-db/temporal)"]
        p_roles["service role(s)\n(RFC-0012 triplet:\nDatabaseRole + Database)"]
    end

    subgraph cnpg_product["product-db (CloudNativePG)"]
        prod_owners["product / inventory / cart / order / checkout / payment\nruntime: static-creds/svc-runtime\nmigrator: KV product-db/svc-migrator"]
        prod_roles["service role(s)\n(RFC-0012 triplet:\nDatabaseRole + Database)"]
    end

    subgraph management["Management"]
        eso_mgr["ESO\nKV v2 (1h) + database static-creds (15s)"]
        bao_db["OpenBAO database engine\nrotates runtime passwords (720h)"]
        cnpg_op["CloudNativePG Operator\napplies Database + DatabaseRole CRDs"]
    end

    eso_mgr --> p_shared & p_temporal & prod_owners
    cnpg_op --> p_roles & prod_roles
    bao_db -->|"ALTER ROLE as vault_rotator"| p_shared & prod_owners
```

## ESO integration

### ClusterSecretStore with planned TLS (RFC-0020 Slice 1)

**Deployed reality:** the local store uses `server: "http://openbao.openbao.svc.cluster.local:8200"`
with no `caBundle` (`kubernetes/infra/configs/secrets/cluster-secret-store.yaml`, OpenBAO runs
`tlsDisable: true` locally). The `https` + `caBundle` shape below is the
[RFC-0020](../decisions/rfc/RFC-0020/) Slice 1 target (listener TLS from `homelab-ca`; RFC-0008 owns the rest of the hardening).
Multi-env isolation is by **KV path prefix** (`secret/local/…`). OpenBAO also supports
namespaces, but the platform does not use them.

```yaml
apiVersion: external-secrets.io/v1
kind: ClusterSecretStore
metadata:
  name: openbao
spec:
  provider:
    vault:
      server: "https://openbao.openbao.svc.cluster.local:8200"  # planned (RFC-0020 Slice 1); http:// today
      path: "secret"
      version: "v2"
      caBundle: <base64-ca-cert>   # cert-manager issued CA (planned with TLS)
      auth:
        kubernetes:
          mountPath: "kubernetes"
          role: "eso-reader"
          serviceAccountRef:
            name: external-secrets
            namespace: external-secrets-system
```

### ExternalSecret for static KV

```yaml
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: product-db-secret
  namespace: product
spec:
  refreshInterval: 1h
  secretStoreRef:
    name: openbao
    kind: ClusterSecretStore
  target:
    name: product-db-secret
    creationPolicy: Owner
    deletionPolicy: Retain
    template:
      type: kubernetes.io/basic-auth   # CNPG requires basic-auth for passwordSecret
      metadata:
        labels:
          cnpg.io/reload: "true"    # Triggers CNPG to reload on rotation
  data:
    - secretKey: username
      remoteRef:
        key: secret/data/local/databases/product-db/product
        property: username
    - secretKey: password
      remoteRef:
        key: secret/data/local/databases/product-db/product
        property: password
```

### ESO sync flow

```mermaid
flowchart TD
    subgraph eso_flow["ESO Reconciliation Loop"]
        trigger["Timer: refreshInterval elapsed\n(KV 1h · database static-creds 15s)"]
        auth["Authenticate to OpenBAO\nvia K8s SA token → Vault token"]
        read["Read secret from OpenBAO\n(KV v2 or database static-creds)"]
        compare["Compare hash with\nexisting K8s Secret"]
        update["Update K8s Secret\n(if changed)"]
        reload["CNPG reloads a passwordSecret\nwith cnpg.io/reload: true\n(db_authz, vault_rotator)"]
        file["kubelet refreshes a mounted\nruntime Secret · pod reads\nDB_PASSWORD_FILE"]
        nochange["No-op\n(secret unchanged)"]
    end

    trigger --> auth --> read --> compare
    compare -->|"Changed"| update
    update -->|"KV Secret CNPG consumes"| reload
    update -->|"runtime Secret"| file
    compare -->|"Same"| nochange
```

## Policies

Policies follow the principle of **least privilege**. The one exception is `infra-team`, the administrator policy, which covers every path. `dev-team-rw`, `service-product` and `cicd-deploy` in the diagram are reference designs, not deployed policies.

### Policy hierarchy

```mermaid
flowchart TD
    root_policy["root policy\n(initial setup only — then revoked)"]

    subgraph human["Human Access Policies"]
        devops_admin["infra-team (deployed, ADR-062)\npath * incl. sudo\nUsed by: infra-team via staff OIDC\n(renamed from devops-admin)"]
        sre_ro["sre-team (deployed, ADR-062)\nRead-only secret/local/infra/*\nUsed by: sre-team via staff OIDC"]
        dev_rw["dev-team-rw (reference, not deployed)\nRead/write secret/local/services/*\nRead database/creds/* (dynamic — planned)"]
    end

    subgraph service["Service Policies"]
        eso_read["eso-read\nRead secret/{data,metadata}/local/{databases,infra,services,auth}/*\nRead database/static-creds/svc-runtime (10)\nUsed by: ESO K8s auth role"]
        configurators["db-configurator · oidc-configurator\nWrite database/config + static-roles · auth/oidc + groups\nUsed by: the two kinds of configurator Job"]
        svc_product["service-product (reference, not deployed)\nRead database/creds/product-app-rw\nUsed by: product SA (future direct auth)"]
    end

    subgraph cicd["CI/CD Policies"]
        cicd_deploy["cicd-deploy (planned)\nWrite secret/local/cicd/*\nRead secret/local/infra/*\nNo database access\nUsed by: GitHub Actions AppRole"]
    end

    root_policy -.->|"revoked after bootstrap"| devops_admin
    devops_admin & sre_ro & dev_rw & eso_read & configurators & svc_product & cicd_deploy
```

### Policy syntax example

```hcl
# eso-read: ESO service account policy (scoped paths, not wildcard)
path "secret/data/local/databases/*" {
  capabilities = ["read", "list"]
}
path "secret/metadata/local/databases/*" {
  capabilities = ["read", "list"]
}
path "secret/data/local/infra/*" {
  capabilities = ["read", "list"]
}
path "secret/metadata/local/infra/*" {
  capabilities = ["read", "list"]
}
path "secret/data/local/services/*" {
  capabilities = ["read", "list"]
}
path "secret/metadata/local/services/*" {
  capabilities = ["read", "list"]
}
# auth/* — grant remains, but the seeded jwt-signing path is orphaned (auth-service retired)
path "secret/data/local/auth/*" {
  capabilities = ["read", "list"]
}
path "secret/metadata/local/auth/*" {
  capabilities = ["read", "list"]
}
# Database engine static roles (ADR-025, ADR-089): one read grant per runtime,
# ten in all (notification, user, shipping, review, product, inventory, cart,
# order, checkout, payment)
path "database/static-creds/notification-runtime" {
  capabilities = ["read"]
}
# ... one block per remaining <svc>-runtime

# dev-team-rw: Developer policy with identity templating
path "secret/data/local/services/{{identity.entity.name}}/*" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
path "database/creds/*-app-rw" {
  capabilities = ["read"]
}
path "database/creds/*-readonly" {
  capabilities = ["read"]
}
```

## KV path prefixes across environments

The platform isolates environments by **KV v2 path prefixes** under one `secret/` mount (`secret/{environment}/…`) plus scoped policies, not by OpenBAO namespaces. Only `secret/local/…` exists today. The design lets several environments share a single instance. A single ESO `ClusterSecretStore` (`openbao`) targets that mount.

```mermaid
flowchart TD
    subgraph instance["Single OpenBAO Instance — secret/ (KV v2 mount)"]
        local_p["secret/local/…\nDev secrets, local values"]
        staging_p["secret/staging/…\nStaging values (future)"]
        prod_p["secret/prod/…\nProduction secrets (future EKS/GKE)"]
    end

    subgraph auth["Auth + Policies"]
        k8s_auth["K8s Auth\n(SA tokens)"]
        policies["Scoped policies\n(per-prefix read paths)"]
    end

    subgraph eso_store["ESO ClusterSecretStore"]
        css["ClusterSecretStore: openbao\n(single store, all prefixes)"]
    end

    k8s_auth --> policies --> instance
    instance --> css
```

## Leases, renewal and revocation

Every dynamic credential in OpenBAO has a **lease**, a time-bounded grant to the secret. No dynamic role is deployed, so this section describes the planned design.

```mermaid
stateDiagram-v2
    [*] --> Issued : bao read database/creds/product-app-rw
    Issued --> Active : App uses credentials
    Active --> Renewed : a client renews the lease (up to max TTL)
    Renewed --> Active : New TTL reset to 1h
    Active --> Expired : TTL elapsed (not renewed)
    Expired --> Revoked : OpenBAO auto-revokes
    Active --> Revoked : bao lease revoke <lease-id>\n(incident response)
    Revoked --> [*] : DROP ROLE in PostgreSQL
    note right of Expired : OpenBAO drops the PG user
    note right of Revoked : Immediate — DB user gone\nwithin seconds
```

### Lease commands

These commands list, inspect, renew or revoke leases of the planned per-request role.

```bash
# List all active leases for a role
bao list sys/leases/lookup/database/creds/product-app-rw/

# Inspect a specific lease
bao lease lookup database/creds/product-app-rw/<lease-id>

# Renew a lease manually (ESO does not renew leases, it requests a new credential)
bao lease renew database/creds/product-app-rw/<lease-id>

# Revoke a single lease (compromised credential)
bao lease revoke database/creds/product-app-rw/<lease-id>

# Revoke ALL leases for a role (incident response — all apps get new creds on next refresh)
bao lease revoke -prefix database/creds/product-app-rw/
```

## Password policies

A custom password policy can enforce strength requirements for dynamically
generated credentials. **Reference, not deployed:** no manifest writes
`db-strong` and no role sets `password_policy`. Today the ten runtime static
roles use OpenBAO's default policy: 20 characters from letters, digits and `-`.

**Note:** A symbol set with `%`, `@`, `#`, `&`, `=`, `+`, `/`, `:` or a space is safe
only when every client escapes the password in its connection string. A raw password in
`postgresql://user:password@…` corrupts the DSN. All ten services build theirs with
`url.UserPassword`, which escapes it. Check any other client of the role before you set
this policy.

```hcl
# Policy: db-strong (reference only; not applied to any role)
length = 32

rule "charset" {
  charset   = "abcdefghijklmnopqrstuvwxyz"
  min-chars = 4
}
rule "charset" {
  charset   = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  min-chars = 4
}
rule "charset" {
  charset   = "0123456789"
  min-chars = 4
}
rule "charset" {
  charset   = "!@#%^&*()-_=+"
  min-chars = 2
}
```

The following example sets the password policy on a planned database role. It is a reference example only.
```bash
bao write database/roles/product-app-rw \
  db_name=product-db \
  password_policy="db-strong" \
  creation_statements="..." \
  default_ttl="1h" \
  max_ttl="24h"
```

## Audit and telemetry

**Audit.** The server config declares one audit device:

```hcl
audit "file" "to-stdout" {
  options { file_path = "stdout" }
}
```

- Every request and every response is one JSON line on stdout. The active node
  creates the device from the stanza. A standby loads it from storage and records
  the requests that it serves itself, so read the logs of all three pods. Secret
  values and tokens are HMAC-ed before writing: a KV read shows
  `password: hmac-sha256:…`, never the value.
- It is declared, not API-created. OpenBAO refuses API-created audit devices by
  default (`unsafe_allow_api_audit_creation = false`), and the root token is
  revoked anyway. The bootstrap Job's old `bao audit enable file` had therefore
  never worked: it failed silently behind an "already enabled" message, and until
  2026-09-29 the server had **no audit device at all**.
- Vector ships the lines with every other pod log to VictoriaLogs and to
  ClickHouse (`otel.otel_logs`, see [`vector.md`](../observability/logging/vector.md)).
  In ClickHouse the main fields are lifted into `LogAttributes`:

  ```sql
  SELECT LogAttributes['event.name']              AS event,
         LogAttributes['openbao.request.path']     AS path,
         LogAttributes['openbao.request.operation'] AS op,
         LogAttributes['openbao.auth.display_name'] AS who,
         count()
  FROM otel.otel_logs
  WHERE ServiceName = 'openbao' AND LogAttributes['event.name'] LIKE 'openbao.audit.%'
  GROUP BY event, path, op, who ORDER BY count() DESC;
  ```

  The full record stays in `Body` (`JSONExtractString(Body, 'request', 'path')`).

**Telemetry.** `telemetry { prometheus_retention_time = "12h" }` plus
`unauthenticated_metrics_access` on the listener expose `vault_*` metrics at
`/v1/sys/metrics?format=prometheus`; the chart's ServiceMonitor (enabled) lets
vmagent scrape them (`vault_core_*`, `vault_audit_*`,
`vault_raft_*`, `vault_token_*`, …). The chart points the ServiceMonitor at the
`openbao-active` Service, so the series describe only the active node, not the
reads that a standby serves.
Retention must outlive `usage_gauge_period` (10m): the usage gauges
(`vault_secret_kv_count`, `vault_token_count`, identity counts) are emitted once
per period, and with a 30s retention they disappeared between scrapes, which left
the dashboard's KV, token and entity panels empty.

**What the dashboard shows empty, and why (checked 2026-09-30).** The board is
the chart's own (`serverTelemetry.grafanaDashboard`, chart 0.30.0), imported
into the `Secrets` folder. The KV (`vault_secret_kv_count`) and token panels
populate. Three things stay blank, none of them a scrape fault:
- **Consul Requests** (`vault_consul_*`): storage here is integrated Raft, so no
  Consul metric exists. The `vault_raft_*` families carry the equivalent signal.
- **Policy Set** (`vault_policy_set_policy_count`) and the **create/delete**
  series in *Path Info* (`vault_route_create_*`, `vault_route_delete_*`):
  OpenBao registers a counter on its first event, and policies are only written
  by the one-shot bootstrap. After a restart these series stay absent until the
  next write.
- *Path Info* itself works. Its `mountpoint` variable strips the trailing `/`
  from `mount_point="secret/"`, so the panels query `vault_route_read_secret__count`.

## Migration plan

### Planned phases

Historical: the chart shows the plan of 2026 for the move from Vault dev mode, with its planned dates. The platform runs OpenBAO, every ExternalSecret reads from it, staff log in with OIDC, and Vault is removed. Of phases 3 and 4, per-request dynamic credentials and the developer and data team workflows are not deployed.

```mermaid
gantt
    title Migration from Vault Dev → OpenBAO Production
    dateFormat  YYYY-MM-DD
    section Phase 0: Prep
    cert-manager ClusterIssuer        :p0a, 2026-04-01, 2d
    Design + review policies          :p0b, 2026-04-01, 3d
    section Phase 1: Deploy OpenBAO HA
    Deploy 3-node Raft cluster        :p1a, after p0b, 2d
    Initialize + unseal               :p1b, after p1a, 1d
    Run bootstrap scripts             :p1c, after p1b, 1d
    section Phase 2: Migrate ESO
    Create ClusterSecretStore openbao :p2a, after p1c, 1d
    Migrate ClusterExternalSecrets    :p2b, after p2a, 1d
    Migrate DB ExternalSecrets        :p2c, after p2b, 2d
    section Phase 3: Dynamic Creds
    Configure DB engine + roles       :p3a, after p2c, 3d
    Fix CNPG postInitSQL passwords    :p3b, after p3a, 2d
    Update ExternalSecrets → dynamic  :p3c, after p3b, 2d
    section Phase 4: Team Access
    OIDC auth + Identity groups       :p4a, after p3c, 2d
    Dev + data team workflows         :p4b, after p4a, 1d
    section Phase 5: Decommission
    Remove vault-dev ClusterSecretStore :p5a, after p4b, 1d
    Delete Vault HelmRelease          :p5b, after p5a, 1d
```

## On this platform

| Object | File |
|---|---|
| OpenBAO HA HelmRelease (3-node Raft, 10Gi PVC per node) | [`kubernetes/infra/controllers/secrets/openbao/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/secrets/openbao/helmrelease.yaml) |
| `floci-kms-init` Job | [`kubernetes/infra/controllers/secrets/floci/floci-kms-init.yaml`](repo:homelab/kubernetes/infra/controllers/secrets/floci/floci-kms-init.yaml) |

The full list of manifests and Helm sources is in the [deployment reference](openbao-deployment.md#where-it-lives).

## Limits

| Item | Limit |
|---|---|
| Local listener | Kind uses plaintext HTTP. Listener TLS is planned in RFC-0020 Slice 1. |
| Audit durability | Audit records go only to stdout. The local deployment has no durable `auditStorage`. |
| Break-glass access | The recovery key cannot unseal OpenBAO, and `generate-root` answers 403 without a token ([Recovery keys at initialization](#recovery-keys-at-initialization)). |
| Dynamic database credentials | The platform rotates ten static runtime roles. Per-request credentials and their leases are planned. |

## Related

### On this site

- [OpenBAO deployment reference](openbao-deployment.md) lists deployed capabilities, static secret paths, manifests and runbooks.
- [RFC-0008, Production secrets hardening](../decisions/rfc/RFC-0008/) (+ [research.md](../decisions/rfc/RFC-0008/research.md): deep dive, auto-unseal PoC, DB redesign)
- [Secrets hub](./secrets.md#secret-organization): ESO patterns, path conventions, secret catalog
- [cert-manager](../networking/cert-manager.md): certificate issuers and `platform-edge-tls` wildcard pipeline
- [Trust Distribution](../networking/cert-manager.md#trust-distribution-with-trust-manager): trust-manager `homelab-ca-bundle` distribution
- [Secrets proposals](../decisions/): ADR-004/005 (audit, HA) + RFC backlog (rotation, PushSecret, hardening)

### External references

- [OpenBAO Documentation](https://openbao.org/docs)
- [OpenBAO Helm Chart](https://openbao.org/docs/platform/k8s/helm)
- [External Secrets Operator](https://external-secrets.io/)
- [CloudNativePG External Secrets Integration](https://cloudnative-pg.io/docs/1.28/cncf-projects/external-secrets)
