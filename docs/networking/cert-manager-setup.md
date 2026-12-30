---
type: how-to
summary: "Configure certificate issuance, deploy the wildcard certificate and distribute the CA bundle."
verified: "2026-12-30 homelab@95b11f43"
---

# Configure platform certificates

This page shows how to wire cert-manager and trust-manager into Flux, issue the edge wildcard certificate on Kind and hand the internal CA to a namespace. It is for an operator who builds or changes the certificate setup. It leaves out why the setup has this shape, which is in [cert-manager with Let's Encrypt and Flux](cert-manager.md), and production ACME issuance, which is planned.

## Steps

Work through the sections in order. The first six write the manifests. The last one reconciles them.

### HelmRepository (Jetstack)

**File:** `kubernetes/clusters/local/sources/helm/jetstack.yaml`

```yaml
apiVersion: source.toolkit.fluxcd.io/v1
kind: HelmRepository
metadata:
  name: jetstack
  namespace: flux-system
spec:
  interval: 1h
  url: https://charts.jetstack.io
```

Add the file to `kubernetes/clusters/local/sources/kustomization.yaml` under `resources:`.

### Namespace

Add to `kubernetes/infra/controllers/namespaces.yaml` (or let the chart create it; the platform pre-creates namespaces):

```yaml
apiVersion: v1
kind: Namespace
metadata:
  labels:
    environment: local
  name: cert-manager
```

### Helm values (cert-manager HelmRelease)

Official chart: `jetstack/cert-manager`. Pin a chart version that matches your target.

**File:** `kubernetes/infra/controllers/cert-manager/helmrelease.yaml`

```yaml
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata:
  name: cert-manager
  namespace: cert-manager
spec:
  interval: 10m
  timeout: 10m
  chart:
    spec:
      chart: cert-manager
      sourceRef:
        kind: HelmRepository
        name: jetstack
        namespace: flux-system
      version: "v1.21.3"
  install:
    crds: CreateReplace
    createNamespace: false
    remediation:
      retries: 3
  upgrade:
    crds: CreateReplace
    remediation:
      retries: 3
  values:
    installCRDs: true
    global:
      leaderElection:
        namespace: cert-manager
    replicaCount: 1
    resources:
      requests:
        cpu: 25m
        memory: 64Mi
      limits:
        cpu: 200m
        memory: 256Mi
    webhook:
      replicaCount: 1
      resources:
        requests:
          cpu: 10m
          memory: 32Mi
        limits:
          cpu: 100m
          memory: 128Mi
    cainjector:
      replicaCount: 1
      resources:
        requests:
          cpu: 10m
          memory: 64Mi
        limits:
          cpu: 100m
          memory: 256Mi
    # Chart-native metrics scrape: controller, webhook and cainjector expose
    # /metrics on :9402.
    prometheus:
      enabled: true
      servicemonitor:
        enabled: true
        interval: 60s
```

**Include** `kubernetes/infra/controllers/cert-manager/kustomization.yaml`:

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - helmrelease.yaml
  - trust-manager-helmrelease.yaml
```

The trust-manager HelmRelease uses the chart `trust-manager` from the same `jetstack` repository. It sets `app.trust.namespace: cert-manager` and depends on the cert-manager HelmRelease.

**Wire** `cert-manager/` into `kubernetes/infra/controllers/kustomization.yaml` `resources:` (e.g. after `secrets/`).

**Controllers Flux Kustomization health check** (`kubernetes/clusters/local/controllers.yaml`): add:

```yaml
    - apiVersion: helm.toolkit.fluxcd.io/v2
      kind: HelmRelease
      name: cert-manager
      namespace: cert-manager
    - apiVersion: helm.toolkit.fluxcd.io/v2
      kind: HelmRelease
      name: trust-manager
      namespace: cert-manager
```

### ClusterIssuers (selfsigned + homelab-ca + Let's Encrypt DNS-01)

The real file at `kubernetes/infra/configs/cert-manager/clusterissuers.yaml` declares **four** ClusterIssuers in a single manifest. Substitute the ACME account email for the placeholder:

```yaml
# Step 1: bootstrap issuer (self-signs the homelab CA cert)
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: selfsigned-bootstrap
spec:
  selfSigned: {}
---
# Step 2: homelab CA cert (10-year, ECDSA P-256), signed by the bootstrap issuer
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: homelab-ca
  namespace: cert-manager
spec:
  isCA: true
  commonName: homelab-ca
  duration: 87600h
  secretName: homelab-ca-secret
  privateKey: { algorithm: ECDSA, size: 256 }
  issuerRef: { kind: ClusterIssuer, name: selfsigned-bootstrap, group: cert-manager.io }
---
# Step 3: homelab CA ClusterIssuer — signs internal leaves
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: homelab-ca
spec:
  ca: { secretName: homelab-ca-secret }
---
# Step 4: Let's Encrypt staging — DNS-01 via Cloudflare, scoped to duynh.me
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: letsencrypt-staging
spec:
  acme:
    email: "<acme-account-email>"
    server: https://acme-staging-v02.api.letsencrypt.org/directory
    privateKeySecretRef: { name: letsencrypt-staging-account-key }
    solvers:
      - dns01:
          cloudflare:
            apiTokenSecretRef:
              name: cloudflare-api-token
              key: api-token
        selector:
          dnsZones: [duynh.me]
---
# Step 5: Let's Encrypt prod — same shape, prod ACME endpoint
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: letsencrypt-prod
spec:
  acme:
    email: "<acme-account-email>"
    server: https://acme-v02.api.letsencrypt.org/directory
    privateKeySecretRef: { name: letsencrypt-prod-account-key }
    solvers:
      - dns01:
          cloudflare:
            apiTokenSecretRef:
              name: cloudflare-api-token
              key: api-token
        selector:
          dnsZones: [duynh.me]
```

**Pre-requisite Secret: `cloudflare-api-token`** (`cert-manager` namespace, key `api-token`) is synced from OpenBAO by the ExternalSecret in `kubernetes/infra/configs/secrets/cluster-external-secrets/cloudflare.yaml`. The OpenBAO path is `secret/local/infra/cloudflare/api-token` (key `api_token`). On **local Kind** the `openbao-bootstrap` Job seeds a **dev placeholder** value so the ExternalSecret syncs and does not block `secrets-local`. The local `platform-edge-tls` is `homelab-ca`-signed, so the (failing) DNS-01 solver never uses this token. On **prod (planned)** the token is **operator-supplied** (a real Cloudflare token, not in Git) and must be re-seeded after every cluster recreate (`bao kv put …`). Operator runbook: [OpenBAO initial setup § Step 6](../runbooks/secrets/openbao-initial-setup.md#step-6-seed-bootstrap-only-cloudflare-token-operator).

### Configure the wildcard certificate

**File:** `kubernetes/infra/configs/envoy-gateway/certificate.yaml`

```yaml
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: platform-edge-tls
  namespace: envoy-gateway
spec:
  secretName: platform-edge-tls
  duration: 2160h # 90 days
  renewBefore: 360h # 15 days
  privateKey:
    algorithm: ECDSA
    size: 256
    rotationPolicy: Always
  issuerRef:
    kind: ClusterIssuer
    name: letsencrypt-prod
  commonName: duynh.me
  dnsNames:
    - duynh.me
    - "*.duynh.me"
```

**Local overlay:** the base manifest above uses `letsencrypt-prod`, but `clusters/local/envoy-gateway-config.yaml` patches `issuerRef.name` → `homelab-ca` on the local Kind cluster (self-signed; no ACME). Only prod would issue this cert from Let's Encrypt (planned: no production cluster deploys it yet). The `envoy-gateway-config-local` Kustomization carries this patch.

On prod, switch `letsencrypt-prod` → `letsencrypt-staging` while iterating to avoid LE prod rate limits.

### Flux: Kustomization for cert-manager configs

**File:** `kubernetes/infra/configs/cert-manager/kustomization.yaml`

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - clusterissuers.yaml
  - ca-source
  - bundles.yaml
```

The platform edge Certificate is **not** in this directory. It is owned by
`configs/envoy-gateway/certificate.yaml`,
reconciled by the separate `envoy-gateway-config-local` Kustomization (see [platform edge Certificate](cert-manager.md#platform-edge-certificate)).

**File:** `kubernetes/clusters/local/cert-manager-config.yaml`

```yaml
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata:
  name: cert-manager-local
  namespace: flux-system
spec:
  interval: 10m
  retryInterval: 2m
  timeout: 5m
  sourceRef:
    kind: OCIRepository
    name: infrastructure-oci
  path: ./configs/cert-manager
  prune: true
  wait: true
  dependsOn:
    - name: controllers-local
    - name: secrets-local       # cloudflare-api-token Secret must exist before LE issuers reconcile
```

`cert-manager-config.yaml` is registered in `kubernetes/clusters/local/kustomization.yaml` right after `controllers.yaml`, ahead of `envoy-gateway.yaml`/`envoy-gateway-config.yaml`/`secrets.yaml`/`apps.yaml`.

### Deployment (step-by-step)

**Kind status:** steps 3–6 are owned by the `envoy-gateway-config-local`
Kustomization, which passed the end-to-end Kind gate on 2026-09-29 (see
[Kind audit history](repo:homelab/docs/operations/kind-e2e-audit.md#kind-audit-history)).
On Kind `make up` reconciles every wave, so these steps are for a change or a
repair.

1. **Seed the Cloudflare API token in OpenBAO.** On **local Kind** there is nothing to do: the bootstrap Job seeds the placeholder. On **prod (planned)** log in with the staff OIDC method, because the bootstrap Job revokes the root token, then write the real token to the cluster's OpenBAO:
   ```bash
   bao login -method=oidc
   bao kv put secret/local/infra/cloudflare/api-token api_token=<cloudflare-api-token>
   ```
2. **Reconcile** `secrets-local` so ESO syncs `cloudflare-api-token` into the `cert-manager` namespace:
   ```bash
   flux reconcile ks secrets-local --with-source
   ```
3. **Reconcile** `cert-manager-local`, then `envoy-gateway-local`, then `envoy-gateway-config-local`. On **local Kind** the overlay patches `platform-edge-tls` to `homelab-ca`, so cert-manager signs the wildcard Secret directly (no ACME Order / DNS-01 / LE validation) and `platform-edge-tls` lands in the `envoy-gateway` namespace. On **prod (planned)** the `letsencrypt-{staging,prod}` ClusterIssuers would go Ready, cert-manager creates an Order, publishes the DNS-01 TXT, LE validates, and the Secret lands.
4. Wait for the `platform` Gateway to report `Programmed`. Envoy Gateway starts the data plane and mounts the Secret via the Gateway listener's `certificateRefs`.

Steps 5 and 6 of this procedure are the checks in [Verify](#verify).

## Adding a new browser-facing host

If a new subdomain (e.g. `newtool.duynh.me`) is added as an HTTPRoute, **no Certificate change is needed**. The host already matches the `*.duynh.me` SAN and the Gateway's `https` listener, which is itself a wildcard (`*.duynh.me`). Add the host to `scripts/setup-hosts.sh` and create the HTTPRoute (see [Envoy Gateway routing](envoy-gateway.md#routing-is-audience-scoped)).

## Opting a namespace in

Add the label to the `Namespace` resource (managed in
`kubernetes/infra/controllers/namespaces.yaml`):

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: my-namespace
  labels:
    platform.duynhlab.dev/needs-trust: "true"
```

trust-manager then creates `ConfigMap/homelab-ca-bundle` in that namespace
(`ca-bundle.pem` = Mozilla roots + `homelab-ca`). Verify:

```bash
kubectl get bundles
kubectl get cm homelab-ca-bundle -A
kubectl get cm homelab-ca-bundle -n my-namespace -o jsonpath='{.data.ca-bundle\.pem}' | grep -c BEGIN
```

**Currently labeled:** only `monitoring` (future Vector / Grafana outbound
HTTPS to homelab-CA-signed targets). On Kind, `gateway.duynh.me` is
signed by `homelab-ca`, so a Pod that verifies it needs that CA. After a cluster
rebuild the bundle holds the old CA until the [re-export](#bootstrap-fresh-cluster) runs. With the planned
Let's Encrypt certificate, the public roots in every container's system store
would be enough.

## Mounting the bundle in a workload

Mount the `homelab-ca-bundle` ConfigMap into the container and point `SSL_CERT_FILE` at it:

```yaml
spec:
  containers:
    - name: app
      env:
        - name: SSL_CERT_FILE
          value: /etc/ssl/certs/ca-bundle.pem
      volumeMounts:
        - name: trust
          mountPath: /etc/ssl/certs/ca-bundle.pem
          subPath: ca-bundle.pem
          readOnly: true
  volumes:
    - name: trust
      configMap:
        name: homelab-ca-bundle
```

For Go workloads on Linux, `SSL_CERT_FILE` replaces the default certificate
**file**. Go still reads the default certificate directories, such as
`/etc/ssl/certs`, unless `SSL_CERT_DIR` is set too. So a mount at
`/etc/ssl/certs/homelab-ca.crt` (subPath) without the variable also works, and
it is the shape that the header of `bundles.yaml` names. Both are valid, so pick
one per workload. No workload mounts the bundle yet.

## CA rotation

The fundamental rule: **never overwrite a trust store atomically with a
different CA**. Workloads holding a leaf signed by the old CA fail
verification the moment peers serve the new one. Every rotation needs a window
where **both** CAs are trusted; each step below is its own PR with its own
rollback:

```bash
# 1. Add homelab-ca-v2 Certificate + ClusterIssuer alongside the old ones in
#    kubernetes/infra/configs/cert-manager/clusterissuers.yaml.

# 2. After Flux reconciles, export the new CA cert:
kubectl get secret homelab-ca-v2-secret -n cert-manager \
  -o jsonpath='{.data.tls\.crt}' | base64 -d \
  > kubernetes/infra/configs/cert-manager/ca-source/homelab-ca-v2.crt

# 3. Add the new PEM to the configMapGenerator in ca-source/kustomization.yaml
#    under its own key, for example ca-v2.crt=homelab-ca-v2.crt. The Bundle
#    reads only the key ca.crt, so replace `key: ca.crt` with
#    `includeAllKeys: true` in bundles.yaml.

# 4. PR + merge: every labeled namespace now trusts old AND new.

# 5. Switch the issuerRef of the leaf Certificates to homelab-ca-v2 and wait
#    for the reissue (kubectl get certificate -A).

# 6. PR removing homelab-ca.crt from the generator and deleting the file.

# 7. Eventually delete the old homelab-ca Certificate and ClusterIssuer.
```

**Note:** The bundle gives an overlap only to workloads that mount it. The
database clients, OpenBAO and the Flux web UI trust the `ca.crt` of their own
trust-anchor Certificate, which holds one CA. Plan their switch separately: the
[TLS hop inventory](tls-hops.md) lists the anchors.

## Bootstrap (fresh cluster)

`ca-source/homelab-ca.crt` is committed for the current cluster's CA. A fresh
cluster generates a new CA key, so **on every `make down && make up` the
committed copy (and therefore the bundle's `homelab-ca` entry) is stale
until this re-export runs.** This is not cosmetic. It already bit once: the
ADR-062 OpenBAO OIDC configurator originally trusted the bundle and failed
`x509: ECDSA verification failure … candidate authority "homelab-ca"` on a
rebuilt cluster (fixed in PR #933 by trusting a live-issuer Certificate
instead; that consumer-side pattern (a throwaway Certificate from the
`homelab-ca` ClusterIssuer whose `ca.crt` is current by construction) is the
right choice for anything that must verify the edge in-cluster). Re-export
once cert-manager has issued `homelab-ca-secret`:

```bash
kubectl get secret homelab-ca-secret -n cert-manager \
  -o jsonpath='{.data.tls\.crt}' | base64 -d \
  > kubernetes/infra/configs/cert-manager/ca-source/homelab-ca.crt
# kustomization.yaml already references the file. Commit the .crt:
# CA certificates are public, only tls.key is sensitive.
```

## Where it lives

| Object | File |
|---|---|
| Flux `Kustomization` (edge configs, carries the local issuer patch) | [`kubernetes/clusters/local/envoy-gateway-config.yaml`](repo:homelab/kubernetes/clusters/local/envoy-gateway-config.yaml) |
| Platform edge Certificate | [`kubernetes/infra/configs/envoy-gateway/certificate.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/certificate.yaml) |
| Namespaces (the `needs-trust` label) | [`kubernetes/infra/controllers/namespaces.yaml`](repo:homelab/kubernetes/infra/controllers/namespaces.yaml) |
| trust-manager Bundle | [`kubernetes/infra/configs/cert-manager/bundles.yaml`](repo:homelab/kubernetes/infra/configs/cert-manager/bundles.yaml) |

The other objects and their files are listed in [cert-manager with Let's Encrypt and Flux](cert-manager.md#on-this-platform).

## Verify

These two checks continue the [deployment steps](#deployment-step-by-step) as steps 5 and 6.

5. Check the issuers, Certificates and edge Secret:
   ```bash
   kubectl get clusterissuer
   kubectl get certificate -A
   kubectl get secret platform-edge-tls -n envoy-gateway
   ```
   A healthy cluster shows `READY` as `True` for the four ClusterIssuers (`selfsigned-bootstrap`, `homelab-ca`, `letsencrypt-staging`, `letsencrypt-prod`) and for every Certificate, `platform-edge-tls` among them. The Secret has the type `kubernetes.io/tls`. A Ready Let's Encrypt issuer proves only that its ACME account is registered, not that DNS-01 works.
6. **Browser test**: `https://local.duynh.me` (after `sudo ./scripts/setup-hosts.sh`). On **local Kind** the cert is `homelab-ca`-signed, so expect an untrusted-CA warning until `homelab-ca` is trusted. On macOS it must go in the **System** keychain. The login keychain makes `curl` trust it while Chrome still refuses, because Chrome reads root trust from the System store only:

   ```bash
   kubectl get secret -n cert-manager homelab-ca-secret \
     -o jsonpath='{.data.tls\.crt}' | base64 -d > /tmp/homelab-ca.crt
   sudo security add-trusted-cert -d -r trustRoot \
     -k /Library/Keychains/System.keychain /tmp/homelab-ca.crt
   # undo:
   sudo security delete-certificate -c homelab-ca -t /Library/Keychains/System.keychain
   ```

   Chrome's `--ignore-certificate-errors` and `--ignore-certificate-errors-spki-list`
   flags do **not** work as a substitute (measured 2026-08-25). On **prod (planned)** it would show a green padlock with a Let's Encrypt-issued cert covering `*.duynh.me`.

## Troubleshooting

Validation commands and the DNS-01 symptom table live in the
[cert-manager and trust-manager troubleshooting runbook](../runbooks/secrets/cert-manager-troubleshooting.md).

### Bundle troubleshooting

trust-manager `homelab-ca-bundle` symptoms are in the
[cert-manager and trust-manager troubleshooting runbook](../runbooks/secrets/cert-manager-troubleshooting.md#trust-manager-bundle-troubleshooting).

## Related

### On this site

- [cert-manager with Let's Encrypt and Flux](cert-manager.md): why the setup has this shape.
- [TLS hop inventory](tls-hops.md): which connections carry TLS today.
- [cert-manager and trust-manager troubleshooting runbook](../runbooks/secrets/cert-manager-troubleshooting.md): validation commands and symptom tables.

### External references

- [cert-manager chart on Artifact Hub](https://artifacthub.io/packages/helm/cert-manager/cert-manager)
