---
type: hub
summary: "Choose a store by asking who owns a value, how it is queried and how fresh it must be."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Databases

A customer has paid, but the sales dashboard still shows the old total. Which copy should you trust? Start with the write that changed the order and follow the data into the report.

## Choose a store

1. [PostgreSQL](postgresql/README.md) — follow a transaction from a row update to durable storage and recovery.
2. [ClickHouse](clickhouse/README.md) — study how analytical queries scan events and aggregate order data.
3. [Valkey](valkey/README.md) — explore cache hits, misses and invalidation for product reads.

## Why can two reads disagree?

A transaction can commit in PostgreSQL before [change data capture](postgresql/cdc/README.md) delivers the update to ClickHouse. Check the source row and replication progress for the same time window. The [catalog cache](valkey/application-caching.md) is a separate read path for product data.

## Reference

- [PostgreSQL internals](postgresql/internals/README.md) — glossary, prerequisites and observation safety.
- [PostgreSQL](../runbooks/postgresql/README.md), [ClickHouse](../runbooks/clickhouse/README.md) and [Valkey](../runbooks/valkey/README.md) runbooks — investigate a specific store.
- [Open questions](open-questions.md) — check what still needs verification.
