---
type: reference
summary: "Compare the admission checks with the network rules that govern traffic after a Pod starts."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Admission and network controls

Use this map to separate a rejected workload from a runtime connection failure. The inventory is a snapshot of the Kind example. Check the linked catalog and manifests for current policy modes.

## Quick facts

| | |
|---|---|
| Admission engine | Kyverno (chart `3.10.0`, engine v1.20.0, single-replica controllers on Kind) |
| Policies | 16 deployed: 14 validating (Audit, except `disallow-default-namespace`, which denies), 1 generating and 1 deleting. 1 more is disabled and 3 are planned — [catalog](policy-catalog.md) |
| PSS | baseline Audit cluster-wide (ten CEL ValidatingPolicies under `cluster-policies/pss-baseline/`, ADR-078); `pss-restricted-apps` **disabled 2026-08-17** — [limits](policy-catalog.md#limits) |
| Exceptions | none active (the last two were removed as inert on 2026-09-30, ADR-078 step 3); owner + expiry mandatory, accepted only from ns `kyverno` — [registry](policy-exceptions.md) |
| Segmentation | 16 committed NetworkPolicies (13 namespaces) + floci fence + Kyverno-generated `deny-all-ingress` per app namespace (its only owner) — [caller matrix](../networking/network-policies.md) |
| Verification | `make validate` · `scripts/edge-isolation-sweep.sh` · `scripts/db-isolation-sweep.sh` |

## The two planes

```mermaid
flowchart LR
    subgraph admission ["Admission plane (create/update time)"]
        api["kube-apiserver"]:::platform
        kyverno["Kyverno webhooks<br/>validate · generate · cleanup"]:::platform
        exc["PolicyExceptions<br/>(ns kyverno only)"]:::data
        api --> kyverno
        exc -.->|"waives"| kyverno
    end

    subgraph network ["Network plane (runtime)"]
        deny["deny-all-ingress<br/>(generated per app ns)"]:::platform
        allow["allow-* policies<br/>(committed, per namespace)"]:::data
        traffic["Pod-to-pod traffic"]:::service
        deny --> traffic
        allow --> traffic
    end

    kyverno -->|"generates deny-all"| deny

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
```

## References

- [What a manifest must satisfy](policy-catalog.md#what-a-manifest-must-satisfy) — the contract for every manifest
- [docs/security/kyverno.md](kyverno.md) — controller deployment, operations and rollout order
- [docs/services/communication.md § edge exposure](../services/communication.md) — audience doctrine the fences implement
- [docs/security/keycloak.md](keycloak.md) — the identity provider: its NetworkPolicy, exposed login surface, and credential handling
- [docs/services/identity.md](../services/identity.md) — where a token is verified, and why the edge is not authoritative

## Related

Return to the [Security & identity overview](README.md).
