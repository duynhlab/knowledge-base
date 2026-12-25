---
type: diagrams
summary: "Diagrams identify traffic allowed by NetworkPolicy and show which connections use encryption and peer verification."
---

# Security architecture diagrams

Which traffic NetworkPolicy allows, and which hops are encrypted and verified.

[Architecture index](../../platform/architecture/README.md)

## Allowed app-mesh ingress

Which namespace may call which service over :8080 / :9090, caller → callee; the
gateway's twelve allows drawn as one arrow into the fenced frame. Explained in
[`networking/network-policies.md` § Allowed ingress](../network-policies.md#allowed-ingress).

[![Allowed app-to-app ingress between namespaces over :8080 and :9090](app-mesh.svg)](app-mesh.svg)
Source: [`app-mesh.drawio`](app-mesh.drawio) · [PNG](img/app-mesh.png)

## Who may reach the data and identity tier

NetworkPolicy allows by source namespace and port. Explained in
[`security/network-policies.md` § DB-tier allows](../network-policies.md#db-tier-allows).

[![NetworkPolicy allows into the data and identity namespaces by source namespace and port](network-policies.svg)](network-policies.svg)
Source: [`network-policies.drawio`](network-policies.drawio) · [PNG](img/network-policies.png)

## TLS: PKI, edge and east-west

Who issues each certificate, and whether each request, identity and east-west
hop is encrypted and verified (`TLS verified` / `TLS unverified` / `PLAINTEXT` /
`planned`), with the RFC-0020 slices drawn as planned. Explained in
[TLS hop inventory](../tls-hops.md#tls-topology).

[![Certificate issuers and the TLS state of edge, identity and east-west hops](tls-pki-edge.svg)](tls-pki-edge.svg)
Source: [`tls-pki-edge.drawio`](tls-pki-edge.drawio) · [PNG](img/tls-pki-edge.png)

## TLS: data tier

Every database, pooler and store hop with its TLS state, and which CA issues the
server and pooler certificates. Explained in
[TLS hop inventory](../tls-hops.md#tls-topology).

[![TLS state of every database, pooler and store hop](tls-data-tier.svg)](tls-data-tier.svg)
Source: [`tls-data-tier.drawio`](tls-data-tier.drawio) · [PNG](img/tls-data-tier.png)
