---
type: reference
summary: "Look up what each Flux wave of the local cluster applies, what it depends on, and where it sits in the repository."
verified: "2026-12-30 homelab@95b11f43"
---

# Flux waves

This page lists the waves that Flux reconciles on the local Kind cluster, what each one depends on, and the repository layout that they read. It is for anyone who adds a component or debugs a stalled bring-up. The bring-up itself is in [Platform setup](setup.md).

## Conventions

A **wave** is one Flux Kustomization in the dependency chain of a cluster, and `dependsOn` sets the order.

| Column | Meaning |
|---|---|
| Order | The label of the wave in this list. The notes refer to a wave by it. It is not the reconcile order: only **Depends on** sets that. |
| Wave | The name of the Flux Kustomization. |
| Depends on | The `dependsOn` list of the wave. |
| Applies | What the wave delivers. A longer account is under [Wave notes](#wave-notes). |

## Waves

| Order | Wave | Depends on | Applies |
|---|---|---|---|
| 1 | `controllers-local` | None | Namespaces and operators: cert-manager, CNPG, VictoriaMetrics/Grafana/Sloth, OpenBAO + ESO **HelmReleases**, Kyverno, ClickHouse operator. See [note](#controllers-local). |
| 2 | `secrets-local` | `controllers-local`, for the OpenBAO/ESO operators | `./configs/secrets`: the OpenBAO bootstrap Job, the ClusterSecretStore and the ExternalSecrets. |
| 3 | `cert-manager-local` | `controllers-local`, `secrets-local`. It needs the synced `cloudflare-api-token` Secret on prod | The ClusterIssuers (`selfsigned-bootstrap`, `homelab-ca`, `letsencrypt-staging`, `letsencrypt-prod`) and the trust-manager Bundle. |
| 3a | `keycloak-local` | `controllers-local`, `databases-local`, `secrets-local`, `monitoring-local`. The keycloak scrape needs the ServiceMonitor CRD | Keycloak on `platform-db`, with the deterministic import of the `duynhlab` and `duynhlab-staff` realms. |
| 4 | `gateway-api-crds-local` | `controllers-local` | The Gateway API and Envoy Gateway CRDs, as vendored manifests. |
| 5 | `envoy-gateway-local` | `gateway-api-crds-local`, `cert-manager-local` | The Envoy Gateway controller. |
| 5a | `envoy-gateway-config-local` | `envoy-gateway-local`, `cert-manager-local`, `keycloak-local` | GatewayClass + Gateway + HTTPRoutes + SecurityPolicies + BackendTrafficPolicies + the `platform-edge-tls` Certificate. See [note](#envoy-gateway-config-local). |
| 5b | `openbao-oidc-config-local` | `secrets-local`, `envoy-gateway-config-local` | The OpenBAO staff-OIDC configurator Job (ADR-062). See [note](#openbao-oidc-config-local). |
| 5c | `flux-web-local` | `secrets-local` (ESO), `cert-manager-local` (ClusterIssuer) | The Flux web UI SSO objects. See [note](#flux-web-local). |
| 6 | `monitoring-local` | `controllers-local` | Observability **configs**: Grafana dashboards, VMAlert rules, Sloth **PrometheusServiceLevel** CRs. The Sloth **operator** is in `controllers-local`. |
| 6a | `grafana-dashboards-as-code-folders-local` → `grafana-dashboards-as-code-dashboards-local` | Both depend on `monitoring-local`. The dashboards wave also waits on the folders | The Grafana folders, then the dashboards, from the `duynhlab/grafana-dashboards` OCI artifact. |
| 7 | `storage-local` | `controllers-local`, `secrets-local` | RustFS (S3) object storage. |
| 7a | `caching-local` | `controllers-local`, `monitoring-local` | Valkey: the product cache-aside, db 0. The edge does not use it. |
| 8 | `network-policies-local` | `controllers-local` | Per-namespace NetworkPolicies. |
| 8a | `clickhouse-keeper-local` | `controllers-local`, `secrets-local` | The `ClickHouseKeeperInstallation` (3-node quorum), in its own wave ahead of the CHI. See [note](#clickhouse-keeper-local). |
| 8b | `clickhouse-local` | `controllers-local`, `secrets-local`, **`clickhouse-keeper-local`**, `storage-local` | ClickHouse OLAP for OTel logs+traces SQL: the `ClickHouseInstallation` at 1 shard × 3 replicas. See [note](#clickhouse-local). |
| 8c | `clickhouse-schema-local` | `clickhouse-local`, `secrets-local` | The **DDL bootstrap Job** for the `otel` database and its tables (`configs/clickhouse-schema`). See [note](#clickhouse-schema-local). |
| 9 | `tracing-local` | **`clickhouse-schema-local`**, **`secrets-local`** | The OTel Collector config. See [note](#tracing-local). |
| 10 | `profiling-local` | `secrets-local`, `storage-local` | Pyroscope. |
| 11 | `cnpg-barman-plugin-local` | `controllers-local`, `cert-manager-local` | The CNPG Barman Cloud Plugin + the `ObjectStore` CRD. |
| 11a | `pgroles-operator-local` | `controllers-local` | The pgroles operator and its `PostgresPolicy` CRD (ADR-088), ahead of the policies in `databases-local`. |
| 12 | `databases-local` | `secrets-local`, `monitoring-local`, `cnpg-barman-plugin-local`, `pgroles-operator-local`, `storage-local`, `network-policies-local` | The CNPG `platform-db` and `product-db` clusters, with their poolers, backups and `PostgresPolicy` objects. See [note](#databases-local). |
| 13 | `databases-cnpg-dr-local` | `databases-local`, `secrets-local`, `apps-local` | The CNPG DR replica. See [note](#databases-cnpg-dr-local). |
| 13b | `keda-local` | `controllers-local`, `monitoring-local` | KEDA, from the chart 2.21.2. See [note](#keda-local). |
| 14 | `temporal-local` | `controllers-local`, `databases-local`, `monitoring-local`, `keda-local` | The Temporal server and the Temporal Worker Controller. See [note](#temporal-local). |
| 14a | `temporal-config-local` | `temporal-local` | The `temporal-mop` ClusterConnection, the server alerts and the search attributes Job (`./configs/temporal`). See [note](#temporal-config-local). |
| 14b | `cdc-local` | `databases-local`, `temporal-config-local`, `secrets-local`, `storage-local`, `cert-manager-local` | PeerDB, the CDC publications and two Jobs. See [note](#cdc-local). |
| 15 | `kyverno-policies-local` | `controllers-local`, `monitoring-local` | Admission policies. See [Kyverno](../security/kyverno.md). |
| 15a | `mcp-local` | `monitoring-local` | MCP servers. **Not applied**: commented out of `kustomization.yaml` since 2026-08-21. See [MCP servers](../ai/mcp-servers.md). |
| 15b | `policy-reporter-local` | `kyverno-policies-local` | The Policy Reporter UI for Kyverno's PolicyReports. |
| 16 | `apps-local` | `databases-local`, `monitoring-local`, `temporal-config-local`, `keda-local` | Business logic: ResourceSets + workers. See [note](#apps-local). |

## Wave notes

### controllers-local

The Temporal operator was retired (ADR-030). Temporal now ships as a HelmRelease in `temporal-local`. This wave does **not** install the edge, the OTel Collector or Pyroscope. Those are separate Kustomizations, to avoid deadlocks.

### envoy-gateway-config-local

The `platform-edge-tls` Certificate carries the local `homelab-ca` issuer patch. The wave depends on `keycloak-local` because the `remoteJWKS` endpoint of the JWT SecurityPolicy must resolve. It also carries the ADR-062 issuer hairpin: the stable `edge` Service and the CoreDNS rewrite that resolves `id.duynh.me` onto it in-cluster.

### openbao-oidc-config-local

The Job writes `auth/oidc/config` + the team external groups through the `oidc-configurator` k8s-auth role, with no root token. It depends on `secrets-local` for the role and the KV client secret. It depends on `envoy-gateway-config-local` because the discovery fetch hairpins `id.duynh.me` through the edge, with Keycloak behind it.

### flux-web-local

The wave applies `configs/flux-web`: the rendered Web Config Secret, the `flux-web-idp-trust` live-CA trust Certificate and the group→role ClusterRoleBindings. The operator consumes the Secret through `--web-config-secret-name`, wired in `terraform/main.tf`.

### clickhouse-keeper-local

The operator resolves the CHI's `zookeeper.keeper.name` reference **once**, on its first reconcile, and it fails open. If the keeper pods are not up, it renders an empty `<zookeeper></zookeeper>` and reports the reconcile successful, with no `ErrKeeperNotReady` event and no retry. Nothing repairs that afterwards, so every `ENGINE = Replicated` DDL fails with `No hosts passed to ZooKeeper constructor` until a human restarts the operator. This was observed on the 2026-09-01 cold rebuild: `readyTimeout` is 120 s, and the keepers took ~4 min. Gating the CHI behind this wave removes the race instead of betting on that timeout.

The wave follows the same `wait`/`healthChecks` rule as 8b.

### clickhouse-local

This wave deliberately carries **no `wait: true`**. `wait` and `healthChecks` are mutually exclusive in Flux, and `wait` wins. This overlay applies only custom resources, whose status kstatus cannot assess, so `wait` made it report Ready in 371 ms with zero StatefulSets in existence.

Its three explicit health checks are the only thing that can gate the wave. They name the ClickHouse StatefulSets, which the operator creates and which are therefore never in the applied set. The gate matters: releasing `tracing-local` early let the collector run `CREATE ... ON CLUSTER` before every replica had joined the distributed-DDL queue ([RFC-0028](../decisions/rfc/RFC-0028/README.md)).

The wave depends on `storage-local` since the RustFS cold tier, because the startup access check of the S3 disk needs the `clickhouse-otel` bucket before the first replica can start.

### clickhouse-schema-local

The Job is its own wave because it needs `wait: true` to gate anything, while `clickhouse-local` must NOT have it (see 8b). The collector runs `create_schema: false`, so this Job is what makes the schema exist. It also creates the `pg_stat_ch` and `analytics` databases. It creates each database on each replica individually (no `ON CLUSTER`, so the distributed-DDL queue is never involved) and the tables once, inside the `Replicated` database. The decision is [ADR-065](../decisions/adr/ADR-065-clickhouse-replicated-topology/README.md).

### tracing-local

The OTel Collector config is the only workload left after [RFC-0027](../decisions/rfc/RFC-0027/README.md) retired Tempo and Jaeger.

The wave depends on `clickhouse-schema-local` because the collector no longer creates schema. It must not start before the schema exists, and it can no longer self-heal by creating what it is missing. It depends on `secrets-local` because of a non-optional `secretKeyRef` on the ESO-managed `clickhouse-credentials`.

`storage-local` was dropped on 2026-08-24. It dated from Tempo's RustFS buckets, and nothing here reads S3 any more.

### databases-local

The wave must apply nothing that names an app table. It has `wait: true`, and those tables exist only after the migrations of `apps-local`.

### databases-cnpg-dr-local

It is the last wave to run, although its label is 13: it waits for `apps-local`, and nothing depends on it. By the time the apps are up, the first base backup of product-db exists for the replica to restore from.

### keda-local

KEDA provides the `temporal` scaler that sizes the versioned workers from task-queue backlog ([ADR-055](../decisions/adr/ADR-055-keda-worker-autoscaling/README.md)). It is its own wave because the chart ships a ServiceMonitor.

`temporal-local` depends on it so that the controller's `scaledobjects.keda.sh` RBAC names an API group that exists. `apps-local` depends on it so that the `WorkerResourceTemplate`s can render a `ScaledObject`.

### temporal-local

The wave applies the Temporal server through the official `temporalio` HelmRelease (server 1.32.2, ADR-030). The chart's namespace Job creates the `mop` and `peerdb` namespaces, and persistence is on `platform-db-rw.platform:5432`.

The wave **also ships the Temporal Worker Controller**: the CRDs chart first through `dependsOn`, then the manager (ADR-054). That placement is load-bearing. `apps-local` has `dependsOn: temporal-config-local`, which in turn depends on `temporal-local`. That chain is the only thing that orders the CRDs and the manager before any `WorkerDeployment` is applied.

**Note:** The `healthChecks` list names only the Temporal HelmRelease and the frontend Deployment, so `wait: true`, not a health check, is what covers the manager.

### temporal-config-local

The wave applies the `temporal-mop` ClusterConnection that both workers use, the server alerts and the `temporal-search-attributes` Job. The Job registers the custom Search Attributes `OrderId`/`SessionId` on namespace `mop` and `MirrorName` on namespace `peerdb`. The Web UI HTTPRoute lives in `configs/envoy-gateway/routes/temporal.yaml`.

### cdc-local

The wave applies PeerDB (upstream chart), the CDC publications on product-db (`configs/cdc/source/`) and the `peerdb-bootstrap` + `analytics-views` Jobs ([Commerce CDC](../databases/postgresql/cdc/README.md)). It health-checks the `peerdb` HelmRelease and has no `wait`.

It must **not** depend on `apps-local`: the readiness of analytics-service reads the views that this wave creates. The publications converge once the migrations have created the tables, and `peerdb-bootstrap` waits for them.

### apps-local

Workers dial Temporal at startup, and services stamp Search Attributes that must be registered first. The Job of the config half registers them, and the `wait: true` of that wave covers the Job.

## Reconcile the waves

`make flux-sync` reconciles the three OCI sources that `make flux-push` publishes (`flux-system`, `infrastructure-oci`, `apps-oci`) and then every Kustomization that is not suspended. It takes about 80 s on an idle cluster (29 Kustomizations, measured 2026-10-01).

Reconcile one layer alone with `flux reconcile kustomization <name>-local --with-source`.

## Repository layout

```text
homelab/
├── kubernetes/
│   ├── infra/                          # Core infrastructure definitions
│   │   ├── controllers/                # Operators and CRD definitions (Flux wave 1)
│   │   │   ├── namespaces.yaml         # Cluster-wide namespace definitions
│   │   │   ├── metrics/                # VictoriaMetrics + Grafana + Sloth operators
│   │   │   ├── logging/                # Vector DaemonSet HelmRelease (VictoriaLogs comes from the VM operator)
│   │   │   ├── databases/              # CloudNativePG operator (cnpg-barman-plugin/ and pgroles-operator/ are separate Flux Kustomizations)
│   │   │   ├── secrets/                # OpenBAO + External Secrets Operator HelmReleases
│   │   │   ├── cert-manager/
│   │   │   ├── clickhouse-operator/    # Altinity ClickHouse operator (CRDs)
│   │   │   ├── temporal/               # Temporal server + Worker Controller HelmReleases
│   │   │   └── kyverno/
│   │   │   # tracing/, profiling/, caching/, storage/, gateway-api-crds/, envoy-gateway/, keycloak/, keda/, policy-reporter/, mcp/ — separate Flux Kustomizations
│   │   ├── configs/                    # Component instances and configurations
│   │   │   ├── observability/          # Metrics, logging, tracing, Grafana, Sloth SLO CRs
│   │   │   ├── databases/              # PostgreSQL clusters and PgDog poolers
│   │   │   ├── secrets/                # Bootstrap Job, ClusterSecretStore, ExternalSecrets
│   │   │   ├── cert-manager/           # ClusterIssuers
│   │   │   ├── clickhouse-keeper/ clickhouse/ clickhouse-schema/  # Keeper quorum, ClickHouseInstallation, DDL Job
│   │   │   ├── cdc/                    # PeerDB, publications, bootstrap Jobs
│   │   │   ├── databases-cnpg-dr/      # product-db-replica
│   │   │   ├── flux-web/               # Flux web UI SSO objects
│   │   │   ├── kyverno/                # Admission policies and exceptions
│   │   │   ├── network-policies/       # Per-namespace ingress allow rules
│   │   │   ├── temporal/               # ClusterConnection, alerts, search attributes Job
│   │   │   └── envoy-gateway/          # Gateway, HTTPRoutes, policies, platform-edge-tls Certificate
│   │   └── kustomization.yaml
│   ├── apps/                           # Application definitions (Hybrid ResourceSet)
│   │   ├── domains/                    # Domain ResourceSets (template + inputsFrom selector)
│   │   │   ├── identity-rs.yaml        # rs-identity: user
│   │   │   ├── catalog-rs.yaml         # rs-catalog: product, review
│   │   │   ├── checkout-rs.yaml        # rs-checkout: cart, checkout, order, payment
│   │   │   ├── fulfillment-rs.yaml     # rs-fulfillment: inventory
│   │   │   ├── comms-rs.yaml           # rs-comms: notification, shipping
│   │   │   └── analytics-rs.yaml       # rs-analytics: analytics
│   │   ├── services/                   # Per-service InputProviders (Static)
│   │   │   ├── user.yaml               # domain=identity
│   │   │   ├── product.yaml            # domain=catalog
│   │   │   ├── review.yaml             # domain=catalog
│   │   │   ├── cart.yaml               # domain=checkout
│   │   │   ├── checkout.yaml           # domain=checkout
│   │   │   ├── order.yaml              # domain=checkout
│   │   │   ├── payment.yaml            # domain=checkout
│   │   │   ├── inventory.yaml          # domain=fulfillment
│   │   │   ├── notification.yaml       # domain=comms
│   │   │   ├── shipping.yaml           # domain=comms
│   │   │   └── analytics.yaml          # domain=analytics
│   │   ├── mockpay.yaml                # mockpay HelmRelease (payment ns)
│   │   ├── order-worker.yaml          # WorkerDeployment (order ns) — ONE file
│   │   │                                # forever; the controller creates one Deployment
│   │   │                                # per derived build id (ADR-054)
│   │   ├── checkout-worker.yaml        # WorkerDeployment checkout-abandon (checkout ns)
│   │   ├── order-fulfillment-scaler.yaml / checkout-abandon-scaler.yaml  # WorkerResourceTemplates → KEDA ScaledObject per version (ADR-055)
│   │   ├── frontend-rs.yaml            # rs-frontend (standalone, namespace: frontend)
│   │   └── backoffice-rs.yaml          # rs-backoffice (back-office portal, namespace: backoffice)
│   └── clusters/                       # Environment-specific Flux configurations
│       └── local/                      # Kind local environment: one Kustomization CR per file; kustomization.yaml lists those that apply
│           ├── flux-system/            # Bootstrap FluxInstance resource
│           ├── sources/                # OCI and Helm source definitions
│           ├── controllers.yaml        # Operator orchestration
│           ├── secrets.yaml            # Secrets bootstrap configs
│           ├── openbao-oidc-config.yaml # OpenBAO staff OIDC configurator (ADR-062)
│           ├── cert-manager-config.yaml / cnpg-barman-plugin.yaml / pgroles-operator.yaml
│           ├── gateway-api-crds.yaml / envoy-gateway.yaml / envoy-gateway-config.yaml
│           ├── flux-web.yaml / keycloak.yaml
│           ├── caching.yaml / storage.yaml
│           ├── clickhouse-keeper.yaml / clickhouse.yaml / clickhouse-schema.yaml
│           ├── tracing.yaml / profiling.yaml
│           ├── databases.yaml / databases-cnpg-dr.yaml
│           ├── monitoring.yaml / grafana-dashboards-as-code-folders.yaml / grafana-dashboards-as-code-dashboards.yaml
│           ├── kyverno.yaml / policy-reporter.yaml / network-policies.yaml
│           ├── mcp.yaml (commented out) / keda.yaml / temporal.yaml / temporal-config.yaml / cdc.yaml / apps.yaml
│           └── kustomization.yaml
├── Makefile                            # Centralized automation entrypoint
└── scripts/                            # Implementation logic for automation tasks
```

## Where it lives

| Object | File |
|---|---|
| The Flux Kustomization of each wave | [`kubernetes/clusters/local/`](repo:homelab/kubernetes/clusters/local/) |
| The list of waves that apply | [`kubernetes/clusters/local/kustomization.yaml`](repo:homelab/kubernetes/clusters/local/kustomization.yaml) |
| Controllers and configs that the infrastructure waves apply | [`kubernetes/infra/`](repo:homelab/kubernetes/infra/) |
| ResourceSets and workers that `apps-local` applies | [`kubernetes/apps/`](repo:homelab/kubernetes/apps/) |
| Flux Operator bootstrap, with the web config Secret flag | [`terraform/main.tf`](repo:homelab/terraform/main.tf) |
| Temporal Web UI HTTPRoute | [`kubernetes/infra/configs/envoy-gateway/routes/temporal.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/temporal.yaml) |

## Related

- [Platform setup](setup.md): bring the cluster up and watch these waves reconcile.
- [Application delivery](application-delivery.md): what `apps-local` renders.
- [Kyverno](../security/kyverno.md): the policies that `kyverno-policies-local` applies.
- [MCP servers](../ai/mcp-servers.md): the wave that is not applied.
- [Commerce CDC](../databases/postgresql/cdc/README.md): what `cdc-local` delivers.
