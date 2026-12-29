---
type: explanation
summary: "How domain ResourceSets and per-service InputProviders deliver the services, and the template rules that keep a render from failing."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Application delivery

Services reach the cluster through the **Hybrid ResourceSet** architecture: domain-scoped ResourceSets for blast radius isolation, combined with per-service ResourceSetInputProviders for team autonomy. This page is for anyone who changes a service's delivery or debugs a failed render. The tasks are on their own pages: [Add a service](add-a-service.md) and [Roll out a service image](roll-out-a-service-image.md).

## Why it exists

Compared with a traditional GitOps approach (Kustomize + Helm), Flux Operator ResourceSets bring these improvements:

- **No repetition.** One `resourcesTemplate` for each domain replaces a HelmRelease file for each service. A standard update (OTel endpoint, common labels) is one edit for each domain.
- **Decoupled inputs.** Each service defines its own `ResourceSetInputProvider` (Static), so teams manage config independently without merge conflicts.
- **Template logic.** Go templating gives `if/else` and `range` logic directly in manifests for complex requirements, for example caching for specific services only.
- **Domain isolation.** Domain-scoped ResourceSets limit the blast radius of one failure to one domain, at most 4 of the 11 backend services (see [Scaling](#scaling)).
- **Self-service onboarding.** A new microservice needs one small InputProvider file with the correct domain label, next to its namespace, database and network rules.

## How it works

Each service has one `ResourceSetInputProvider` that carries a domain label. Each domain has one `ResourceSet` that selects the InputProviders of its domain by that label and renders a HelmRelease for each, plus a second one for its request SLO unless the service sets `slo_disabled`. The frontend and the back-office portal each have a standalone ResourceSet with inline inputs.

```mermaid
flowchart TD
    subgraph services [Per-Service InputProviders]
        userIP["rsip-user<br/>domain: identity"]
        productIP["rsip-product<br/>domain: catalog"]
        reviewIP["rsip-review<br/>domain: catalog"]
        checkoutIP["rsip-checkout<br/>domain: checkout"]
        cartIP["rsip-cart<br/>domain: checkout"]
        orderIP["rsip-order<br/>domain: checkout"]
        paymentIP["rsip-payment<br/>domain: checkout"]
        inventoryIP["rsip-inventory<br/>domain: fulfillment"]
        notifIP["rsip-notification<br/>domain: comms"]
        shipIP["rsip-shipping<br/>domain: comms"]
        analyticsIP["rsip-analytics<br/>domain: analytics"]
    end

    subgraph domains [Domain ResourceSets]
        rsIdentity["rs-identity"]
        rsCatalog["rs-catalog"]
        rsCheckout["rs-checkout"]
        rsFulfillment["rs-fulfillment"]
        rsComms["rs-comms"]
        rsAnalytics["rs-analytics"]
    end

    subgraph standalone [Standalone ResourceSets - inline inputs]
        rsFrontend["rs-frontend"]
        rsBackoffice["rs-backoffice"]
    end

    subgraph output [Generated Resources]
        hrIdentity["HR: user"]
        hrCatalog["HR: product, review"]
        hrCheckout["HR: cart, checkout, order, payment"]
        hrFulfillment["HR: inventory"]
        hrComms["HR: notification, shipping"]
        hrAnalytics["HR: analytics"]
        hrFrontend["HR: frontend"]
        hrBackoffice["HR: admin-service"]
    end

    userIP -->|"label selector"| rsIdentity
    productIP -->|"label selector"| rsCatalog
    reviewIP -->|"label selector"| rsCatalog
    cartIP -->|"label selector"| rsCheckout
    checkoutIP -->|"label selector"| rsCheckout
    orderIP -->|"label selector"| rsCheckout
    paymentIP -->|"label selector"| rsCheckout
    inventoryIP -->|"label selector"| rsFulfillment
    notifIP -->|"label selector"| rsComms
    shipIP -->|"label selector"| rsComms
    analyticsIP -->|"label selector"| rsAnalytics

    rsIdentity --> hrIdentity
    rsCatalog --> hrCatalog
    rsCheckout --> hrCheckout
    rsFulfillment --> hrFulfillment
    rsComms --> hrComms
    rsAnalytics --> hrAnalytics
    rsFrontend --> hrFrontend
    rsBackoffice --> hrBackoffice
```

### Components

| Object | Kind | Purpose |
|-----------|------|---------|
| Domain ResourceSet | ResourceSet | A domain-scoped template that renders a HelmRelease per service, into a namespace that the namespace list of the controllers wave owns. The template renders no Namespace. |
| Service InputProvider | ResourceSetInputProvider (Static) | Per-service configuration, discovered through a label selector. |
| `rs-frontend` | ResourceSet | The frontend HelmRelease (standalone, different chart values, no DB). |
| `rs-backoffice` | ResourceSet | The backoffice portal HelmRelease (standalone, no DB; RFC-0023). |

### Domains

A **service domain** is the label `platform.duynhlab.dev/domain` on a service. It decides which ResourceSet renders the service.

| Domain | ResourceSet | Services | Rationale |
|--------|------------|----------|-----------|
| identity | `rs-identity` | user | platform-db (CNPG), identity boundary |
| catalog | `rs-catalog` | product, review | product-db (product) + platform-db (review) on CNPG, shared read patterns |
| checkout | `rs-checkout` | cart, checkout, order, payment | product-db (CNPG), purchase flow |
| fulfillment | `rs-fulfillment` | inventory | product-db (CNPG) via PgDog, stock/availability boundary |
| comms | `rs-comms` | notification, shipping | platform-db (CNPG), auxiliary services |
| analytics | `rs-analytics` | analytics | Read model: ClickHouse serving views, no PostgreSQL, no gRPC (RFC-0030) |
| frontend | `rs-frontend` | frontend | Standalone (React SPA, no DB) |
| backoffice | `rs-backoffice` | admin-service | Standalone operator portal (React SPA, no DB); staff realm, own host |

### Labels

Each InputProvider uses two labels for selector matching:

```yaml
metadata:
  labels:
    app.kubernetes.io/part-of: backend-services
    platform.duynhlab.dev/domain: identity  # identity | catalog | checkout | fulfillment | comms | analytics
```

Each domain ResourceSet selects by domain:

```yaml
spec:
  inputsFrom:
    - kind: ResourceSetInputProvider
      selector:
        matchLabels:
          platform.duynhlab.dev/domain: identity
```

### Names

| Resource type | Pattern | Example |
|---------------|---------|---------|
| ResourceSet | `rs-<domain>` | `rs-identity`, `rs-fulfillment` |
| ResourceSetInputProvider | `rsip-<service>` | `rsip-user`, `rsip-product` |
| Domain RS file | `<domain>-rs.yaml` | `identity-rs.yaml` |
| Service input file | `<service>.yaml` | `user.yaml` |

### How inputs reach the template

`inputsFrom` with label selectors **discovers** all matching `ResourceSetInputProvider` objects in the same namespace. The `defaultValues` of each provider become one input set. The ResourceSet iterates the template once per input set.

Global defaults (registry URL, OTel endpoint, log level) are embedded as `index` + `default` in the template itself, not through a separate InputProvider.

### One template in five files

The five PostgreSQL-backed domains (identity, catalog, checkout, fulfillment and comms) carry copies of one `resourcesTemplate`. The copies differ only in the optional variables that their services use. A change to the common part goes into all five files. This is the accepted tradeoff for blast radius isolation.

`analytics-rs.yaml` has a shorter template of its own, with no database variables and no `migrate` init container. A change to telemetry, probes or the SLO release goes into that file too.

## Template contract

These rules are mandatory. They prevent the `BuildFailed` and Helm type-mismatch errors that occur at scale. Always run `make validate` before you push: the validation script includes the Flux Operator schemas.

### Safe key access

Every key that is **not guaranteed** to exist in all input entries must use the `index` + `default` pattern:

```yaml
# SAFE - works when key is absent
<< index inputs "db_port" | default "5432" >>

# UNSAFE - fails with "map has no entry for key"
<< inputs.db_port >>
```

When to use which pattern:

| Pattern | Use when |
|---------|----------|
| `inputs.name` | Key is **required** and present in every InputProvider (`name`, `namespace`, `image_tag`, `replicaCount`; in the PostgreSQL-backed domains also `db_host`, `db_migration_host`, `pool_max`) |
| `index inputs "key" \| default "val"` | Key is **optional** or only present in some InputProviders (`db_port`, `db_sslmode`, `db_runtime_secret`, `db_ca_secret`, `cache_enabled`, `review_grpc_addr`) |

### String typing for env values

Kubernetes env `value` fields must be strings. Values that Go or YAML may interpret as boolean or integer must be quoted:

```yaml
# REQUIRED for booleans - prevents "expected string, got bool"
value: << index inputs "tracing_enabled" | default "true" | quote >>

# REQUIRED for numbers - prevents "expected string, got int"
value: << inputs.pool_max | quote >>
value: << index inputs "db_port" | default "5432" | quote >>
```

Rule of thumb: if the default or input value looks like a bare number or `true`/`false`, pipe it through `quote`.

### Chart value shapes

The `duynh` chart takes plain Kubernetes shapes: `env`, `volumes`, `volumeMounts` and `initContainers` are passed through as written, and `initContainers` is rendered through `tpl`. Two things trip people up:

```yaml
# The migrate init container refers to the chart's own values with {{ }}.
# ResourceSet templating uses << >>, so {{ }} passes through to Helm untouched.
initContainers:
  - name: migrate
    image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
    args: ["migrate"]

# The Deployment selector is the chart's own pair, app.kubernetes.io/name and
# app.kubernetes.io/instance. It is immutable: changing nameOverride or the
# release name makes the next upgrade fail on "field is immutable".
nameOverride: << inputs.name >>
```

#### Change a selector without downtime

If a selector has to change (the `app` label kept from `mop` was removed this way), suspend the HelmRelease, push the new values, then orphan the Deployment so that Helm can create it again. The commands change the named release on the current cluster:

```bash
flux suspend hr <name> -n <ns>
# push + reconcile the new values, then:
kubectl delete deploy <name> -n <ns> --cascade=orphan
flux resume hr <name> -n <ns>
```

The ReplicaSet and its pods keep running. The recreated Deployment adopts the orphaned ReplicaSet because its pods carry the new, smaller selector, and then rolls it. The Service selector shrinks the same way, so it keeps matching the old pods throughout.

#### Change which chart a HelmRelease uses

Changing the chart of a HelmRelease (as the move from `mop` to `duynh` did) is not an upgrade by default. helm-controller treats a new chart name as a new release target, uninstalls the old release and installs the new one. On Kind that meant about 10–15 s of downtime per service and recreated Services. Set `spec.upgrade.chartNameChangeStrategy: InPlaceUpdate` on the HelmRelease for the swap to upgrade in place instead.

#### What `cpu: null` removes

`cpu: null` only removes a limit that the chart sets. Helm deletes a key set to `null` from the chart's defaults. On a chart whose `resources` default is `{}` there is nothing to delete, and the value renders as a CPU limit of 0 that the API server rejects. Omit the key there instead. The comment in the `mockpay` HelmRelease manifest shows the case.

## Image tags

### Pinned tags

Pinned tags are the current default. The `ResourceSetInputProvider` of each service supplies an explicit `image_tag` input that the domain ResourceSet renders into the HelmRelease (`tag: "<< inputs.image_tag >>"`). Tags are pinned to a specific `sha-<short>` or `X.Y.Z` per service.

`:latest` is banned as a **platform rule** (the admission rules in the platform repository's `AGENTS.md`) and never used. The Kyverno `disallow-latest-tag` policy (a `ValidatingPolicy` since ADR-078) currently runs in **Audit** mode (`validationActions: [Audit]`): a `:latest` tag would be reported in PolicyReports, not blocked at admission. Flipping it to Enforce is planned in the [Kyverno rollout strategy](../security/kyverno.md#rollout-strategy).

[Roll out a service image](roll-out-a-service-image.md) is the procedure that moves a pin.

### Dynamic tags through OCIArtifactTag

Dynamic tags are a future option. To enable automatic semver-based rollouts, define a `ResourceSetInputProvider` of type `OCIArtifactTag` per service and combine its exported `tag` with the InputProvider of the service through the `Permute` input strategy of the ResourceSet.

| Choice | When |
|---|---|
| Enable dynamic tags | The service has stable semver releases in GHCR. The team wants zero-touch deploys on image push. |
| Keep pinned tags | Early development or frequent iteration. No semver tags published yet. |

## Scaling

### What the current architecture gives

| Metric | Value |
|--------|-------|
| **Blast radius** | One domain: 1 to 4 of the 11 backend services. `rs-checkout` carries 4 of 11 (36%), a known concentration above the < 30% target (see [Operability targets](#operability-targets)) |
| **Merge conflicts** | None (1 file per service) |
| **Onboarding** | One InputProvider file for a service whose namespace and database exist |
| **Health granularity** | 1 check for each domain ResourceSet, plus `rs-frontend` and `rs-backoffice`: 8 ResourceSet checks; `mockpay` is a standalone HelmRelease, and `order-worker` and `checkout-worker` are standalone `WorkerDeployment`s, all outside the ResourceSet checks |
| **Team autonomy** | Full (each service owns its InputProvider) |

### Beyond 50 services

For very large deployments (50+ services per domain):

- **Split OCI artifacts per domain.** Separate Kustomizations with independent source refs, so a change in `checkout` does not trigger reconciliation in `identity`.
- **Add more domains.** Split large domains into sub-domains, for example `catalog-read` and `catalog-write`.
- **Consider reconciliation scheduling.** Use `schedule` on InputProviders to control the polling frequency for dynamic tags at scale.

### Operability targets

| Metric | Definition | Target |
|--------|-----------|--------|
| **Blast radius** | % of services affected by one ResourceSet failure | < 30% (domain-scoped). The known gap is in [Limits](#limits) |
| **MTTR** | Time from alert to identifying the failing service | < 5 minutes |
| **Reconcile scope** | Number of HelmReleases re-rendered per change | Only services in affected domain |
| **Onboarding time** | Time to add a new service to an existing domain | < 5 minutes (create InputProvider + push) |

## Debug a failed delivery

### ResourceSet failure

```bash
# 1. Which ResourceSet is failing?
kubectl get resourceset -A -o wide

# 2. What is the exact error?
kubectl describe resourceset <name> -n default | grep -A5 "Message:"

# 3. Common errors and fixes:
#    "map has no entry for key X"   -> Use: index inputs "X" | default "val"
#    "expected string, got bool"    -> Add: | quote
#    "can't evaluate field X"       -> Check the chart value shape (Chart value shapes)

# 4. Is the HelmRelease itself failing?
flux get helmreleases -A --status-selector ready=false

# 5. Check generated HelmRelease values:
kubectl get helmrelease <name> -n <ns> -o yaml | yq '.spec.values'

# 6. Check pod status:
kubectl get pods -n <ns>
kubectl describe pod <pod> -n <ns>
kubectl logs <pod> -n <ns> -c migrate   # the schema migration
```

### Kustomization failure

```bash
# 1. Overall status
flux get kustomizations

# 2. Which resource is stalled?
kubectl describe kustomization apps-local -n flux-system | grep -A3 "Message:"

# 3. Force reconciliation
flux reconcile source oci apps-oci -n flux-system
flux reconcile kustomization apps-local -n flux-system
```

A reconcile runs nothing again that is unchanged. On a Job, `kustomize.toolkit.fluxcd.io/force: enabled` recreates it only when an apply fails on an immutable field. To run an unchanged Job again, delete it (or change its template or image digest) and reconcile.

## On this platform

The Flux Kustomization with `path: ./` discovers all YAML files recursively.

```text
kubernetes/apps/
├── domains/                       # Domain ResourceSets (template + inputsFrom selector)
│   ├── identity-rs.yaml           # rs-identity: user
│   ├── catalog-rs.yaml            # rs-catalog: product, review
│   ├── checkout-rs.yaml           # rs-checkout: cart, checkout, order, payment
│   ├── fulfillment-rs.yaml        # rs-fulfillment: inventory
│   ├── comms-rs.yaml              # rs-comms: notification, shipping
│   └── analytics-rs.yaml          # rs-analytics: analytics
├── services/                      # Per-service InputProviders (Static)
│   ├── user.yaml                  # labels: domain=identity
│   ├── product.yaml               # labels: domain=catalog
│   ├── review.yaml                # labels: domain=catalog
│   ├── cart.yaml                  # labels: domain=checkout
│   ├── checkout.yaml              # labels: domain=checkout
│   ├── order.yaml                 # labels: domain=checkout
│   ├── payment.yaml               # labels: domain=checkout
│   ├── inventory.yaml             # labels: domain=fulfillment
│   ├── notification.yaml          # labels: domain=comms
│   ├── shipping.yaml              # labels: domain=comms
│   └── analytics.yaml             # labels: domain=analytics
├── frontend-rs.yaml               # rs-frontend (standalone, inline inputs)
├── backoffice-rs.yaml             # rs-backoffice (standalone) — operator portal SPA
├── mockpay.yaml                   # standalone HelmRelease — mock payment provider (payment ns)
├── order-worker.yaml              # standalone WorkerDeployment — versioned Temporal
│                                  # saga worker (order ns). ONE file forever; the Temporal Worker
│                                  # Controller creates one Deployment per build id (ADR-054)
├── checkout-worker.yaml           # standalone WorkerDeployment — checkout abandonment
│                                  # worker (checkout ns), same lifecycle as order-worker (ADR-064)
├── order-fulfillment-scaler.yaml  # WorkerResourceTemplate — one KEDA ScaledObject per order-worker version
└── checkout-abandon-scaler.yaml   # WorkerResourceTemplate — one per checkout-worker version (ADR-055)
```

| Object | File |
|---|---|
| Domain ResourceSets (`domains/*.yaml`) | [`kubernetes/apps/domains/`](repo:homelab/kubernetes/apps/domains/) |
| Service InputProviders (`services/*.yaml`) | [`kubernetes/apps/services/`](repo:homelab/kubernetes/apps/services/) |
| ResourceSet `rs-frontend` | [`kubernetes/apps/frontend-rs.yaml`](repo:homelab/kubernetes/apps/frontend-rs.yaml) |
| ResourceSet `rs-backoffice` | [`kubernetes/apps/backoffice-rs.yaml`](repo:homelab/kubernetes/apps/backoffice-rs.yaml) |
| HelmRelease `mockpay`, with the `cpu: null` comment | [`kubernetes/apps/mockpay.yaml`](repo:homelab/kubernetes/apps/mockpay.yaml) |
| Namespaces that the templates render into (`infra/controllers/namespaces.yaml`) | [`kubernetes/infra/controllers/namespaces.yaml`](repo:homelab/kubernetes/infra/controllers/namespaces.yaml) |

## Limits

| Item | Limit |
|---|---|
| Blast radius of `rs-checkout` | It bundles cart, checkout, order and payment: 4 of the 11 backend services (36%) in one domain, above the < 30% target. Splitting it is the lever if the target must hold. |
| `disallow-latest-tag` | Audit mode: a `:latest` tag is reported, not blocked. |
| Copies of the `resourcesTemplate` | 5 near-identical copies, one for each PostgreSQL-backed domain, plus the separate analytics template. |

## Related

### On this site

- [Add a service](add-a-service.md): the steps to onboard a new microservice.
- [Roll out a service image](roll-out-a-service-image.md): move a pin, and release the order worker.
- [Flux waves](flux-waves.md): where `apps-local` sits in the dependency order.
- [Kyverno](../security/kyverno.md): the admission policies that every rendered manifest meets.

### External references

- [Flux Operator decoupled pattern](https://fluxoperator.dev/docs/resourcesets/app-definition/): the official pattern that this architecture is based on.
