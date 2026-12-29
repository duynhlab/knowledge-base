---
type: hub
summary: "Trace a connection across the gateway, network policies and TLS boundaries."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Networking

The Pod is ready. Why can’t the browser reach it? Trace one request from the gateway to the Pod and identify where routing, policy or certificate checks can stop it.

## Chapters

1. [Traffic at the edge](envoy-gateway.md) — Match a hostname and path to the intended backend.
2. [Network boundaries](network-policies.md) — Check whether the caller can reach the destination port.
3. [Where TLS terminates](tls-hops.md) — Identify which peer presents a certificate on each hop.
4. [Certificate lifecycle](cert-manager.md) — Trace issuance, renewal and the trust chain.

## Where should you look first?

If the browser rejects the certificate before sending HTTP, inspect the hostname and certificate chain at the edge. If the gateway accepts the request but the backend sees nothing, follow the route to the Service and check its endpoints and ingress policy.

## Reference

- [Network diagrams](diagrams/README.md) — follow a connection across namespaces.
- [In-cluster hostnames](../services/communication.md#hostnames) and [GKE DNS](gke-internal-dns.md) — distinguish the Kind example from the GKE reference.
- [Gateway runbooks](../runbooks/envoy-gateway/README.md) and [open questions](open-questions.md) — check known failures and remaining assumptions.

## Hands-on labs

1. [Set up cert-manager](cert-manager-setup.md) — Trace a certificate request through issuance.
2. [Operate Envoy Gateway](envoy-gateway-operations.md) — Verify the route and policy with a test request.
