---
type: hub
summary: "Follow a row through storage, visibility, query execution, replication and recovery in fourteen chapters."
verified: "2026-12-29 homelab@3bf76ae5"
---

# PostgreSQL

A payment commits, yet an open report still sees the previous value. What makes a change visible, and what makes it durable? Follow one row from memory to disk, then see how another session reads it and how a replica recovers it.

## Chapters

Start with [Processes and memory](internals/01-processes-and-memory.md) or jump to the question you need. Each chapter includes a read-only exercise under **Observe it**.

- **01–04 · Storage and durability** — follow a [data page](internals/02-storage-pages-and-tuples.md) through the [buffer manager](internals/03-buffer-manager-and-io.md) and see how [WAL](internals/04-wal-and-checkpoints.md) protects a commit.
- **05–07 · Concurrency** — use [snapshots](internals/05-mvcc-and-snapshots.md) to explain two different reads, then distinguish [lock waits](internals/06-locking-and-wait-events.md) from [vacuum](internals/07-vacuum-and-freezing.md).
- **08–11 · Query design** — read a [query plan](internals/08-query-processing.md), compare [indexes](internals/09-indexes-and-access-methods.md), [constraints](internals/10-schema-and-integrity.md) and [partition boundaries](internals/11-partitioning-and-retention.md).
- **12–14 · Recovery and capacity** — trace [replication](internals/12-replication-and-slots.md), [point-in-time recovery](internals/13-backup-and-pitr.md) and [capacity signals](internals/14-monitoring-and-capacity.md).

## Before you start

Review the [glossary](internals/README.md#shared-glossary) and [observation safety](internals/README.md#observation-safety). Record the server version and observation time before comparing your results with the examples.

## Reference

- [Cluster design](cluster-guide.md#cluster-design) and [inventory](cluster-guide.md#database-inventory) — find the operator, pooler and data paths.
- [Recovery procedures](cluster-guide.md#operate-and-recover) — select a runbook for the failure.
- [Design history](cluster-guide.md#reference-and-history) and [upstream manuals](cluster-guide.md#references) — check the version and scope of an example.
