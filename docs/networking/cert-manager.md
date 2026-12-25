---
type: explanation
summary: "Flux configures issuers for the internal CA and the planned public wildcard certificate."
verified: ""
---

# cert-manager with Let's Encrypt and Flux

This page explains how cert-manager issues the platform's certificates and how trust-manager distributes the internal CA. It is for anyone who needs to know which issuer signs a certificate and who trusts it. It leaves out the manifests and procedures, which are in [Configure platform certificates](cert-manager-setup.md), and the state of each connection, which is in the [TLS hop inventory](tls-hops.md).

## How it works

Flux wires cert-manager into the platform with **two ClusterIssuer families** (internal `homelab-ca` + public `letsencrypt-{staging,prod}`), a **single `platform-edge-tls` wildcard cert** and **trust-manager** distributing the homelab CA bundle. On prod the wildcard is issued via **Cloudflare DNS-01**. That is **planned**: no production cluster deploys cert-manager or the edge yet. The local Kind overlay patches the certificate to the self-signed **`homelab-ca`** instead.

```mermaid
flowchart LR
  subgraph flux[Flux]
    HR[HelmRelease<br/>cert-manager + trust-manager]
    K[Kustomization<br/>cert-manager-local]
  end
  subgraph eso[OpenBAO + ESO]
    Bao[(OpenBAO<br/>secret/local/infra/cloudflare/api-token)]
    ES[ExternalSecret<br/>cloudflare-api-token]
    Sec[Secret<br/>cloudflare-api-token]
  end
  subgraph cm[cert-manager + trust-manager]
    SS[ClusterIssuer<br/>selfsigned-bootstrap]
    CA[Certificate<br/>homelab-ca]
    HCA[ClusterIssuer<br/>homelab-ca]
    LES[ClusterIssuer<br/>letsencrypt-staging]
    LEP[ClusterIssuer<br/>letsencrypt-prod]
    EdgeCert[Certificate<br/>envoy-gateway/platform-edge-tls<br/>SANs: duynh.me, *.duynh.me]
    CACOPY[ConfigMap<br/>homelab-ca-source<br/>committed PEM]
    Bundle[Bundle<br/>homelab-ca-bundle]
    OUT[ConfigMap<br/>homelab-ca-bundle<br/>across labeled namespaces]
    DBC[Certificates<br/>PostgreSQL server + pooler TLS<br/>*-db-ca-trust per client ns · ADR-089]
  end
  HR --> cm
  K --> SS --> CA --> HCA
  Bao --> ES --> Sec --> LES & LEP
  LEP -->|prod| EdgeCert
  HCA -->|local Kind overlay patch| EdgeCert
  HCA --> DBC
  CA -. one-time export .-> CACOPY --> Bundle --> OUT
  LE[Let's Encrypt ACME] <-->|DNS-01 TXT on duynh.me zone| LEP
  LE <-->|staging| LES
  CF[Cloudflare API] <--> LEP & LES
```

**Two coexisting PKIs:**

| PKI | Issuer chain | Used by | Trusted by |
|---|---|---|---|
| Internal | `selfsigned-bootstrap` → `homelab-ca` Certificate → `homelab-ca` ClusterIssuer | The PostgreSQL server and pooler certificates and the per-namespace `*-db-ca-trust` anchors (ADR-089), future internal mTLS (RFC-0020, planned), the two live-CA trust anchors (`openbao-idp-trust`, `flux-web-idp-trust`), **and `platform-edge-tls` on local Kind** (via the overlay patch; reconciled with the RFC-0024 bring-up) | Workloads that mount `homelab-ca-bundle` (trust-manager) |
| Public | `letsencrypt-staging` / `letsencrypt-prod` (DNS-01 via Cloudflare) | `platform-edge-tls` (browser-facing wildcard) **on prod (planned, not deployed)** | Browsers (Mozilla bundle covers LE roots) |

**Local vs prod:** on the local Kind cluster the `platform-edge-tls` wildcard is issued by the internal `homelab-ca` (Kind has no real `duynh.me` DNS zone / Cloudflare token, so LE DNS-01 can't complete; a browser warning is expected unless `homelab-ca` is trusted). On prod it would be Let's Encrypt via Cloudflare DNS-01. That is **planned**: `kubernetes/clusters/production/` declares no cert-manager or edge Kustomization yet. Webhook serving certs do not come from `homelab-ca` either: each chart (cert-manager, Kyverno, Temporal Worker Controller, Barman plugin) runs its own self-signed Issuer. The switch is a `spec.patches` override in `clusters/local/envoy-gateway-config.yaml` (not `cert-manager-config.yaml`: the edge Certificate lives in the `envoy-gateway` Kustomization, not the `cert-manager` one); prod has no such patch. The patch reconciled on Kind with the RFC-0024 bring-up (#791) and has since passed the end-to-end Kind gate ([Kind audit history](../reliability/kind-e2e-audit.md#kind-audit-history)).

## Platform edge Certificate

Envoy Gateway terminates TLS centrally, at the `platform` Gateway's `https`
listener. There is **one** Certificate, `envoy-gateway/platform-edge-tls`,
covering the apex and wildcard (`duynh.me`, `*.duynh.me`); every browser-facing
host (`local.duynh.me`, `gateway.duynh.me`, …) is covered by the `*.duynh.me`
wildcard, not listed as an explicit SAN. Per-service Certificates are not used;
HTTPRoutes do not carry any TLS configuration because the Gateway listener
references the Secret directly via `certificateRefs`. The manifest and its
local overlay are in [Configure the wildcard certificate](cert-manager-setup.md#configure-the-wildcard-certificate).

**No redundant SANs.** Do not add an explicit SAN that is already covered by the wildcard (e.g. `local.duynh.me`): ACME (RFC 8555 §7.1.3) rejects a SAN redundant with a wildcard in the same request (Let's Encrypt returns `400 malformed`).

## Gateway API TLS termination (no per-route TLS)

Envoy Gateway is the only edge control plane. TLS terminates once, on the
`platform` Gateway's `https` listener,
via `certificateRefs` pointing at the `platform-edge-tls` Secret. HTTPRoute
objects carry **no** TLS block and **no** `cert-manager.io/cluster-issuer`
annotation. A route only declares `hostnames` and path matches; the listener
it attaches to is what decides encryption.

Plaintext (`:80`) is handled the canonical Gateway API way: a single `http`
listener whose only route is a `RequestRedirect` filter (301 to `https`), so no
app route can ever be reached over plaintext.

For the full edge setup (resource model, routing, JWT policy, telemetry,
operations) see [`docs/networking/envoy-gateway.md`](envoy-gateway.md).

## Trust distribution with trust-manager

cert-manager creates `homelab-ca-secret` only in the `cert-manager` namespace.
Workloads in other namespaces that need to **verify** TLS connections signed by
the homelab CA (load-test runners against the edge on local Kind, Vector
pushing to an HTTPS sink, future private endpoints) would otherwise resort to
`InsecureSkipVerify=true` or hand-copied CA files. trust-manager solves this: a
cluster-scoped `Bundle` synced as a per-namespace ConfigMap.

Why trust-manager over reflector / kubernetes-replicator:

- **CA-only, no private keys**: the `Bundle` API never touches `tls.key`, so you
  cannot accidentally fan a private key out across namespaces.
- **Combine sources**: one Bundle merges Mozilla CAs (`useDefaultCAs: true`) +
  the homelab CA into a single `ca-bundle.pem` per workload.
- **Same upstream as cert-manager**: identical release cadence, GitOps flow,
  Helm chart, security review.
- **Output formats**: PEM by default; JKS / PKCS#12 exist but stay disabled
  here (Go uses PEM only).

Client-trust implications of the two PKIs (see [issuer chains](#how-it-works)): a pod calling the edge
on **prod (planned)** would not need the bundle: the cert is Let's Encrypt and Mozilla
roots already cover it. On **local Kind** the edge cert is `homelab-ca`-issued,
so an in-cluster client verifying it does need the bundle. Opt a
namespace in only when it consumes a **homelab-CA-signed** endpoint; adding a
browser-facing host means adding a SAN to `platform-edge-tls` (see [platform edge Certificate](#platform-edge-certificate)), never
issuing a separate homelab-ca leaf for the same SNI.

### Bundle architecture

```mermaid
flowchart LR
  subgraph cm["cert-manager namespace (trust namespace)"]
    Issuer[ClusterIssuer<br/>homelab-ca]
    CA[Certificate<br/>homelab-ca]
    Secret[Secret<br/>homelab-ca-secret<br/>tls.crt + tls.key]
    Copy[ConfigMap<br/>homelab-ca-source<br/>ca.crt only<br/>committed to git]
    Bundle[Bundle<br/>homelab-ca-bundle<br/>cluster-scoped]
    Default[useDefaultCAs<br/>Mozilla via Debian Trixie<br/>chart default package]
  end

  subgraph workloads["Labeled namespaces"]
    direction TB
    NS1[ConfigMap<br/>homelab-ca-bundle<br/>ns: monitoring]
    NS2[...]
  end

  Issuer --> CA
  CA --> Secret
  Secret -. one-time export .-> Copy
  Copy --> Bundle
  Default --> Bundle
  Bundle -->|namespaceSelector<br/>needs-trust=true| NS1
  Bundle -->|namespaceSelector| NS2
```

**Why the static `homelab-ca-source` ConfigMap?** trust-manager could read
`homelab-ca-secret` directly. The platform uses a static copy because [CA rotation](cert-manager-setup.md#ca-rotation)
requires a window where both old and new CA are trusted, so the Bundle reads a
git-committed PEM the platform controls, not a Secret cert-manager could
rotate underneath us.

## On this platform

**Cluster status:** the `envoy-gateway-config-local` Kustomization that owns
this Certificate **has reconciled on Kind** during the RFC-0024 bring-up
(#791; see the status table in
[`docs/networking/envoy-gateway.md`](envoy-gateway.md)) and has since
passed the end-to-end Kind gate (see
[`kind-e2e-audit.md` § Kind audit history](../reliability/kind-e2e-audit.md#kind-audit-history)). The ClusterIssuers,
`homelab-ca` Certificate, and trust-manager Bundle described on this page are live.
[Platform edge Certificate](#platform-edge-certificate) and steps 3–6 of the [deployment procedure](cert-manager-setup.md#deployment-step-by-step) describe the edge Certificate's behavior.

**ACME solver:** **DNS-01 via Cloudflare** is the only solver in use. The Kind cluster does not need to be reachable from the internet: only Cloudflare API access (publish a TXT on the `duynh.me` zone) is required. HTTP-01 is intentionally not configured (it would require a public LB).

**Compatibility:** Flux **Kustomization** `kustomize.toolkit.fluxcd.io/v1`, **HelmRelease** `helm.toolkit.fluxcd.io/v2`, **GitOps** best practices (declarative sources, `dependsOn`, prune).

| Object | File |
|---|---|
| Jetstack `HelmRepository` | [`kubernetes/clusters/local/sources/helm/jetstack.yaml`](repo:homelab/kubernetes/clusters/local/sources/helm/jetstack.yaml) |
| cert-manager `HelmRelease` | [`kubernetes/infra/controllers/cert-manager/helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/cert-manager/helmrelease.yaml) |
| trust-manager `HelmRelease` | [`kubernetes/infra/controllers/cert-manager/trust-manager-helmrelease.yaml`](repo:homelab/kubernetes/infra/controllers/cert-manager/trust-manager-helmrelease.yaml) |
| ClusterIssuers (selfsigned + homelab-ca + LE) | [`kubernetes/infra/configs/cert-manager/clusterissuers.yaml`](repo:homelab/kubernetes/infra/configs/cert-manager/clusterissuers.yaml) |
| Platform edge Certificate | [`kubernetes/infra/configs/envoy-gateway/certificate.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/certificate.yaml) |
| trust-manager Bundle | [`kubernetes/infra/configs/cert-manager/bundles.yaml`](repo:homelab/kubernetes/infra/configs/cert-manager/bundles.yaml) |
| Committed CA PEM (Bundle source) | [`kubernetes/infra/configs/cert-manager/ca-source/homelab-ca.crt`](repo:homelab/kubernetes/infra/configs/cert-manager/ca-source/homelab-ca.crt) |
| Static CA copy source dir | [`kubernetes/infra/configs/cert-manager/ca-source/`](repo:homelab/kubernetes/infra/configs/cert-manager/ca-source/) |
| Cloudflare API token ExternalSecret | [`kubernetes/infra/configs/secrets/cluster-external-secrets/cloudflare.yaml`](repo:homelab/kubernetes/infra/configs/secrets/cluster-external-secrets/cloudflare.yaml) |
| Flux `Kustomization` (configs) | [`kubernetes/clusters/local/cert-manager-config.yaml`](repo:homelab/kubernetes/clusters/local/cert-manager-config.yaml) |
| Flux `Kustomization` (edge configs, carries the local issuer patch) | [`kubernetes/clusters/local/envoy-gateway-config.yaml`](repo:homelab/kubernetes/clusters/local/envoy-gateway-config.yaml) |
| `platform` Gateway (`https` listener) | [`kubernetes/infra/configs/envoy-gateway/gateway.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/gateway.yaml) |

## Limits

| Item | Limit |
|---|---|
| Production issuance | Planned. No production cluster deploys cert-manager or the edge yet |
| ACME solver | DNS-01 via Cloudflare only. HTTP-01 is not configured |
| Edge certificate on local Kind | Signed by `homelab-ca`, so a browser warns until `homelab-ca` is trusted |
| Committed CA copy | Stale after every `make down && make up` until the [re-export](cert-manager-setup.md#bootstrap-fresh-cluster) runs |
| Trust bundle | Only `monitoring` is labeled, and no workload mounts the bundle yet |

## Related

### On this site

- [Configure platform certificates](cert-manager-setup.md): the manifests, the deployment steps and the trust bundle tasks.
- [TLS hop inventory](tls-hops.md): which connections carry TLS today.
- [Envoy Gateway](envoy-gateway.md): the edge that serves the wildcard certificate.
- [cert-manager and trust-manager troubleshooting runbook](../runbooks/secrets/cert-manager-troubleshooting.md): validation commands and symptom tables.

### External references

- [cert-manager, Installation (Helm)](https://cert-manager.io/docs/installation/helm/)
- [Flux, HelmRelease](https://fluxcd.io/flux/components/helm/helmreleases/)
- [Let's Encrypt, Staging](https://letsencrypt.org/docs/staging-environment/)
- [trust-manager docs](https://cert-manager.io/docs/trust/trust-manager/) · [API reference](https://cert-manager.io/docs/trust/trust-manager/api-reference/) (`trust.cert-manager.io/v1alpha1`)
- [trust-manager, Preparing for Production](https://cert-manager.io/docs/trust/trust-manager/#preparing-for-production), why the static CA copy beats reading the Secret directly
