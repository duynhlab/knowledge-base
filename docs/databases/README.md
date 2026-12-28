---
type: hub
summary: "The platform runs three data stores: PostgreSQL for service data, ClickHouse for telemetry and analytics, and Valkey for the catalog cache."
verified: "2026-12-28 homelab@958176b6"
---

# Databases

Each data store has its own folder. PostgreSQL holds what the services own,
ClickHouse holds telemetry and the commerce analytics copy, and Valkey caches
catalog reads for the product service.

| I want to | Start here |
|-----------|------------|
| Understand the PostgreSQL clusters, pooling and recovery | [PostgreSQL](postgresql/README.md) |
| Learn how PostgreSQL works inside | [PostgreSQL internals](postgresql/internals/README.md) |
| Query logs and traces, or tune the OLAP store | [ClickHouse](clickhouse/README.md) |
| Follow rows from PostgreSQL into ClickHouse | [CDC](postgresql/cdc/README.md) |
| Understand the catalog cache | [Valkey](valkey/README.md) |
| Handle a database alert | [PostgreSQL](../runbooks/postgresql/), [ClickHouse](../runbooks/clickhouse/) and [Valkey](../runbooks/valkey/) runbooks |
| See which statements are still in doubt | [Open questions](open-questions.md) |
