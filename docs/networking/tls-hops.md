---
type: reference
summary: "Look up encryption, certificate issuers and verification for individual Kind traffic hops."
verified: "2026-12-29 homelab@3bf76ae5"
---

# TLS hop inventory

This page answers **one** question about the **Kind cluster as deployed**: which hops carry TLS today, who issues their certificates, and whether the client verifies them. The target design, and why it has that shape, belongs to
[RFC-0020](../decisions/rfc/RFC-0020/README.md) (status `provisional`, **no
slice applied**), and this page only links to it. The secrets pipeline
(OpenBao → ESO → Secrets) is a different question, drawn in
[Secrets § Platform pipeline](../security/secrets.md#platform-pipeline).

## TLS topology

| Fact | Value (read from the manifests; the dated measurements are named in their rows) |
|------|------|
| Certificates issued from `homelab-ca` | the edge `platform-edge-tls`; the PostgreSQL server certificates `platform-db-server-tls`, `product-db-server-tls`, `product-db-replica-server-tls`; the pooler certificates `pgdog-product-tls`, `platform-db-pooler-tls` and `product-db-pooler-cdc-tls` (the CDC pooler); and trust anchors whose `ca.crt` only is used: `openbao-idp-trust`, `flux-web-idp-trust`, eleven `*-db-ca-trust` (one per database client namespace) and `peerdb-ca-trust` (PeerDB's catalog and source peers). There is also the root `Certificate homelab-ca` |
| Hops with verified TLS | browser → edge, the two `id.duynh.me` hairpins (OpenBao OIDC config, Flux web UI), and every database hop of the services: runtimes and workers → PgDog / PgBouncer, both poolers → primary, `migrate`, seeds and the authz Jobs → primary (`verify-full` against `homelab-ca`) |
| Hops with TLS but no verification | the OpenBao DB engine → both clusters (`sslmode=require`), pgroles → both clusters (`sslMode: require`, #1306), and Keycloak JDBC → `platform-db` (no `sslmode`, so pgjdbc's `prefer`); Keycloak measured TLS 1.3 on Kind 2026-10-01 via `pg_stat_ssl` |
| Plaintext | every other in-cluster hop: gRPC, Temporal, OpenBao `:8200`, Keycloak `:8080`, Valkey, telemetry, S3 (RustFS). Temporal → `platform-db` is plaintext (`pg_hba` `host`, measured on Kind 2026-10-01 via `pg_stat_ssl`; #1296) |
| Operator-managed TLS (not `homelab-ca`) | CNPG's client CA (`streaming_replica`, the PgBouncer `auth_query` client certificate), the OpenBao Raft cluster port `:8201`, Envoy Gateway xDS (certgen), and chart self-signed webhook Issuers (Temporal Worker Controller, Barman plugin) |
| Trust bundle | `homelab-ca-bundle` reaches `monitoring` only, and nothing mounts it (see [namespace opt-in](cert-manager-setup.md#opting-a-namespace-in)) |
| local-stack | plaintext end to end, by design (an RFC-0020 non-goal). The only TLS there is Envoy Gateway xDS (`certgen --local`) |

The two Draw.io views below split this page's question in two; in both, every edge
names its state: `TLS verified`, `TLS unverified` (encrypted, but the client
does not check who answers), `PLAINTEXT`, or `planned`. No edge is left
`unconfirmed`: every database hop was read from `pg_stat_ssl` on Kind (2026-10-01, re-read 2026-10-19 on `main` 0ffaf2cc: every TCP session on both primaries is TLS 1.3 except `temporal`'s, including `vault_rotator`, `db_authz`, PgBouncer's `auth_query` and streaming replication). Telemetry and datasource hops are collapsed
to one edge per pair of tiers; the [hop inventory](#hop-inventory) lists each hop with its evidence.

**PKI, edge and east-west** answers who issues each certificate and which request,
identity and service-to-service hops are encrypted:

[![TLS of the PKI, the edge and east-west hops on the Kind cluster: homelab-ca signs the ClusterIssuer, which issues the edge certificate and the two OIDC trust anchors; the browser reaches Envoy Gateway over verified TLS and the OpenBao and Flux OIDC hairpins verify against the live CA; every hop behind the edge (Envoy to services, JWKS, OAuth, gRPC, Temporal, OTLP, ESO to OpenBao, the KMS seal, the OCI pull) is plaintext; the remaining RFC-0020 slices are planned](diagrams/tls-pki-edge.svg)](diagrams/tls-pki-edge.svg)
Source: [`security/tls-pki-edge.drawio`](diagrams/tls-pki-edge.drawio) · [PNG](diagrams/img/tls-pki-edge.png)

**Data tier** answers which database, pooler and store hops are encrypted and whether
the client verifies the server:

[![TLS of the data tier on the Kind cluster: homelab-ca issues the pooler leaves and both clusters' server certificates; every service, worker, migration, seed and authz hop and both pooler upstreams are verified TLS; Keycloak, the OpenBao DB engine and pgroles are encrypted but unverified; Temporal SQL, Valkey, telemetry stores and RustFS S3 are plaintext; CNPG's own client CA signs replication and the PgBouncer auth_query certificate](diagrams/tls-data-tier.svg)](diagrams/tls-data-tier.svg)
Source: [`security/tls-data-tier.drawio`](diagrams/tls-data-tier.drawio) · [PNG](diagrams/img/tls-data-tier.png)

## Hop inventory

| Hop | State | Cert issuer | Verified? | Evidence |
|-----|-------|-------------|-----------|----------|
| Browser → Envoy `:443` (`*.duynh.me`) | TLS, `Terminate` | `homelab-ca` on Kind (overlay patch). The base says `letsencrypt-prod`, but no cluster deploys that | by the browser, once `homelab-ca` is trusted (see [verification step 6](cert-manager-setup.md#verify)) | `configs/envoy-gateway/gateway.yaml:31-39`, `certificate.yaml:17-31`, `clusters/local/envoy-gateway-config.yaml:35-42` |
| Browser → Envoy `:80` | 301 → https only | N/A | N/A | `gateway.yaml:24-30,46-60` |
| HSTS | `max-age=31536000; includeSubDomains`, set on every route except `id.duynh.me`, which leaves headers to Keycloak | N/A | N/A | `routes/api.yaml:57-58`, `routes/keycloak.yaml:7-12` |
| Envoy → backends (services, SPA, Keycloak, admin UIs) | plaintext HTTP | N/A | N/A | no `BackendTLSPolicy` exists; `routes/*.yaml` `backendRefs` |
| Envoy → Keycloak JWKS · services → Keycloak JWKS | plaintext HTTP | N/A | N/A | `policies/security-jwt.yaml:17-22,47`; `apps/domains/catalog-rs.yaml:287-288` |
| Grafana → Keycloak token / userinfo | plaintext HTTP | N/A | N/A | `configs/observability/grafana/grafana.yaml:40-41` |
| OpenBao OIDC config → `https://id.duynh.me` (CoreDNS hairpin to the edge) | TLS | `homelab-ca` (live) | yes, `oidc_discovery_ca_pem` built from `openbao-idp-trust` `ca.crt` | `configs/envoy-gateway/coredns.yaml:30-33`; `configs/secrets/openbao-oidc-config/oidc-config.yaml:84,96`; `.../certificate.yaml` |
| flux-operator web UI → `https://id.duynh.me` | TLS | `homelab-ca` (live) | yes, `SSL_CERT_DIR` = `flux-web-idp-trust` | `terraform/main.tf:42-53`; `configs/flux-web/certificate.yaml` |
| Service ↔ service gRPC `:9090` (incl. workers → payment) | plaintext | N/A | N/A | `pkg/grpcx/client.go:71` (`insecure.NewCredentials()`); `grpcx/server.go:119` (no `grpc.Creds`) |
| Services / workers → Temporal frontend `:7233` | plaintext | N/A | N/A | `pkg/temporalx/temporalx.go:58`; `apps/order-worker.yaml:169-170` |
| 10 database-backed services + 2 workers → PgDog `:6432` / PgBouncer `:5432` | TLS; both poolers refuse plaintext | `homelab-ca` (`pgdog-product-tls`, `platform-db-pooler-tls`) | yes, `sslmode=verify-full`, CA from `<cluster>-db-ca-trust` | `apps/services/*.yaml` (`db_sslmode: "verify-full"`); `apps/{order,checkout}-worker.yaml`; `product-db/poolers/helmrelease.yaml` (`tlsClientRequired`); `platform-db/poolers/pooler.yaml` (`client_tls_sslmode: require`) |
| `migrate` init containers, seeds, authz Jobs → `<cluster>-rw:5432` | TLS (`hostssl`) | `homelab-ca` (`<cluster>-server-tls`) | yes, `sslmode=verify-full` | `apps/domains/*-rs.yaml` (migrate `DB_SSLMODE`); `*/instance.yaml` (`serverTLSSecret`, `hostssl`) |
| PgDog → CNPG `product-db` | TLS | `homelab-ca` (`product-db-server-tls`) | yes, `tls_verify = verify_full` against `product-db-ca-trust` | `product-db/poolers/helmrelease.yaml` (`tlsVerify`) |
| CNPG PgBouncer → `platform-db` | TLS + client cert (`auth_query`) | `homelab-ca` (`platform-db-server-tls`) | yes, `server_tls_sslmode: verify-full` | `platform-db/poolers/pooler.yaml` |
| PeerDB → `product-db-pooler-cdc:5432` (CDC source, RFC-0030) | TLS; the pooler refuses plaintext (`client_tls_sslmode: require`) | `homelab-ca` (`product-db-pooler-cdc-tls`) | yes, peer `requireTls` + `rootCa` (`peerdb-ca-trust`) + `tlsHost` | `configs/cdc/bootstrap/bootstrap.py:133`; `product-db/cdc/pooler.yaml:26-27` |
| CDC PgBouncer → CNPG `product-db` | TLS | `homelab-ca` (`product-db-server-tls`) | yes, `server_tls_sslmode: verify-full` | `product-db/cdc/pooler.yaml:27` |
| PeerDB → `platform-db-rw` (`peerdb_catalog`) | TLS | `homelab-ca` (`platform-db-server-tls`) | yes, `PEERDB_CATALOG_SSL_MODE=verify-full`, CA from `peerdb-ca-trust` | `configs/cdc/helmrelease.yaml:70-74`; `configs/cdc/catalog.yaml:31` |
| PeerDB → ClickHouse `:9000` · analytics-service → ClickHouse `:9000` | plaintext (native protocol) | N/A | N/A (ADR-069 obligation T1) | `configs/cdc/bootstrap/bootstrap.py:120` (`disableTls`); `apps/domains/analytics-rs.yaml:115-116` (`CLICKHOUSE_TLS=false`) |
| PeerDB → RustFS (Avro staging) · ClickHouse `s3()` → RustFS | plaintext HTTP S3 | N/A | N/A | `configs/cdc/helmrelease.yaml:96-97` |
| PeerDB → Temporal frontend `:7233` | plaintext | N/A | N/A | `configs/cdc/helmrelease.yaml:54` (empty `clientCert`) |
| Keycloak → `platform-db-rw` (JDBC) | TLS, **not verified**. Encrypted (TLS 1.3); there is no `sslmode` in the URL, so pgjdbc's default `prefer` applies and the CA is not checked | `homelab-ca` (`platform-db-server-tls`) | no (#1296) | `controllers/keycloak/deployment.yaml`; measured on Kind 2026-10-01 via `pg_stat_ssl` |
| Temporal → `platform-db-rw` | plaintext (no `tls:` in either datastore; `pg_hba` `host`); 14 connections with `ssl=f` (16 on 2026-10-19) | N/A | N/A (#1296) | `controllers/temporal/helmrelease.yaml`; measured on Kind 2026-10-01 and 2026-10-19 via `pg_stat_ssl` |
| OpenBao DB secrets engine → `platform-db-rw` / `product-db-rw` | TLS, **not verified** | `homelab-ca` (`<cluster>-server-tls`) | no (`sslmode=require`; #1296) | `*/openbao-db-config.yaml` (`connection_url`) |
| pgroles → both clusters | TLS, **not verified** | `homelab-ca` (`<cluster>-server-tls`) | no (`sslMode: require`; the policy has no root-certificate field, #1306) | `*/authz/policies/*.yaml` |
| CNPG replication (`streaming_replica`) | TLS + cert auth (TLS 1.3) | server: `homelab-ca`; client: CNPG's client CA | the instances check the CA only (operator-managed) | `*/instance.yaml` (`serverCASecret`); measured on Kind 2026-10-01 via `pg_stat_ssl` |
| CNPG Barman → RustFS · DR replica restore · ClickHouse cold tier · Pyroscope | plaintext HTTP S3 | N/A | N/A | `*/objectstore.yaml:11`; `product-db-replica/instance.yaml:118-125`; `configs/clickhouse/clickhouseinstallation.yaml:449`; `controllers/profiling/pyroscope/helmrelease.yaml:97` |
| Services → Valkey `:6379` | plaintext, no auth | N/A | N/A | `controllers/caching/valkey/helmrelease.yaml:46-47`; `catalog-rs.yaml:250-251` |
| ESO / bootstrap / OIDC / DB-config Jobs → OpenBao `:8200` | plaintext HTTP | N/A | N/A | `controllers/secrets/openbao/helmrelease.yaml:56,94`; `configs/secrets/cluster-secret-store.yaml:24`, `cluster-secret-store-db.yaml:18`; `openbao-bootstrap/configmap.yaml:33` |
| OpenBao Raft (`retry_join` API · cluster port `:8201`) | join over HTTP; the cluster port uses OpenBao's own TLS | OpenBao internal | operator-managed | `openbao/helmrelease.yaml:96,131-138` |
| OpenBao → floci KMS `:4566` (awskms seal) | plaintext HTTP | N/A | N/A | `openbao/helmrelease.yaml:152-158` |
| Services / Envoy → OTel Collector · Collector → VictoriaMetrics/Logs/Traces · Collector → ClickHouse `:9000` · Vector · Grafana datasources | plaintext | N/A | N/A | `pkg/obsx/setup.go:335,373,400` (`WithInsecure`); `controllers/tracing/otel-collector/otel-collector.yaml:77-111,152`; `controllers/logging/vector/vector.yaml:412,443`; `configs/observability/grafana/datasource-*.yaml` |
| ClickHouse ↔ Keeper `:2181` | plaintext | N/A | N/A | `configs/clickhouse-keeper/clickhousekeeperinstallation.yaml:65` |
| vmagent → kubelet / kube-apiserver · metrics-server → kubelet | TLS, **not verified** | kubeadm CA | no (`insecureSkipVerify`, `--kubelet-insecure-tls`) | `victoriametrics/vmnodescrape-kubelet.yaml:23-24,49-50`; `servicemonitors/kube-apiserver.yaml:16-17`; `controllers/metrics/metrics-server.yaml:27` |
| Flux source-controller → `homelab-registry:5000` | plaintext HTTP, `insecure: true`, no cosign `verify` | N/A | N/A | `clusters/local/flux-system/instance.yaml:45-58`; `sources/oci/apps-oci.yaml:12-19` |
| Webhooks (cert-manager, Kyverno, Temporal Worker Controller, Barman plugin), EG xDS | TLS | each chart's own self-signed CA or certgen | yes (via the caBundle) | `controllers/temporal/worker-controller-helmrelease.yaml:24-28`; `controllers/databases/cnpg-barman-plugin/helmrelease.yaml:1-10` |

## What to check on a live cluster

These commands show the same facts on a running Kind cluster:

```bash
# Which Postgres sessions really use TLS (re-check the rows measured 2026-10-01)
kubectl -n product exec product-db-1 -c postgres -- psql -U postgres -c \
  "select a.usename, a.client_addr, s.ssl, s.version from pg_stat_ssl s join pg_stat_activity a using (pid) where a.backend_type='client backend';"
kubectl -n platform exec platform-db-1 -c postgres -- psql -U postgres -c \
  "select a.usename, s.ssl from pg_stat_ssl s join pg_stat_activity a using (pid) where a.backend_type='client backend';"
# Every Certificate and its expiry
kubectl get certificate -A
# Edge chain as a client sees it
openssl s_client -connect gateway.duynh.me:443 -servername gateway.duynh.me </dev/null | openssl x509 -noout -issuer -dates
```

## Related

- [cert-manager with Let's Encrypt and Flux](cert-manager.md): which issuer signs each certificate and who trusts it.
- [Configure platform certificates](cert-manager-setup.md): the manifests, the deployment steps and the trust bundle tasks.
- [RFC-0020](../decisions/rfc/RFC-0020/README.md): the target design, and why it has that shape.
- [Networking diagrams](diagrams/README.md): the sources of the two TLS views.
