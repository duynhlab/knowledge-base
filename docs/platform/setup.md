---
type: how-to
summary: "Bring the platform up on a local Kind cluster with the Flux Operator, and confirm that every wave delivered."
verified: "2026-12-30 homelab@95b11f43"
---

# Platform setup

Build a local Kubernetes cluster with Kind, then verify that Flux reconciles each [delivery wave](flux-waves.md). This lab ends when the workloads are ready.

## Before you start

Clone the repositories and add the hosts entries before the first `make up`. The sections on Podman and on a ZFS Docker root apply only to such a machine. `make prereqs` checks that the command-line tools are installed.

### Clone the repositories

The project is a polyrepo. Clone every component repository for local development.

Create the workspace directory:

```bash
mkdir -p ~/Working/duynhlab
cd ~/Working/duynhlab
```

Clone all required components:

```bash
# Infrastructure Repositories
git clone https://github.com/duynhlab/homelab.git
git clone https://github.com/duynhlab/gha-workflows.git
git clone https://github.com/duynhlab/pkg.git

# Microservices Repositories
for service in user product inventory cart order review notification shipping payment checkout analytics; do
  git clone https://github.com/duynhlab/${service}-service.git
done

# Frontend and Backoffice portal (local-stack builds both from ../../<repo>)
git clone https://github.com/duynhlab/frontend.git
git clone https://github.com/duynhlab/admin-service.git
git clone https://github.com/duynhlab/helm-charts.git
```

The workspace then holds all the source code.

### Add the hosts entries

The machine needs `/etc/hosts` entries for `*.duynh.me`. The Envoy Gateway edge Service is a NodePort, and Kind maps host ports 80/443. The helper edits `/etc/hosts` on this machine with `sudo`:

```bash
make hosts               # sudo scripts/setup-hosts.sh — adds the marker block
make hosts ARGS=remove   # cleans it up
```

Every UI has an HTTPRoute, so the hosts file is the whole access story. For the three cases it does not cover, see [Port-forward instead of the hosts file](#port-forward-instead-of-the-hosts-file).

### TLS on local Kind

On local Kind the hosts entries are enough. `envoy-gateway-config.yaml` in the `clusters/local` overlay patches the `platform-edge-tls` Certificate to the self-signed **`homelab-ca`** issuer, so the edge terminates HTTPS with a self-signed wildcard. Expect a browser warning unless `homelab-ca` is trusted. No Cloudflare token or Let's Encrypt is needed locally. Prod needs a token: see [Seed the Cloudflare token on prod](#seed-the-cloudflare-token-on-prod).

### Podman instead of Docker on macOS

`kind-up.sh` speaks the Docker CLI, so point it at the podman socket. Two kernel settings inside the podman machine are load-bearing. Both were found on the 2026-08-20 bring-up. The commands below change kernel settings inside the podman machine, not on the host:

```bash
export DOCKER_HOST="unix://$(podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}')"
# kind-up.sh maps container 30080/30443 -> host 80/443; rootless podman
# refuses privileged ports, failing at "Preparing nodes" with
# "rootlessport cannot expose privileged port 80".
podman machine ssh 'sudo sysctl -w net.ipv4.ip_unprivileged_port_start=80'
# Each container claims a session keyring and the default quota is 200 keys
# per user, which the full platform exhausts: CNPG's postgres container
# crash-loops with exit 128 and "unable to join session keyring:
# disk quota exceeded" — a runtime error, not a Postgres or manifest fault.
podman machine ssh 'sudo sysctl -w kernel.keys.maxkeys=20000 kernel.keys.maxbytes=4000000'
```

`DOCKER_HOST` is enough. Do **not** set `KIND_EXPERIMENTAL_PROVIDER=podman`. With the socket exported, kind's Docker provider drives podman's Docker-compatible API, and the 2026-09-01 rebuild (`make down && make up`, full platform) ran clean without the variable. The machine must also be **rootful** (`podman machine inspect --format '{{.Rootful}}'`). That is what makes the privileged-port mapping possible.

Neither sysctl survives a `podman machine stop`. After a restart `kernel.keys.maxkeys` is back to 200, the exact value that crash-loops CNPG, so apply both again before you bring a cluster up. Persist them in the VM's `/etc/sysctl.conf` if you do this often.

Check the VM disk before a rebuild. A full bring-up on a near-full machine fails in ways that name the wrong culprit: RBAC `Forbidden`, API `EOF`, Flux dependencies stalling. None of them mention disk, and `kubectl` cannot see the host filesystem. On 2026-09-01 the machine was at 94 % (6.2 G free) with 36 GB of unused images. `podman image prune -a -f` took it to 26 %.

```bash
podman machine ssh 'df -h /'
podman system df          # RECLAIMABLE column
```

### A ZFS Docker root

On a ZFS Docker root (the main dev host of the platform repository), two host traps break a bring-up before any manifest is involved:

- kubelet 1.36/1.37 crash-loops with `failed to get rootfs info` on ZFS (kind#4229), so `scripts/kind-up.sh` pins `kindest/node:v1.35.8`. Keep that pin until a node image has a kubelet with cAdvisor v0.60.6 or later, which holds the fix ([RFC-0032](../decisions/rfc/RFC-0032/README.md)).
- An uncapped ZFS ARC can hold ~11 GB and push the host into swap mid-bring-up. Check `/sys/module/zfs/parameters/zfs_arc_max` first. A 4 GB cap (`options zfs zfs_arc_max=4294967296` in `/etc/modprobe.d/zfs.conf`) left ~20 GB free for Kind (measured 2026-10-18). Setting it needs root.

## Steps

`make up` runs the first three steps in order: `cluster-up`, `flux-push`, then `flux-up`. It pushes to the OCI registry **before** the Flux bootstrap, so the first reconcile finds the manifests. [Make targets](#make-targets) lists every command.

### Provision the Kind cluster

The command creates a local registry and a Kind cluster on this machine:

```bash
make cluster-up
```

It does three things:

- Initializes a local OCI registry (`localhost:5050`).
- Provisions a 4-node Kubernetes cluster named `homelab`.
- Establishes network connectivity between the registry and the Kind cluster.

Check the result:

```bash
kubectl cluster-info
kubectl get nodes
docker ps | grep homelab-registry
```

### Publish the manifests to the OCI registry

The command pushes the manifests of your working tree to the local registry:

```bash
make flux-push
```

It publishes three OCI artifacts:

| Artifact | Source |
|---|---|
| `flux-cluster-sync:local` | `kubernetes/clusters/local/` |
| `flux-infra-sync:local` | `kubernetes/infra/` |
| `flux-apps-sync:local` | `kubernetes/apps/` |

Check the result:

```bash
docker ps | grep homelab-registry   # registry serving the pushed artifacts
```

**Note:** Merging is not deploying. Flux serves the artifacts this step builds from your **working tree**, not from `main`. A merged pull request reaches the cluster only after `make flux-push` (or `make sync`) from a tree that contains it, and uncommitted edits ship too. Confirm that a change landed by reading the live object back, not by the merge.

### Bootstrap the Flux Operator

The command installs the Flux Operator into the Kind cluster:

```bash
make flux-up
```

It does this:

- Runs `tofu init` + `tofu apply` in `terraform/` (the `controlplaneio-fluxcd/flux-operator-bootstrap` module).
- A bootstrap `Job` installs the Flux Operator and applies the `FluxInstance` from `kubernetes/clusters/local/flux-system/instance.yaml`.
- Flux then adopts those resources and reconciles the steady state.
- Waits for the `FluxInstance` and the Flux controllers to be ready.
- Flux then reconciles the pushed artifacts in dependency order, in four phases.

| Phase | What reconciles |
|---|---|
| Phase 1: Foundation | `controllers-local`: namespaces + operators (cert-manager, CNPG, VictoriaMetrics/Grafana operators, OpenBAO + ESO, Kyverno, ClickHouse operator). |
| Phase 2: Security & configs | `secrets-local` (bootstrap Job + ClusterSecretStore + ExternalSecrets), `cert-manager-local`, `monitoring-local` (observability configs + Sloth SLO CRs). |
| Phase 3: Platform services | Envoy Gateway, Keycloak, Valkey, RustFS, tracing/profiling, ClickHouse, databases, KEDA, Temporal, PeerDB (CDC). |
| Phase 4: Applications | `apps-local`: ResourceSets + standalone workloads (`order-worker` and `checkout-worker`, each a `WorkerDeployment` on the cluster-wide `ClusterConnection` `temporal-mop`, plus `mockpay`). |

The full order is in [Flux waves](flux-waves.md#waves).

OpenTofu owns only the ephemeral bootstrap mechanism. Running `make flux-up` again with unchanged manifests is a no-op (`make tf-plan` shows zero diff). The Terraform README is listed in [Where it lives](#where-it-lives).

Check the result:

```bash
kubectl get pods -n flux-system
make flux-status
flux get kustomizations --watch
```

### Seed the demo data

Kind does not seed itself. Without the demo rows, a checkout cannot be confirmed, because no product or stock exists. Run the seed once, when the application pods are Ready. The command writes demo rows to the service databases of the current cluster, and it refuses any `kubectl` context that is not a `kind-*` context:

```bash
make seed
```

The demo users come from the Keycloak realm import, not from this step. The seeded rows are described in the seed data page of the platform repository, listed in [Where it lives](#where-it-lives).

## Make targets

### Quick start

| Task | Command |
|---|---|
| Bootstrap the environment | `make up` (cluster-up + flux-push + flux-up) |
| Synchronize changes | `make sync` (flux-push + flux-sync) |
| Tear down the environment | `make down` (cluster-down) |
| Validate the manifests | `make validate` |

### Detailed commands

| Group | Commands |
|---|---|
| Cluster management | `make cluster-up`, `make cluster-down`, `make hosts`, `make seed` |
| Flux operations | `make flux-up`, `make flux-push`, `make flux-sync`, `make flux-status`, `make flux-logs` |
| Audit sweeps | `make db-isolation`, `make db-tls`, `make edge-isolation` (`ARGS=--live`) |
| OpenTofu (Flux bootstrap) | `make tf-init`, `make tf-plan`, `make tf-apply`, `make tf-destroy` |
| Utilities | `make prereqs`, `make help` |

## Service addresses

All user-facing endpoints go through the Envoy Gateway edge on `*.duynh.me`. On local Kind the edge terminates TLS with the self-signed `homelab-ca` wildcard, so expect a browser warning. Prod uses the Let's Encrypt wildcard. Make sure `scripts/setup-hosts.sh` has been run.

| Service | URL | Credentials |
|---------|-----|-------------|
| Frontend (React SPA) | https://local.duynh.me | alice / password123 (Keycloak login) |
| Back-office portal | https://backoffice.duynh.me | duyne / p@ss1234 (`duynhlab-staff` realm, dev-only placeholder) |
| API Gateway | https://gateway.duynh.me | Keycloak realm token: `local-stack/scripts/keycloak-token.sh` or sign in through the SPA |
| Keycloak (issuer) | https://id.duynh.me | realm `duynhlab` |
| Temporal UI | https://temporal.duynh.me | - |
| Grafana | https://grafana.duynh.me | **Sign in with Keycloak**: `duyne` / `p@ss1234` (staff realm; `infra-team`→Admin, ADR-062). Anonymous = read-only Viewer; user/password form hidden |
| VictoriaMetrics UI | https://vmui.duynh.me | - |
| VictoriaTraces UI | https://victoriatraces.duynh.me | - |
| VictoriaLogs UI | https://logs.duynh.me | - |
| Flux UI | https://ui.duynh.me | Keycloak SSO (`duynhlab-staff`; infra-team → flux-web-admin, sre/dev-team → flux-web-user) |
| OpenBAO UI | https://openbao.duynh.me | Method **OIDC** → Keycloak `duyne` / `p@ss1234` (policy `infra-team` via group, ADR-062); CLI: `bao login -method=oidc` |

This table is a selection. The full host inventory is in the hosts helper script: every hostname that an enabled HTTPRoute serves. The HTTPRoutes are in the routes directory, one file for each group of routes. Both are listed in [Where it lives](#where-it-lives). The edge guide is [Envoy Gateway](../networking/envoy-gateway.md).

## Port-forward instead of the hosts file

`kubectl port-forward` covers the three cases that the hosts file does not:

```bash
# No hosts file or no 80/443 mapping: forward the edge itself. The Host
# header must still be a *.duynh.me name — localhost:PORT never matched a route.
EDGE=$(kubectl -n envoy-gateway get svc -l gateway.envoyproxy.io/owning-gateway-name=platform -o name | head -1)
kubectl -n envoy-gateway port-forward "$EDGE" 8443:443 &
curl -k --resolve grafana.duynh.me:8443:127.0.0.1 https://grafana.duynh.me:8443/api/health

# Past the gateway (no CIDR SecurityPolicy, no TLS): any Service directly.
kubectl -n frontend port-forward svc/frontend 3001:80

# The RustFS S3 API. Only the console has a route (source.duynh.me);
# every in-cluster S3 client uses the Service DNS, so :9000 stays off the edge.
kubectl -n rustfs port-forward svc/rustfs-svc 9000:9000
```

## Seed the Cloudflare token on prod

This section applies to prod only, and the production cluster overlay is still a placeholder: nothing deploys it. On prod the `letsencrypt-prod` ClusterIssuer uses Cloudflare DNS-01 to issue a publicly trusted wildcard `*.duynh.me` certificate. The Cloudflare API token lives in OpenBAO. The bootstrap Job seeds a placeholder, so the real token must be written after every fresh cluster. The Job revokes the root token when it finishes, so log in as a member of the staff `infra-team` group. The commands write the token to OpenBAO and make External Secrets read it again:

```bash
export BAO_ADDR=https://openbao.duynh.me
bao login -method=oidc
bao kv put secret/local/infra/cloudflare/api-token api_token=<token>
bao token revoke -self
kubectl annotate externalsecret cloudflare-api-token -n cert-manager \
  force-sync="$(date +%s)" --overwrite
```

ESO syncs the token to `Secret/cloudflare-api-token` in the `cert-manager` namespace through the Cloudflare ExternalSecret. Without a valid token the DNS-01 challenge fails and the certificate is not issued. This does **not** block a local bring-up, because `homelab-ca` issues `platform-edge-tls` locally. When the edge or Keycloak is down, see [Add or write a KV secret on a live cluster](../runbooks/secrets/add-secret-live-cluster.md).

## Where it lives

| Object | File |
|---|---|
| Make targets | [`Makefile`](repo:homelab/Makefile) |
| Kind cluster script, which pins the node image | [`scripts/kind-up.sh`](repo:homelab/scripts/kind-up.sh) |
| Hosts helper and the full host inventory | [`scripts/setup-hosts.sh`](repo:homelab/scripts/setup-hosts.sh) |
| OpenTofu root for the Flux bootstrap | [`terraform/README.md`](repo:homelab/terraform/README.md) |
| `FluxInstance` | [`kubernetes/clusters/local/flux-system/instance.yaml`](repo:homelab/kubernetes/clusters/local/flux-system/instance.yaml) |
| Local edge config wave, with the `homelab-ca` issuer patch | [`kubernetes/clusters/local/envoy-gateway-config.yaml`](repo:homelab/kubernetes/clusters/local/envoy-gateway-config.yaml) |
| Cloudflare ExternalSecret | [`kubernetes/infra/configs/secrets/cluster-external-secrets/cloudflare.yaml`](repo:homelab/kubernetes/infra/configs/secrets/cluster-external-secrets/cloudflare.yaml) |
| Namespaces, the source of truth | [`kubernetes/infra/controllers/namespaces.yaml`](repo:homelab/kubernetes/infra/controllers/namespaces.yaml) |
| HTTPRoutes, one file for each group | [`kubernetes/infra/configs/envoy-gateway/routes/`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/) |
| Seed script | [`scripts/kind-seed.sh`](repo:homelab/scripts/kind-seed.sh) |
| Seeded rows and demo users | [`local-stack/docs/e2e-seed-data.md`](repo:homelab/local-stack/docs/e2e-seed-data.md) |
| Keycloak token helper | [`local-stack/scripts/keycloak-token.sh`](repo:homelab/local-stack/scripts/keycloak-token.sh) |

## Verify

```bash
make flux-status
```

Inspect the resources:

```bash
# Verify ResourceSet Status
kubectl get resourcesets -A

# Inspect auto-generated HelmReleases
kubectl get helmrelease -A

# Verify SLO configuration
kubectl get prometheusservicelevel -n monitoring
```

The expected state:

- Every namespace that `kubernetes/infra/controllers/namespaces.yaml` declares exists. The bootstrap creates `flux-system`. ClickHouse has no namespace of its own: it runs in `monitoring`.
- 8 ResourceSets (`rs-identity`, `rs-catalog`, `rs-checkout`, `rs-fulfillment`, `rs-comms`, `rs-analytics`, `rs-frontend`, `rs-backoffice`) are reconciled.
- The HelmReleases for the **11 backend services** + frontend + back-office portal, plus **`mockpay`** (in the `payment` namespace), are in `Ready` state. Also in `temporal`: **`temporal-worker-controller-crds`**, then **`temporal-worker-controller`** (ADR-054).
- In `order`: a **`WorkerDeployment`** (`order-fulfillment`), which is not a HelmRelease, on the cluster-scoped **`ClusterConnection`** `temporal-mop` (`kubectl get clusterconnection`). `kubectl -n order get wd order-fulfillment` must show `CURRENT` populated. `checkout` carries the same for `checkout-worker` (`checkout-abandon`, ADR-064).
- 3 CloudNativePG clusters (`platform-db`, `product-db`, `product-db-replica`) are operational.
- The ClusterIssuers `selfsigned-bootstrap`, `homelab-ca`, `letsencrypt-staging` and `letsencrypt-prod` are Ready. The `platform-edge-tls` Certificate is Ready, signed by `homelab-ca` on local Kind (`letsencrypt-prod` on prod).

### The worker needs no activation step

`make up` needs no worker step. The Temporal Worker Controller registers the version and sets Current itself ([ADR-054](../decisions/adr/ADR-054-temporal-worker-controller/)), so activation is desired state reconciled from git. Do **not** run an activation Job. The CronJob is deleted, and a hand-run `set-current-version` now competes with the controller.

Before ADR-054 this was the one thing `make up` did not do. A fresh cluster had a fresh Temporal database, so `order-fulfillment` had no Current version, new workflows targeted *unversioned* workers of which there were none, and every order sat `pending` with the pod `Ready` and nothing logged. The fix was a hand-run Job, on **every** bring-up.

Verify the worker instead:

```bash
kubectl -n order get wd order-fulfillment
#   NAME               CURRENT     TARGET      RAMP %
#   order-fulfillment  <build id>  <build id>   (empty once settled)
```

`CURRENT` populated with no human step is the whole point, and it is what audit row [K1.7](repo:homelab/docs/operations/kind-e2e-audit.md#k1-bring-up) now proves. If it is empty, suspect the controller or the `ClusterConnection` before the saga: see [`OrderSagaNotCompleting`](../runbooks/services/OrderSagaNotCompleting.md).

## Related

- [Flux waves](flux-waves.md): the dependency order of every wave, and the repository layout.
- [Application delivery](application-delivery.md): how the services reach the cluster once the waves are up.
- [Kind E2E audit](repo:homelab/docs/operations/kind-e2e-audit.md): the gate that proves the bring-up.
- [Service communication](../services/communication.md): the API specifications.
- [PostgreSQL architecture](../databases/postgresql/architecture.md): the persistence layer.
- [Envoy Gateway](../networking/envoy-gateway.md): the edge that serves every host.
