---
type: reference
summary: "Compare local Kind settings with production targets and look up secret paths, runbooks and manifests."
verified: ""
---

# OpenBAO deployment reference

This page is the lookup for operators of OpenBAO on the platform: what the local Kind cluster runs today against the production target, the KV v2 paths, the runbooks and the manifests. How OpenBAO works is in [OpenBAO architecture](openbao.md).

## Local deployment and production target

| Capability | Deployed now (local Kind) | Planned for prod |
|---|---|---|
| Storage / HA | ✅ OpenBAO HA, 3-node Raft, PVC | same |
| App secret delivery | ✅ ESO + **KV v2 static** secrets (`refreshInterval: 1h`); **all ten service runtime DB passwords are DB-engine static roles** read via the `openbao-db` store (`refreshInterval: 15s`) | per-request dynamic DB creds |
| Auth (ESO) | ✅ Kubernetes auth, least-privilege `eso-read` policy | same |
| Auth (humans) | ✅ **OIDC via the `duynhlab-staff` realm** ([ADR-062](../decisions/adr/ADR-062-staff-groups-sso/)): UI button + `bao login -method=oidc`; groups → external groups → team policies (`infra-team`, `sre-team`) | same, real IdP hostname |
| Audit | ✅ declarative `audit "file" "to-stdout"` (active node only) → Vector → VictoriaLogs **and** ClickHouse `otel_logs`; still stdout-only, no durable `auditStorage` | durable, fail-closed |
| **Database secrets engine** | ✅ **enabled: pattern A** ([ADR-025](../decisions/adr/ADR-025-pgdog-passthrough-dynamic-db-creds/), [ADR-089](../decisions/adr/ADR-089-postgresql-access-contract/)): one static role per runtime login, four on `platform-db` and six on `product-db` (`rotation_period` 720h), each cluster with its own `vault_rotator` and configurator Job, read through the dedicated `openbao-db` ClusterSecretStore. Per-request dynamic roles: [Static roles and planned dynamic credentials](openbao.md#static-roles-and-planned-dynamic-credentials), [Database credential workflows](openbao.md#database-credential-workflows), [Leases, renewal and revocation](openbao.md#leases-renewal-and-revocation); still *planned* | per-request dynamic roles; migrators, `db_authz`, Temporal, Keycloak |
| Unseal | ⚠️ **awskms auto-unseal via the floci KMS emulator** (RFC-0008 / ADR-024): pods self-unseal at boot; `openbao-init-keys` holds only a break-glass recovery key; **root token revoked**. floci is a zero-auth emulator: since floci 2.1 the wrapped key is real AES-GCM under a backing key that floci stores in plaintext on its own PVC, so losing `floci-data` (or re-creating the key) makes the cluster unrecoverable without the recovery key ([ADR-024 amendment 2026-10-29](../decisions/adr/ADR-024-floci-kms-emulator-auto-unseal/README.md#amendment-2026-10-29--floci-2x-encrypts-for-real)) | Real cloud KMS (`awskms`/`gcpckms`, IRSA/Workload Identity) |
| TLS | ❌ disabled (`tlsDisable: true`; plaintext HTTP in-cluster) | TLS via cert-manager: planned, [RFC-0020](../decisions/rfc/RFC-0020/) Slice 1 |
| Credentials | ⚠️ database passwords are random per cluster (none in Git); infra dev passwords (RustFS, ClickHouse, Keycloak admin, `pg_stat_ch`) are still **seeded from Git** (e.g. `*-K1nd-2026!`) | generated / dynamic, none in Git |
| Root token | ✅ **revoked** after bootstrap (verified by exit code, node-pinned); inert copy left in `openbao-init-keys` (BusyBox `wget` can't PATCH it out). Break-glass **recovery key** remains = full admin via `generate-root`, so a Secret read is still high-value. **Human access no longer depends on it**: OIDC login is live (ADR-062) | revoked; OIDC / AppRole; recovery key sharded offline |

**These local-only choices are unsafe for production.** The hardening path and a
local-vs-prod parity/testing matrix live in [RFC-0008](../decisions/rfc/RFC-0008/).
The database engine's **static roles are deployed** for every runtime login ([Static roles and planned dynamic credentials](openbao.md#static-roles-and-planned-dynamic-credentials)); any section of the [architecture page](openbao.md) describing
*per-request dynamic* credentials or leases is **planned**, not deployed;
**OIDC is deployed** for staff since [ADR-062](../decisions/adr/ADR-062-staff-groups-sso/).

## Static secrets in KV v2

KV v2 stores credentials the database engine does not rotate: S3 backup keys,
infra admin logins, and the database migrator, `db_authz`, `vault_rotator`,
Temporal and Keycloak passwords.

**Path structure** (unchanged from current Vault convention):

```text
secret/{environment}/{category}/{service}/{resource}
```

| Environment | KV path prefix | Use |
|-------------|----------------|-----|
| `local` | `secret/local/` | Kind cluster |
| `staging` | `secret/staging/` | Staging environment |
| `prod` | `secret/prod/` | EKS / GKE production |

**Current KV paths** (seeded at bootstrap). Each service has one
`secret/local/databases/<cluster>/<svc>-migrator` entry, random per cluster
([Database authorization](../databases/postgresql/authorization.md#naming)); its runtime
password is not in KV but in the static role `database/static-creds/<svc>-runtime`
([Static roles and planned dynamic credentials](openbao.md#static-roles-and-planned-dynamic-credentials)). `product-db/product` remains only for the NOLOGIN bootstrap role
`product`.

| Path | Keys | Consumer |
|------|------|---------|
| `secret/local/databases/platform-db/user-migrator` | `username`, `password` | `user_migrator` login (migrate init container), random per cluster |
| `secret/local/databases/platform-db/shipping-migrator` | `username`, `password` | `shipping_migrator` login, random per cluster |
| `secret/local/databases/platform-db/notification-migrator` | `username`, `password` | `notification_migrator` login, random per cluster. The runtime's password is the static role `database/static-creds/notification-runtime` |
| `secret/local/databases/platform-db/review-migrator` | `username`, `password` | `review_migrator` login (migrate init container), random per cluster |
| `secret/local/databases/platform-db/temporal` | `username`, `password` | platform-db temporal owner (Temporal server) |
| `secret/local/databases/platform-db/keycloak` | `username`, `password` | Keycloak persistence role, RFC-0012 triplet in ns `platform` (`platform-db/services/keycloak.yaml`) + copy in ns `identity` (`platform-db-keycloak-secret-identity-ns.yaml`) |
| `secret/local/databases/platform-db/vault-rotator` | `username`, `password` | OpenBAO database-engine administrator, random per cluster; projected to `platform-db-vault-rotator-secret` for CNPG and the configurator Job |
| `secret/local/databases/platform-db/db-authz` | `username`, `password` | `db_authz` login (role catalog Job, pgroles), random per cluster |
| `secret/local/databases/product-db/db-authz` | `username`, `password` | `db_authz` login (role catalog Job, pgroles), random per cluster |
| `secret/local/databases/product-db/product` | `username`, `password` | bootstrap role `product` (NOLOGIN, no `pg_hba` line): `product-db-secret`, CNPG `passwordSecret` only |
| `secret/local/databases/product-db/vault-rotator` | `username`, `password` | OpenBAO database-engine administrator for product-db, random per cluster; projected to `product-db-vault-rotator-secret` for CNPG and the configurator Job |
| `secret/local/databases/product-db/product-migrator` | `username`, `password` | `product_migrator` login (migrate init container, role catalog Job), random per cluster |
| `secret/local/databases/product-db/cart-migrator` | `username`, `password` | `cart_migrator` login (migrate init container, role catalog Job), random per cluster + copy in ns `cart` |
| `secret/local/databases/product-db/order-migrator` | `username`, `password` | `order_migrator` login (migrate init container, role catalog Job), random per cluster + copy in ns `order` |
| `secret/local/databases/product-db/checkout-migrator` | `username`, `password` | `checkout_migrator` login (migrate init container, role catalog Job), random per cluster + copy in ns `checkout` |
| `secret/local/databases/product-db/payment-migrator` | `username`, `password` | `payment_migrator` login (migrate init container, role catalog Job), random per cluster + copy in ns `payment` |
| `secret/local/databases/product-db/inventory-migrator` | `username`, `password` | `inventory_migrator` login (migrate init container, role catalog Job), random per cluster + copy in ns `inventory` |
| `secret/local/services/payment/webhook-hmac` | `secret` | payment ↔ mockpay webhook HMAC (shared signing key), `payment-webhook-hmac` ExternalSecret, ns `payment` only (both workloads run there) |
| `secret/local/auth/jwt-signing` | `private_key`, `public_key` | **orphaned**: zero consumers since auth-service retired (see note below); recorded cleanup candidate |
| `secret/local/infra/rustfs/root` | `access_key`, `secret_key` | RustFS root creds, `rustfs-credentials` Secret in ns `rustfs` (`controllers/storage/rustfs/external-secret.yaml`); client use is limited to the bucket/identity setup Job and CronJob, plus ClickHouse's cold tier until its freeze lifts (`cluster-external-secrets/clickhouse-rustfs.yaml`) |
| `secret/local/infra/rustfs/cnpg` | `access_key_id`, `secret_access_key` | IAM user `cnpgbackup`, bucket `pg-backups-cnpg`, Barman S3 for all CloudNativePG clusters (`cluster-external-secrets/pg-backup-rustfs-cnpg.yaml`) |
| `secret/local/infra/rustfs/pyroscope` | `access_key_id`, `secret_access_key` | IAM user `pyroscope`, bucket `pyroscope-profiles` (`cluster-external-secrets/pyroscope-rustfs.yaml`) |
| `secret/local/infra/rustfs/clickhouse` | `access_key_id`, `secret_access_key` | IAM user `clickhouse`, bucket `clickhouse-otel`, provisioned by the setup Job; not yet consumed (ClickHouse stays on root until its freeze lifts) |
| `secret/local/infra/rustfs/peerdb` | `access_key_id`, `secret_access_key` | IAM user `peerdb`, bucket `analytics-service-cdc`, PeerDB staging (`cluster-external-secrets/peerdb-rustfs.yaml`). All four consumer paths are also copied into `rustfs-consumer-credentials` (ns `rustfs`) for the setup scripts |
| `secret/local/infra/clickhouse/admin` | `username`, `password` | ClickHouse `default` user + Collector exporter + Grafana datasource (`cluster-external-secrets/clickhouse.yaml`) |
| `secret/local/infra/keycloak/admin` | `username`, `password` | Keycloak bootstrap admin, `keycloak-bootstrap-admin` ExternalSecret, ns `identity` (`controllers/keycloak/external-secret.yaml`) |
| `secret/local/infra/cloudflare/api-token` ⚠️ | `api_token` | cert-manager `letsencrypt-{staging,prod}` ClusterIssuers (DNS-01 solver): **prod only**; on local Kind `platform-edge-tls` is `homelab-ca`-issued |

**Note:** `secret/local/services/payment/webhook-hmac` follows the standard 4-level `secret/{env}/{category}/{service}/{resource}` structure and is covered by the existing `eso-read` `local/services/*` grant. (It was briefly seeded at the 3-level `secret/local/payment/webhook-hmac`, which sat outside every `eso-read` prefix; renaming it into `local/services/*` fixed both the convention and the RBAC scope.)

**Note:** ⚠️ **Local vs prod**: on **local Kind** `openbao-bootstrap` **now seeds a dev placeholder** (`dev-cloudflare-placeholder`) so the `cloudflare-api-token` ExternalSecret syncs and doesn't block `secrets-local` (DNS-01 fails locally, which is fine: `platform-edge-tls` is `homelab-ca`-issued, planned). On **prod** the real token is **operator-supplied** and **not** in Git: re-seed after every fresh cluster; see [OpenBAO initial setup](../runbooks/secrets/openbao-initial-setup.md#step-6-seed-bootstrap-only-cloudflare-token-operator).

**Note:** The bootstrap still seeds the RS256 keypair at `secret/local/auth/jwt-signing`, but auth-service is retired and its `auth-jwt-signing` ExternalSecret was
deleted (PR #760): the path has **zero consumers** today. Edge JWT verification is
Keycloak `remoteJWKS` (no provisioned key material). Removing the seed is a recorded
cleanup candidate.

## Operational runbooks

Choose the runbook for the task.

| Task | Runbook |
|---|---|
| Bootstrap a fresh local OpenBAO deployment | [Initial setup](../runbooks/secrets/openbao-initial-setup.md) |
| Recover sealed OpenBAO pods or a stuck `secrets-local` reconciliation | [Unseal and stuck reconciliation](../runbooks/secrets/openbao-unseal.md) |
| Diagnose ESO sync failures | [ESO sync failure](../runbooks/secrets/eso-sync-failure.md) |
| Recover the 1-hour Kubernetes reviewer JWT failure | [Reviewer JWT auth failure](../runbooks/secrets/reviewer-jwt-auth-failure.md) |
| Save or restore a Raft snapshot | [Raft snapshot and restore](../runbooks/secrets/raft-snapshot-restore.md) |
| Rotate static KV v2 secrets | [Rotate static secret](../runbooks/secrets/rotate-static-secret.md) |
| Add/write a KV secret on a LIVE cluster (root is revoked) | [Add secret: break-glass](../runbooks/secrets/add-secret-live-cluster.md) |
| Revoke credentials after compromise | [Revoke compromised credential](../runbooks/secrets/revoke-compromised-credential.md) |

## Where it lives

### Infrastructure files

| Object | File |
|------|---------|
| OpenBAO HA Helm chart (awskms seal via floci) | [`kubernetes/infra/controllers/secrets/openbao/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/secrets/openbao/helmrelease.yaml) |
| floci KMS emulator: Deployment, `floci-kms-init` Job, NetworkPolicy | [`kubernetes/infra/controllers/secrets/floci/`](repo:homelab/kubernetes/infra/controllers/secrets/floci/) |
| ESO HelmRelease | [`kubernetes/infra/controllers/secrets/external-secrets/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/secrets/external-secrets/helmrelease.yaml) |
| Init scripts (phased) | [`kubernetes/infra/configs/secrets/openbao-bootstrap/`](repo:homelab/kubernetes/infra/configs/secrets/openbao-bootstrap/) |
| ClusterSecretStore (openbao: KV v2 mount) | [`kubernetes/infra/configs/secrets/cluster-secret-store.yaml`](repo:homelab/kubernetes/infra/configs/secrets/cluster-secret-store.yaml) |
| ClusterSecretStore (openbao-db: raw `database/` engine paths, v1 semantics) | [`kubernetes/infra/configs/secrets/cluster-secret-store-db.yaml`](repo:homelab/kubernetes/infra/configs/secrets/cluster-secret-store-db.yaml) |
| `payment-webhook-hmac` ExternalSecret (ns payment) | [`kubernetes/infra/configs/secrets/payment-webhook-external-secrets.yaml`](repo:homelab/kubernetes/infra/configs/secrets/payment-webhook-external-secrets.yaml) |
| `openbao-db-config` Job + ServiceAccount per cluster: enables the DB engine, writes `database/config/<cluster>` and the cluster's runtime static roles (ADR-025, ADR-089) | [`kubernetes/infra/configs/databases/clusters/platform-db/openbao-db-config.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/openbao-db-config.yaml), [`kubernetes/infra/configs/databases/clusters/product-db/openbao-db-config.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/openbao-db-config.yaml) |
| ESO credential projection + CNPG `DatabaseRole` for each cluster's database-engine administrator | [`kubernetes/infra/configs/databases/clusters/platform-db/vault-rotator.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/vault-rotator.yaml), [`kubernetes/infra/configs/databases/clusters/product-db/vault-rotator.yaml`](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/vault-rotator.yaml) |
| ClusterExternalSecret definitions | [`kubernetes/infra/configs/secrets/cluster-external-secrets/`](repo:homelab/kubernetes/infra/configs/secrets/cluster-external-secrets/) |
| `ExternalSecret` (per-namespace) for cert-manager DNS-01: the file lives in CES dir but is `kind: ExternalSecret` since cert-manager only needs the Secret in one namespace | [`kubernetes/infra/configs/secrets/cluster-external-secrets/cloudflare.yaml`](repo:homelab/kubernetes/infra/configs/secrets/cluster-external-secrets/cloudflare.yaml) |
| Per-cluster ExternalSecret definitions | [`kubernetes/infra/configs/databases/clusters/platform-db/secrets/`](repo:homelab/kubernetes/infra/configs/databases/clusters/platform-db/secrets/), [`kubernetes/infra/configs/databases/clusters/product-db/secrets/`](repo:homelab/kubernetes/infra/configs/databases/clusters/product-db/secrets/) |

### Helm sources

| Object | File |
|------|---------|
| OpenBAO Helm repository | [`kubernetes/clusters/local/sources/helm/openbao.yaml`](repo:homelab/kubernetes/clusters/local/sources/helm/openbao.yaml) |
| ESO Helm repository | [`kubernetes/clusters/local/sources/helm/external-secrets.yaml`](repo:homelab/kubernetes/clusters/local/sources/helm/external-secrets.yaml) |

## Related

- [OpenBAO architecture](openbao.md) explains Raft, authentication, secret engines and credential rotation.
