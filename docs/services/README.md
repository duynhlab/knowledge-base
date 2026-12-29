---
type: hub
summary: "Follow a request across HTTP and gRPC and find the service that owns each decision."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Services & APIs

A product page says an item is available, but checkout cannot reserve it. Which service can explain the mismatch? Trace the request across the catalog, checkout and inventory boundaries.

## Chapters

1. [Service communication](communication.md) — Map a browser request to its downstream HTTP and gRPC calls.
2. [Service identity](identity.md) — Find where a token is checked and how the caller is identified.
3. [Graceful shutdown](graceful-shutdown.md) — Follow an in-flight request when a worker or API stops.
4. [Shared packages](pkg.md) — Identify which behavior comes from a common Go library.

## Who owns the answer?

[Product](api/product.md) assembles the catalog view. [Checkout](api/checkout.md) coordinates the purchase. [Inventory](api/inventory.md) owns stock and reservations. Start with the operation that failed, then check its contract for the inputs, response and retry rules.

## Reference

### Service contracts

Use the [contract directory](contracts.md#service-contracts) for endpoints, service owners and [deployment status](contracts.md#platform-rollup). Compare the [service catalog](catalog.md) with the [runtime call graph](communication.md#current-east-west-call-graph).

### Find a shared contract

Look up [telemetry and shared conventions](contracts.md#find-a-shared-contract), the [frontend](frontend/README.md), [package releases](pkg-releases.md) or [workflow ownership](../workflows/registry.md).

### Document ownership

Check the [ownership rules](contracts.md#document-ownership) before changing a contract. Use the [review checklist](contracts.md#updating-this-area) when behavior and documentation disagree.
