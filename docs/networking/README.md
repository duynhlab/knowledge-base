---
type: hub
summary: "How traffic reaches and moves inside the platform: the Envoy Gateway edge, NetworkPolicy between workloads, TLS certificates and name resolution."
verified: ""
---

# Networking

North-south traffic enters through Envoy Gateway and the Gateway API.
East-west traffic between workloads is allowed by NetworkPolicy, one namespace
at a time. cert-manager issues the certificates both paths present.

| I want to | Start here |
|-----------|------------|
| Expose a route or attach an edge policy | [Envoy Gateway](envoy-gateway.md) |
| Allow or debug traffic between workloads | [NetworkPolicies](network-policies.md) |
| Issue or trace a certificate | [cert-manager](cert-manager.md) |
| Read about internal DNS on GKE | [GKE internal DNS](gke-internal-dns.md) |
| See the mesh, policy and TLS diagrams | [Networking diagrams](diagrams/README.md) |
| Handle an edge alert | [Envoy Gateway runbooks](../runbooks/envoy-gateway/) |
| Verify a route or policy change | [Edge operations](envoy-gateway-operations.md) |
| Configure certificate issuance and trust | [Certificate setup](cert-manager-setup.md) |
| Look up TLS on a connection | [TLS hop inventory](tls-hops.md) |
| See which statements are still in doubt | [Open questions](open-questions.md) |
