---
type: audit
summary: "The open questions about the database guides: what the repositories cannot settle, and what would settle it."
verified: ""
---

# Open questions about the database guides

The guides were checked against the platform repository on 2026-12-28. These are the statements that check could not settle: each needs a run on a live cluster or a decision by the owner. The chapters under `clickhouse/internals/` and `postgresql/internals/` were not part of the check.

## ClickHouse

Page: [clickhouse/README.md](clickhouse/README.md).

| Statement on the page | Doubt |
|---|---|
| Retention & compression: `otel_traces` compresses 10.5× and `otel_logs` 8× on local-stack. | The measurement has no date and no server version, and the playground records 12.8× and 17.6× on Kind on 2026-09-29. Run the page's `system.parts` query on 26.11 and date the result. |

## ClickHouse in Grafana

Page: [clickhouse/grafana.md](clickhouse/grafana.md).

| Statement on the page | Doubt |
|---|---|
| The design decisions of the standard suite are "all verified against live data". | No date or environment is given. The spellings match the exporter source, but "exactly one root span per trace" and the lowercase severities need a query on Kind. |

## Explore MergeTree by hand

Page: [clickhouse/playground.md](clickhouse/playground.md).

| Statement on the page | Doubt |
|---|---|
| The recorded output comes from ClickHouse `26.7.16.2`. | It is dated, but the deployed server is 26.11. Repeat the steps on Kind and compare the output, above all the pruning table. |

## ClickHouse fundamentals

Page: [clickhouse/fundamentals.md](clickhouse/fundamentals.md).

| Statement on the page | Doubt |
|---|---|
| Compression on local-stack is about 10.5× for traces and 8× for logs. | Same undated measurement as on the ClickHouse page. One dated run settles both. |

## Schema and queries

Page: [clickhouse/schema-and-queries.md](clickhouse/schema-and-queries.md).

| Statement on the page | Doubt |
|---|---|
| A bare `Timestamp` range reads 17/27 and 423/423 granules; with the key bounds it reads 5/27 and 6/423. | Dated, measured on 26.7. Run the same `EXPLAIN indexes = 1` on 26.11 to learn whether the key bounds are still needed. |

## Profiling ClickHouse

Page: [clickhouse/profiling.md](clickhouse/profiling.md).

| Statement on the page | Doubt |
|---|---|
| `clusterAllReplicas()` fails with `AUTHENTICATION_FAILED` for `default`. | Observed on 26.10.3.7 on 2026-10-29. Run it once on the deployed 26.11. |

## Analytics telemetry and operations

Page: [clickhouse/analytics/README.md](clickhouse/analytics/README.md).

| Statement on the page | Doubt |
|---|---|
| Linux qualification lists seven steps to run before a tag. | The service is released. The owner decides whether this list still applies or whether audit rows A25, C22, C23 and K5.11 replace it. |
| The dashboard in this directory is "still a candidate". | No manifest or local-stack file provisions it. The owner decides whether to provision it or drop it. |

## PostgreSQL metrics and monitoring

Page: [postgresql/monitoring/README.md](postgresql/monitoring/README.md).

| Statement on the page | Doubt |
|---|---|
| "Scrape architecture & rule layout" explains why the scrape works as it does. | This is explanation text inside a hub. An owner decision settles it: keep it here, or move it to a page of its own. |
