---
type: hub
summary: "The operations index links alert investigations by component and includes a Linux Kind telemetry checklist."
---

# Operational runbooks

For a planned Linux verification session, use the [telemetry Kind checklist](observability/telemetry-kind-verification.md). Incident runbooks below serve a different task: diagnosing and recovering an alert.

Runbooks for investigating, troubleshooting, and resolving incidents in the observability stack.
One folder per alert domain, one file per alert name; every alert that has a
runbook links it via its `runbook_url` annotation.

## Runbook Index

| Runbook | Purpose | When to Use |
|---------|---------|-------------|
| [Services runbooks](services/README.md) | Per-alert investigation (50 files) + cross-signal workflows, threshold tuning | On-call, when an application alert fires |
| [Envoy Gateway runbooks](envoy-gateway/README.md) | Per-alert investigation for the edge (13 files covering 16 `Edge*` / `EnvoyGateway*` alerts) | On-call, when an edge alert fires |
| [PostgreSQL runbooks](postgresql/README.md) | Deployed-rule and manual-workflow index, plus the [plan-regression investigation workflow](postgresql/plan-regression-investigation.md) | On-call, when a PostgreSQL/CNPG alert fires — or a query got slower and you need the plan it ran at the time |
| [Kubernetes runbooks](kubernetes/README.md) | Per-alert investigation for pods, workloads, storage, nodes, API server, network (29 files) | On-call, when a Kubernetes infra alert fires |
| [Valkey runbooks](valkey/README.md) | Per-alert investigation for the cache (7 files) | On-call, when a Valkey alert fires |
| [ClickHouse runbooks](clickhouse/README.md) | Per-alert investigation for the OTel OLAP store plus TTL, merge-memory, `_N` leftover and [slow-query flame graph](clickhouse/slow-query-flame-graph.md) workflows | On-call, when a `ClickHouse*` alert fires — or a table is past its TTL window, or a query is slow |
| [Kyverno runbooks](kyverno/README.md) | Per-alert investigation for the admission webhook (4 files) | On-call, when a Kyverno alert fires |
| [Temporal runbooks](temporal/README.md) | Per-alert investigation for the server, the versioned workers and the KEDA scaler that sizes them (9 files covering 10 rules) | On-call, when a Temporal alert fires |
| [KEDA runbooks](keda/README.md) | Per-alert investigation for the autoscaler's own health — operator scrape, external-metrics adapter scrape, scaler and ScaledObject errors (4 files) | On-call, when a `Keda*` alert fires |
| [Keycloak runbooks](keycloak/README.md) | Per-alert investigation for the identity provider | On-call, when a Keycloak alert fires |
| [Logging troubleshooting](../observability/logging/vector.md#troubleshooting) | Missing/blank Kubernetes logs (Vector → VictoriaLogs → Grafana) | On-call, when logs are missing in Grafana |
| [GitOps runbooks](gitops/README.md) | Flux and cert-manager | Delivery stalls or certificates fail to renew |
| [Observability runbooks](observability/README.md) | Telemetry health checks | A collector or monitoring component stops reporting |
| [VictoriaMetrics runbooks](victoriametrics/README.md) | Metrics ingestion, rules and storage | Metrics are delayed, dropped or cannot be queried |
| [Secrets runbooks](secrets/README.md) | Secret delivery | A secret cannot be synced |

## Runbook placement

Runbooks live under `docs/runbooks/<domain>/`. Start at the domain index or search by alert name. See the [alert catalog](../observability/alerting/alert-catalog.md) for rule details.

## Runbook Structure

Every per-alert runbook follows [`_TEMPLATE.md`](../_templates/runbook.md) — the one
canonical template for all domain folders:

1. **Frontmatter** — severity, category, source manifest, metrics, status, dashboard
2. **Meaning** — what fires and when
3. **Impact** — operational consequence
4. **Diagnosis** — PromQL, Grafana, kubectl/logs, VictoriaLogs/traces
5. **Mitigation** — resolution actions, cheapest first
6. **Escalation** — page-vs-ticket call and what not to do

Domain-specific rows and diagnosis dialects live in each folder README's
"Domain specifics" section, never in a forked template.

## Related Documentation

- [homelab-troubleshooting skill](repo:homelab/.agents/skills/homelab-troubleshooting/SKILL.md) — how agents route an alert to these runbooks and diagnose read-only first
- [Alert lifecycle and runbook engineering](../observability/alerting/alert-lifecycle-and-runbooks.md) — signal and runbook validation contract
- [Alerting Strategy](../observability/alerting/README.md) -- 2-layer alerting architecture
- [SLO System](../reliability/slo/README.md) -- SLO definitions and burn-rate alerts
- [Grafana Datasources](../observability/grafana/datasources.md) -- how to view rules in Grafana UI
- [PostgreSQL metrics hub](../databases/postgresql/monitoring/README.md) — custom queries, workflows, learning path
