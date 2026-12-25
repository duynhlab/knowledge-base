---
type: audit
summary: "The open questions about the database guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the database guides

These are doubts raised while the pages were restructured. Except where a row cites a manifest, nobody has checked them against the platform yet. No page was changed on their account.

## ClickHouse

Page: [clickhouse/README.md](clickhouse/README.md).

| Statement on the page | Doubt |
|---|---|
| Query examples: the error-rate query filters on `StatusCode = 'STATUS_CODE_ERROR'`. | The Grafana page says the verified enum spellings are `Ok`, `Error` and `Unset`. With those spellings the query always returns 0 %. |
| The server image is `clickhouse/clickhouse-server:26.8` (LTS). | The `ClickHouseInstallation` manifest pins `26.11`. |
| Metrics & alerting: 23 alerts are deployed today. | The page's own `yq` command returns 24. |
| `clickhouse-local` depends on `controllers-local` and `secrets-local`. | The Kustomization also depends on `clickhouse-keeper-local` and `storage-local`. The cold-tier table on the same page names `storage-local`. |
| `clickhouse-local` gates on the six operator-created StatefulSets. | The Kustomization lists three. The Keeper ones moved to `clickhouse-keeper-local`, and the Instance row says "all three". |
| Access row: there is no NetworkPolicy on `:9000`. | "Commerce analytics" says `analytics_reader` is fenced by "password plus NetworkPolicy". |
| Engine log tables: one self-cap is 1.80 GiB, another is 1.12 GiB. | These may be values from two dates, but neither is dated. |
| Engine log tables: "Before the last row existed, those five had no expiry" | The last row is now `query_metric_log`, and the row that is meant lists six tables. |
| `text_log` "was the largest `system.*` table", and `trace_log` is "the largest `system.*` table by a wide margin". | Both may be true at different dates. The page does not say which dates. |
| The `_N` paragraph says the drop example below did not match every suffix. | The text below it already covers `_1` and `_2`. |
| Schema owner row: the image volume is credited to ADR-065. | "Deployed schema" credits ADR-077. |
| There are 5 provisioned dashboards. The Grafana page says the same. | The Grafana page also says local-stack "runs our own six boards". Six may count the engine dashboard. |

## ClickHouse in Grafana

Page: [clickhouse/grafana.md](clickhouse/grafana.md).

| Statement on the page | Doubt |
|---|---|
| The datasource plugin is `4.22.0`. The ClickHouse page says the same. | Local-stack and the cluster Grafana manifest install `4.26.0`, and the profiling page names 4.23.3. |
| Both environments write with contrib `0.161.0`. | Local-stack runs `0.167.0`. |
| "its shape still tracks 0.151.0" | This reads as a version pin, while the table says the shape changed at 0.151.0. |

## Explore MergeTree by hand

Page: [clickhouse/playground.md](clickhouse/playground.md).

| Statement on the page | Doubt |
|---|---|
| The recorded output comes from ClickHouse `26.7.16.2`. | That is older than the deployed version. Does the output still look the same? |

## ClickHouse fundamentals

Page: [clickhouse/fundamentals.md](clickhouse/fundamentals.md).

| Statement on the page | Doubt |
|---|---|
| The last row of the table is the platform's own work: "the five tables shipped monthly-partitioned with no TTL". | The row it describes lists six tables, and it is the second-to-last row. The last row is the removed `query_metric_log`. |
| The alignment example takes a monthly partition with a 15-day TTL. | The diagram under it labels the misaligned case "monthly partition, 30d TTL". |
| `trace_log` keeps 7 days, set by the platform. | Another sentence says the Altinity operator gives `trace_log` a 30-day TTL. Both hold only if the platform lowers 30 to 7, and the page does not say so in one place. |
| "without zero-copy, cold bytes exist three times" | This was not compared with the deployed storage policy. |
| "This platform uses skip indexes + one MV instead of projections" | The `clickhouse-ddl` image also creates three materialized views in the `pg_stat_ch` database. "One MV" holds for the `otel` database only. |

## Materialized views

Page: [clickhouse/materialized-views.md](clickhouse/materialized-views.md).

| Statement on the page | Doubt |
|---|---|
| The trace-id view is the one deployed materialized view, and `-State` rollups appear only as a contrast. | `pg_stat_ch.query_stats_5m_mv` and `db_app_user_1m_mv` are deployed views of the rollup kind. Should the page name them? |
| The full DDL link is labelled `images/clickhouse-ddl/sql/`. | Its address points at `images/clickhouse-ddl/`, one folder up. |
| `otel_traces` is sorted `(ServiceName, SpanName, time)`. | `time` is not a column name. The page does not show the real sort key expression. |

## Operating ClickHouse for OpenTelemetry data

Page: [clickhouse/operations.md](clickhouse/operations.md).

| Statement on the page | Doubt |
|---|---|
| "The local-path PVC does not provide a hard 10 GiB quota" | The 10 GiB size is stated nowhere else on the page. Is it the current size? |
| The status command names `clickhouse-local`, `clickhouse-schema-local` and `tracing-local`. | The three Kustomization names were not compared with the platform. |

## ClickHouse parts, merges, partitions, and TTL

Page: [clickhouse/parts-merges-and-ttl.md](clickhouse/parts-merges-and-ttl.md).

| Statement on the page | Doubt |
|---|---|
| Safe practice lab: "Do not use `OPTIMIZE FINAL` on the OTel tables" | Response step 6 allows a targeted `OPTIMIZE TABLE` on one partition and forbids only `FINAL` on a whole table. The two agree, but they are easy to read as a conflict. |

## Schema and queries

Page: [clickhouse/schema-and-queries.md](clickhouse/schema-and-queries.md).

| Statement on the page | Doubt |
|---|---|
| The pruning numbers name ClickHouse 26.7, and another paragraph names 26.9. | The profiling page records 26.10.3.7. Do the numbers still hold on the deployed version? |

## Profiling ClickHouse

Page: [clickhouse/profiling.md](clickhouse/profiling.md).

| Statement on the page | Doubt |
|---|---|
| Nothing on the platform reads `system.trace_log`. | The flame-graph guide and the slow-query runbook read it by hand. The sentence may mean that no deployed component does. |
| Every query in this guide and in its procedures was run on Kind on 2026-10-29. | The recorded run has no row for the `addressToSymbol()` fallback or the `MemorySample` variant, and it says `flamegraph.pl` was not run. |
| "The single `default` user has no memory or time ceiling" | The page also has a table of six users. "Single" may be left over from before the scoped users existed. |
| Splitting the `default` user is tracked in issue #1460. | Is that issue still open? |
| Datasource plugin 4.23.3 has no flame-graph query format. | The cluster installs 4.26.0. The claim needs a check on that version. |

## Draw a ClickHouse flame graph

Page: [clickhouse/profiling-flame-graphs.md](clickhouse/profiling-flame-graphs.md).

| Statement on the page | Doubt |
|---|---|
| "the date filter keeps the scan to today's partition" | The query filters `event_date >= today() - 1`, which admits yesterday's partition as well. |

## Analytics telemetry and operations

Page: [clickhouse/analytics/README.md](clickhouse/analytics/README.md).

| Statement on the page | Doubt |
|---|---|
| Some items "are removed before first deployment", and a prototype may have "already written the histogram". | The page also says `analytics-service` `v0.1.0` is deployed in local-stack and on Kind. The text may predate that. |
| Investigation and recovery, step 5, sends evidence to #1266. | Is that still the right place? |

## PostgreSQL

Page: [postgresql/README.md](postgresql/README.md).

| Statement on the page | Doubt |
|---|---|
| Claims were reviewed at main `d421daf3` on 2026-10-06. The architecture page says the same. | Other pages of the folder carry facts dated 2026-10-15 and 2026-10-16, so the marker is probably stale. |

## Database architecture

Page: [postgresql/architecture.md](postgresql/architecture.md).

| Statement on the page | Doubt |
|---|---|
| Temporal and Keycloak connect directly because their semantics are "outside the pilot". | The page never says which pilot. |

## CloudNativePG

Page: [postgresql/cloudnativepg.md](postgresql/cloudnativepg.md).

| Statement on the page | Doubt |
|---|---|
| `DatabaseRole` covers login role attributes and password Secret reconciliation. | The authorization page says the runtime `DatabaseRole` objects have no `passwordSecret`, because OpenBAO sets the password. The row may predate that change. |

## Database authorization

Page: [postgresql/authorization.md](postgresql/authorization.md).

| Statement on the page | Doubt |
|---|---|
| The guarded edges name `vault_rotator → notification_runtime` only. | The page also says each `vault_rotator` holds `ADMIN` on all runtimes of its cluster (ten static roles). The guard list may be stale. |
| On `platform-db`, OpenBAO connects through `host notification vault_rotator`. | Four `platform-db` runtimes are rotated. Is `notification` the only database that needs the line? |
| The pgroles policies section describes the `user`, `shipping` and `notification` policies of `platform-db`. | pgroles also owns the grants of the six `product-db` databases, and the platform holds a policy folder for that cluster too. The section may be incomplete. |
| Membership options are written as three letters without a label. The evidence page does the same. | Three column orders are in use: `f/f/t` is admin, inherit, set, and `f/t/f` is inherit, set, admin. The reader cannot tell which order applies. |
| The role catalog Job runs every 10 minutes, and its TTL is 1 h. | Neither value was compared with the Job manifest. |
| The bootstrap database: `initdb` creates a neutral `platform` database, and every service database is a `Database` object. | "Connection paths" says `product-db` bootstraps `product`, owned by a role named `product`. The section probably covers `platform-db` only. |

## PostgreSQL backup policy

Page: [postgresql/backup-policy.md](postgresql/backup-policy.md).

| Statement on the page | Doubt |
|---|---|
| The objects table lists the backup folders of `platform-db` and `product-db`. | The page also describes a daily schedule on the DR replica, and that cluster has a backup manifest of its own. Should the table list it? |
| The deployed value is `archive_timeout: 5min`. | It was not compared with the cluster manifests. |

## PostgreSQL security and access

Page: [postgresql/security-and-access.md](postgresql/security-and-access.md).

| Statement on the page | Doubt |
|---|---|
| The state table says one service login still owns its database. | The body says each service database is owned by a `NOLOGIN` `<svc>_owner`, and the runtime login gets CRUD grants only. The table looks stale. |
| The state table says role separation is planned (RFC-0029) and not deployed. | The body of the page and the poolers page describe the three-role split as live. |

## PostgreSQL poolers

Page: [postgresql/poolers.md](postgresql/poolers.md).

| Statement on the page | Doubt |
|---|---|
| The PgDog chart is v0.92 (PgDog v0.1.61), with 3 and 2 replicas. | Pins and counts drift. They were not compared with the HelmRelease. |
| The page spells both "OpenBao" and "OpenBAO". | Which spelling should the domain use? |

## PostgreSQL storage and capacity

Page: [postgresql/storage-and-capacity.md](postgresql/storage-and-capacity.md).

| Statement on the page | Doubt |
|---|---|
| "No new capacity measurement was performed for this documentation review." | This is about a past review. Does it still belong on the page? |

## PostgreSQL RPO and RTO planning

Page: [postgresql/reliability-targets.md](postgresql/reliability-targets.md).

| Statement on the page | Doubt |
|---|---|
| Tier T1 places `keycloak` and `user` on `platform-db`. | The operator comparison lists `auth` on that cluster and no `keycloak`. They may be the same database under an old name. |
| "The August drill records also predate current pins." | This is true only while no newer drill exists. |

## PostgreSQL extensions on CloudNativePG

Page: [postgresql/extensions.md](postgresql/extensions.md).

| Statement on the page | Doubt |
|---|---|
| `pg_stat_statements` totals are "reset on restart". | PostgreSQL keeps them across a clean restart when `pg_stat_statements.save` is on, which is its default. Do the clusters turn it off? |

## Declarative role and database management

Page: [postgresql/declarative-role-management.md](postgresql/declarative-role-management.md).

| Statement on the page | Doubt |
|---|---|
| Password changes propagate within seconds through the `cnpg.io/reload` Secret label. | The page also says runtime roles have no `passwordSecret`, so this may now cover only `db_authz`, `vault_rotator` and `product`. |
| Verify connection isolation: the example logs in as `product`, `cart`, `order` and `payment` with `product-db-<svc>-secret`. | The page now names the logins `<svc>_runtime` and the Secrets `<cluster>-<svc>-runtime-secret`. The example, which the page calls historical, probably no longer runs. |

## PostgreSQL disaster recovery plan

Page: [postgresql/disaster-recovery.md](postgresql/disaster-recovery.md).

| Statement on the page | Doubt |
|---|---|
| Control baseline: the current state of restore drills is "Planned". | "Known gaps and next improvements" records two completed drills, DR-2026-08-A and DR-2026-08-B. |
| RPO/RTO matrix: the `DROP TABLE` row says "Requires drill". | DR-2026-08-A measured a `product-db` point-in-time restore (RTO 2 m 12 s). The matrix may be older than the drills. |
| RPO/RTO matrix: the primary crash row says "Estimated, not drill-recorded here". | DR-2026-08-B recorded a planned switchover, which is not a crash. Should the row mention it? |
| The recorded `kubectl cnpg` is v1.30.0. | Other pages give the operator as 1.30.1. |

## Commerce CDC with PeerDB

Page: [postgresql/cdc/README.md](postgresql/cdc/README.md).

| Statement on the page | Doubt |
|---|---|
| A mirror can retain "at most" 1GB of WAL. | PostgreSQL applies `max_slot_wal_keep_size` at checkpoints, so the retained amount can pass the cap for a while. Drill G7.5 wrote about 1.2 GB. |
| CDC credential rotation: "manual, 90 days, ADR-089". | ADR-089 is cited elsewhere for OpenBAO static roles at 720 h. |

## Operate commerce CDC

Page: [postgresql/cdc/operations.md](postgresql/cdc/operations.md).

| Statement on the page | Doubt |
|---|---|
| Check health: the first check expects every mirror to be `STATUS_RUNNING`. | "Troubleshooting" says never to judge health by mirror status after a primary restart. |
| Add a column or a table: change `configs/cdc/source/publications.yaml`. | The step does not name the command that regenerates that file or `views.sql`. |

## PostgreSQL metrics and monitoring

Page: [postgresql/monitoring/README.md](postgresql/monitoring/README.md).

| Statement on the page | Doubt |
|---|---|
| There are 64 alert rules and 12 custom queries. | Both are counts that drift. Neither was counted again. |
| Several link labels are old paths, such as `../../databases/fundamentals/README.md`. | The links resolve, but the labels name files that do not exist. The custom metrics page has the same problem. |
| "Scrape architecture & rule layout" explains why the scrape works as it does. | This is explanation text inside a hub. Should it move to a page of its own? |

## CNPG built-in metrics

Page: [postgresql/monitoring/builtin-metrics.md](postgresql/monitoring/builtin-metrics.md).

| Statement on the page | Doubt |
|---|---|
| "Two independent built-in sources feed the `cnpg_*` namespace" | The facts table lists sources A, B and C. C uses another prefix, so the sentence may still be right. |
| The facts table lists `platform-db` and `product-db` as the clusters. | The Barman section says "all three clusters". |

## PostgreSQL custom metrics

Page: [postgresql/monitoring/custom-metrics.md](postgresql/monitoring/custom-metrics.md).

| Statement on the page | Doubt |
|---|---|
| The `Cluster` refers to the queries through `spec.monitoring.customQueriesConfigMapList`, and the last `kubectl` command reads that field. | The `instance.yaml` files of both clusters set `customQueriesConfigMap`, which the page's own introduction also names. The command prints nothing. |
| Verification: the search for new custom metrics includes `stat_checkpointer`. | The page says the custom `pg_stat_checkpointer` query was removed on 2026-07-18 and the series is now built in. |
| Backups are covered by `cnpg_collector_last_*_backup_timestamp`. | The built-in metrics page says `barman_cloud_cloudnative_pg_io_*` supersedes those series, and they are no longer populated. |
| The YAML example targets a database named `auth`. | The per-database scope on the page has no `auth`. |

## PostgreSQL query telemetry

Page: [postgresql/monitoring/query-telemetry.md](postgresql/monitoring/query-telemetry.md).

| Statement on the page | Doubt |
|---|---|
| The facts table says the `pg_stat_ch` user has its own settings profile, and the extension is `0.4.0`. | "An INSERT-only writer" says the user keeps the `default` profile and names v0.4.1. The two disagree on the profile and on the version. |
| The check of 2026-10-15 ran on PostgreSQL 18.6. | The internals learning path says 18.1 is deployed (2026-10-01). Its version baseline may be stale. |
| The objects table lists the `instance.yaml` files of two clusters. | Moving the extension image also touches the `product-db-replica` manifest, which carries the same image reference. Should the table list it? |

## Capacity planning signals

Page: [postgresql/monitoring/signals/capacity-planning.md](postgresql/monitoring/signals/capacity-planning.md).

| Statement on the page | Doubt |
|---|---|
| The metrics table names the second `pg_table_size` metric `table_bytes`. | The full name is probably `cnpg_pg_table_size_table_bytes`. |

## PostgreSQL Kubernetes operators compared

Page: [postgresql/reference/operator-comparison.md](postgresql/reference/operator-comparison.md).

| Statement on the page | Doubt |
|---|---|
| The operator image is `1.30.1`, the repository pin. | It was not compared with the manifest. |
| The mapping gives `product-db` as PostgreSQL 18. | The `platform-db` row has no version. |

## Caching with Valkey

Page: [valkey/README.md](valkey/README.md).

| Statement on the page | Doubt |
|---|---|
| Cache stale data: check that `CreateProduct` invalidates the list cache. | The other protected catalog writes may need the same check. |
| `noeviction` is "Not recommended for cache (default)", and the chart is `1.1.0` (Valkey 9.2.1). | Neither was compared with the HelmRelease. |
| The cache hit rate should be above 80 % for read-heavy endpoints. | The figure has no source on the page. |
| Live debugging uses `gateway.duynh.me` and product id 14. | Neither was compared with the seed data or the current edge host. |
| Roadmap gaps lists cross-service invalidation, negative caching and stronger stampede protection as gaps of this page. | RFC-0004 says those items are "now tracked here", in the RFC. Which page owns them? |

## Application caching

Page: [valkey/application-caching.md](valkey/application-caching.md).

| Statement on the page | Doubt |
|---|---|
| Products are effectively immutable after creation, and the service exposes only create and read. | "Protected catalog writes" says the Backoffice updates, publishes, archives and restores products and invalidates their keys. The ownership section looks older. |
| Cache-aside write race: `CreateProduct` invalidates the list cache after the database write. | The invalidation table also lists update, publish, archive, restore and category update. |
