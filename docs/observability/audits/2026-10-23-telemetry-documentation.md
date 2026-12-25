---
type: audit
summary: "The October documentation review checks application telemetry contracts against observability and environment instructions."
---

# Telemetry documentation review

**Date:** 2026-10-23. **Scope:** application telemetry contracts, the observability
area, and related Compose/Kind verification entry points. This record separates
editorial/source review from runtime evidence. No cluster or release gate was
run as part of the documentation work.

## Ownership and reader model

| Document family | Reader's question | Owns | Evidence source |
|---|---|---|---|
| API contract and pillars | What must my service do? | Normative instrumentation behavior | Shared modules, service code, accepted design records |
| Implementation guide | How do I wire and test it? | Task sequence and excerpts; links to rules | Consumed Go APIs and behavioral audit |
| Fundamentals | How do signals and context fit together? | Concepts, then current request example, then history | Current topology plus labelled design history |
| Platform/backend guides | Where does data go and how is it operated? | Deployment, routing and operational constraints | Active manifests and pinned artifacts |
| Runbooks | What do I inspect, restore and verify? | Alert-specific procedure | Rule expression, component config, dated runtime evidence if available |
| Audits and archived references | What was observed at that revision? | Historical evidence | Recorded revision/date/environment; not current compliance |

The implementation guide is non-normative. Existing signal schemas, env tables,
privacy rules and release requirements keep their current owners. No finding
from the code audit was closed merely because its documentation was clarified.

## Evidence and remaining work

- The dashboard reference was rebuilt from OCI `v0.7.0`, source
  `fb6ebf8e72c740f2aa0913e4f60dd2e4ce4c92fb`, digest
  `sha256:2a97ec2e797f23fb8d2c00719244df0aea81c3a33a987df18b9cedcdabe6f2e7`.
  It has 41 panel elements and seven rows. The Compose twin was not certified.
- `OtelMetricsPipelineExportFailures`' manifest annotation still says five
  minutes and points/second despite a 15-minute increase and `for: 0m`.
  Correct that annotation in a manifest change; the runbook now states the
  actual expression. This docs change deliberately does not edit manifests.
- Existing broad runbook catalogs have uneven validation/recovery metadata.
  The inventory below exposes structural gaps; it is not a claim that every
  infrastructure incident procedure was semantically revalidated. Collector,
  export failure, Pyroscope and vmagent queue-loss procedures received focused
  content review. Domain-specific fault drills remain the Linux operator's work.
- Historical audit dates and migration evidence remain unchanged. Old panel
  material is retained in the labelled historical reference, outside the
  current dashboard lookup path.

## Verification of this documentation change

Checked on 2026-10-23 in the homelab worktree:

| Check | Result | Scope / limit |
|---|---|---|
| `make validate` | Pass | Repository validation, not runtime config acceptance |
| `git diff --check` | Pass | Changed files |
| Relative links, local heading anchors and fences | Pass in changed/new docs | Historical CHANGELOG links/fences remain untouched; released content compared byte-for-byte |
| Mermaid render | 97/97 pass | All diagrams in observability plus the reviewed API guides; changed topology/request images visually inspected |
| Go excerpt compilation | Pass | Bootstrap, middleware, manual span and shutdown excerpts compiled together in a disposable user-service copy against consumed dependencies; no runtime assertion |
| Dashboard artifact inspection | Pass | OCI digest and generated V2 layout checked; no live Grafana queries |
| Linux Kind / Compose | Not run | Checklist is a handoff, not evidence that the environment passed |

## Publication checks on 2026-10-26

The documentation branch was rebased onto main `a75bf42e957026c575630f0bd391b94245453998`.
The 2026-10-23 audit evidence above is unchanged. Main now pins dashboard artifact
`v0.8.0`; its extracted spec adds pool connection-failure and eviction panels
(43 elements, seven rows). The current dashboard reference was updated from
that artifact, with its digest, without claiming live query validation.

On macOS, the new main validator invokes `paste -sd ' '` without a file, which
BSD paste rejects. Validation is rerun with a temporary wrapper supplying `-`
for that exact invocation; repository scripts are unchanged. Linux CI runs the
repository's unmodified command. This is an environment workaround, not a
runtime telemetry check.

## Per-document review inventory

This is a structural inventory, not a compliance score. “Focused edit” denotes
source-backed editorial review in this change; “structure only” means links,
fences/headings and diagrams were checked, not every command's runtime behavior.
The reader/owner column follows the family table above. Missing runbook sections
are follow-up review candidates, not a request to add empty boilerplate.

| Document | Reader / owner | Review depth | Structural follow-up |
|---|---|---|---|
| [docs/observability/README.md](../README.md) | Platform/backend | Focused edit | — |
| [docs/observability/alerting/README.md](../alerting/README.md) | Platform/backend | Structure only | — |
| [docs/observability/alerting/alert-catalog.md](../alerting/alert-catalog.md) | Platform/backend | Structure only | — |
| [docs/observability/alerting/alert-lifecycle-and-runbooks.md](../alerting/alert-lifecycle-and-runbooks.md) | Platform/backend | Structure only | — |
| [docs/observability/alerting/dashboard-comparison.md](../alerting/dashboard-comparison.md) | Platform/backend | Structure only | — |
| [docs/observability/alerting/slo-burn-rate-alerts.md](../alerting/slo-burn-rate-alerts.md) | Platform/backend | Structure only | — |
| [docs/observability/audits/2026-09-16-telemetry-standards.md](2026-09-16-telemetry-standards.md) | Historical evidence/reference | Structure only | — |
| [docs/observability/audits/2026-10-23-telemetry-implementation.md](2026-10-23-telemetry-implementation.md) | Historical evidence/reference | Structure only | — |
| [docs/databases/clickhouse/README.md](../../databases/clickhouse/README.md) | Platform/backend | Focused edit | — |
| [docs/databases/clickhouse/audits/2026-09-10-kind.md](../../databases/clickhouse/audits/2026-09-10-kind.md) | Historical evidence/reference | Structure only | — |
| [docs/databases/clickhouse/audits/README.md](../../databases/clickhouse/audits/README.md) | Historical evidence/reference | Structure only | — |
| [docs/databases/clickhouse/fundamentals.md](../../databases/clickhouse/fundamentals.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/01-architecture.md](../../databases/clickhouse/internals/01-architecture.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/02-query-pipeline.md](../../databases/clickhouse/internals/02-query-pipeline.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/03-mergetree.md](../../databases/clickhouse/internals/03-mergetree.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/04-parts-and-merges.md](../../databases/clickhouse/internals/04-parts-and-merges.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/05-replication.md](../../databases/clickhouse/internals/05-replication.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/06-keeper.md](../../databases/clickhouse/internals/06-keeper.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/07-sharding.md](../../databases/clickhouse/internals/07-sharding.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/08-ingestion-pipeline.md](../../databases/clickhouse/internals/08-ingestion-pipeline.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/09-materialized-views.md](../../databases/clickhouse/internals/09-materialized-views.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/10-storage-s3.md](../../databases/clickhouse/internals/10-storage-s3.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/11-failure-recovery.md](../../databases/clickhouse/internals/11-failure-recovery.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/12-scaling.md](../../databases/clickhouse/internals/12-scaling.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/internals/README.md](../../databases/clickhouse/internals/README.md) | Learner / concepts | Structure only | — |
| [docs/_templates/clickhouse-chapter.md](../../_templates/clickhouse-chapter.md) | Learner / concepts | Structure only | — |
| [docs/databases/clickhouse/materialized-views.md](../../databases/clickhouse/materialized-views.md) | Platform/backend | Structure only | — |
| [docs/databases/clickhouse/operations.md](../../databases/clickhouse/operations.md) | Platform/backend | Structure only | — |
| [docs/databases/clickhouse/parts-merges-and-ttl.md](../../databases/clickhouse/parts-merges-and-ttl.md) | Platform/backend | Structure only | — |
| [docs/databases/clickhouse/schema-and-queries.md](../../databases/clickhouse/schema-and-queries.md) | Platform/backend | Structure only | — |
| [docs/observability/grafana/README.md](../grafana/README.md) | Platform/backend | Focused edit | — |
| docs/observability/grafana/dashboard-reference-legacy.md (removed 2026-12; in git history) | Historical evidence/reference | Structure only | — |
| [docs/observability/grafana/dashboard-reference.md](../grafana/dashboard-reference.md) | Platform/backend | Focused edit | — |
| [docs/observability/grafana/dashboards-v2.md](../grafana/dashboards-v2.md) | Platform/backend | Structure only | — |
| [docs/observability/grafana/datasources.md](../grafana/datasources.md) | Platform/backend | Structure only | — |
| [docs/observability/grafana/rbac-multi-team.md](../grafana/rbac-multi-team.md) | Platform/backend | Structure only | — |
| [docs/observability/grafana/variables.md](../grafana/variables.md) | Platform/backend | Structure only | — |
| [docs/observability/logging/README.md](../logging/README.md) | Platform/backend | Structure only | — |
| [docs/observability/logging/logsql-guide.md](../logging/logsql-guide.md) | Platform/backend | Structure only | — |
| [docs/observability/logging/vector.md](../logging/vector.md) | Platform/backend | Structure only | — |
| [docs/observability/logging/victorialogs.md](../logging/victorialogs.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/README.md](../metrics/README.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/histograms.md](../metrics/histograms.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/metrics-apps.md](../metrics/metrics-apps.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/metrics-catalog.md](../metrics/metrics-catalog.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/metrics-infra.md](../metrics/metrics-infra.md) | Platform/backend | Structure only | — |
| [docs/databases/postgresql/monitoring/README.md](../../databases/postgresql/monitoring/README.md) | Platform/backend | Structure only | — |
| [docs/databases/postgresql/monitoring/builtin-metrics.md](../../databases/postgresql/monitoring/builtin-metrics.md) | Platform/backend | Structure only | — |
| [docs/databases/postgresql/monitoring/custom-metrics.md](../../databases/postgresql/monitoring/custom-metrics.md) | Platform/backend | Structure only | — |
| [docs/databases/postgresql/monitoring/query-telemetry.md](../../databases/postgresql/monitoring/query-telemetry.md) | Platform/backend | Structure only | — |
| [docs/databases/postgresql/monitoring/signals/capacity-planning.md](../../databases/postgresql/monitoring/signals/capacity-planning.md) | Platform/backend | Structure only | — |
| [docs/databases/postgresql/monitoring/signals/index-hygiene.md](../../databases/postgresql/monitoring/signals/index-hygiene.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/promql-guide.md](../metrics/promql-guide.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/streaming-aggregation.md](../metrics/streaming-aggregation.md) | Platform/backend | Structure only | — |
| [docs/observability/metrics/victoriametrics.md](../metrics/victoriametrics.md) | Platform/backend | Structure only | — |
| [docs/observability/opentelemetry/README.md](../opentelemetry/README.md) | Platform/backend | Focused edit | — |
| [docs/observability/opentelemetry/collector.md](../opentelemetry/collector.md) | Platform/backend | Focused edit | — |
| [docs/observability/opentelemetry/fundamentals.md](../opentelemetry/fundamentals.md) | Learner / concepts | Focused edit | — |
| [docs/observability/profiling/README.md](../profiling/README.md) | Platform/backend | Focused edit | — |
| [docs/runbooks/README.md](../../runbooks/README.md) | Operator / verification | Focused edit | — |
| [docs/_templates/runbook.md](../../_templates/runbook.md) | Operator / verification | Structure only | — |
| [docs/runbooks/clickhouse/ClickHouseAllReplicasUnreachable.md](../../runbooks/clickhouse/ClickHouseAllReplicasUnreachable.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseDiskAlmostFull.md](../../runbooks/clickhouse/ClickHouseDiskAlmostFull.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseDiskCritical.md](../../runbooks/clickhouse/ClickHouseDiskCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseExporterUnhealthy.md](../../runbooks/clickhouse/ClickHouseExporterUnhealthy.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseInsertsDelayed.md](../../runbooks/clickhouse/ClickHouseInsertsDelayed.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseInsertsFailing.md](../../runbooks/clickhouse/ClickHouseInsertsFailing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseInsertsRejected.md](../../runbooks/clickhouse/ClickHouseInsertsRejected.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseKeeperNoLeader.md](../../runbooks/clickhouse/ClickHouseKeeperNoLeader.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseKeeperQuorumDegraded.md](../../runbooks/clickhouse/ClickHouseKeeperQuorumDegraded.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseKeeperSessionLost.md](../../runbooks/clickhouse/ClickHouseKeeperSessionLost.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseOperatorDown.md](../../runbooks/clickhouse/ClickHouseOperatorDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseOperatorReconcileErrors.md](../../runbooks/clickhouse/ClickHouseOperatorReconcileErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseOtelTTLLagging.md](../../runbooks/clickhouse/ClickHouseOtelTTLLagging.md) | Operator / verification | Structure only | Review sections: Impact |
| [docs/runbooks/clickhouse/ClickHouseReadonlyReplica.md](../../runbooks/clickhouse/ClickHouseReadonlyReplica.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseReplicaUnreachable.md](../../runbooks/clickhouse/ClickHouseReplicaUnreachable.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseReplicatedDataLoss.md](../../runbooks/clickhouse/ClickHouseReplicatedDataLoss.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseReplicationLag.md](../../runbooks/clickhouse/ClickHouseReplicationLag.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseS3Errors.md](../../runbooks/clickhouse/ClickHouseS3Errors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseServerErrorsElevated.md](../../runbooks/clickhouse/ClickHouseServerErrorsElevated.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseServerNotScraped.md](../../runbooks/clickhouse/ClickHouseServerNotScraped.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseTooManyParts.md](../../runbooks/clickhouse/ClickHouseTooManyParts.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseTooManyPartsPerPartition.md](../../runbooks/clickhouse/ClickHouseTooManyPartsPerPartition.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/ClickHouseZooKeeperExceptions.md](../../runbooks/clickhouse/ClickHouseZooKeeperExceptions.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/clickhouse/README.md](../../runbooks/clickhouse/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/envoy-gateway/Edge429RatioHigh.md](../../runbooks/envoy-gateway/Edge429RatioHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/Edge5xxRatio.md](../../runbooks/envoy-gateway/Edge5xxRatio.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeAuthDeniedRatioHigh.md](../../runbooks/envoy-gateway/EdgeAuthDeniedRatioHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeCertExpiry.md](../../runbooks/envoy-gateway/EdgeCertExpiry.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeDown.md](../../runbooks/envoy-gateway/EdgeDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeJWKSFetchFailing.md](../../runbooks/envoy-gateway/EdgeJWKSFetchFailing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeLatencyP95.md](../../runbooks/envoy-gateway/EdgeLatencyP95.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeNoTraffic.md](../../runbooks/envoy-gateway/EdgeNoTraffic.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeUpstreamNoHealthyEndpoints.md](../../runbooks/envoy-gateway/EdgeUpstreamNoHealthyEndpoints.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeUpstreamTimeoutRatioHigh.md](../../runbooks/envoy-gateway/EdgeUpstreamTimeoutRatioHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EdgeUpstreamUnhealthy.md](../../runbooks/envoy-gateway/EdgeUpstreamUnhealthy.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EnvoyGatewayControllerDown.md](../../runbooks/envoy-gateway/EnvoyGatewayControllerDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/EnvoyGatewayReconcileErrors.md](../../runbooks/envoy-gateway/EnvoyGatewayReconcileErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/envoy-gateway/README.md](../../runbooks/envoy-gateway/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/gitops/CertManagerCertExpiringSoon.md](../../runbooks/gitops/CertManagerCertExpiringSoon.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/CertManagerCertExpiryCritical.md](../../runbooks/gitops/CertManagerCertExpiryCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/CertManagerCertNotReady.md](../../runbooks/gitops/CertManagerCertNotReady.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/FluxHelmReleaseNotReady.md](../../runbooks/gitops/FluxHelmReleaseNotReady.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/FluxKustomizationNotReady.md](../../runbooks/gitops/FluxKustomizationNotReady.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/FluxReconcileDurationHigh.md](../../runbooks/gitops/FluxReconcileDurationHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/FluxReconciliationFailure.md](../../runbooks/gitops/FluxReconciliationFailure.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/FluxSourceNotReady.md](../../runbooks/gitops/FluxSourceNotReady.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/gitops/FluxSuspendedResource.md](../../runbooks/gitops/FluxSuspendedResource.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keda/KedaMetricsApiServerDown.md](../../runbooks/keda/KedaMetricsApiServerDown.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/keda/KedaOperatorDown.md](../../runbooks/keda/KedaOperatorDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keda/KedaScaledObjectErrors.md](../../runbooks/keda/KedaScaledObjectErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keda/KedaScalerErrors.md](../../runbooks/keda/KedaScalerErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keda/README.md](../../runbooks/keda/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/keycloak/KeycloakDbPoolExhausted.md](../../runbooks/keycloak/KeycloakDbPoolExhausted.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keycloak/KeycloakDown.md](../../runbooks/keycloak/KeycloakDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keycloak/KeycloakLoginFailureRatioHigh.md](../../runbooks/keycloak/KeycloakLoginFailureRatioHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keycloak/KeycloakRestartLoop.md](../../runbooks/keycloak/KeycloakRestartLoop.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/keycloak/KeycloakTokenLatencyHigh.md](../../runbooks/keycloak/KeycloakTokenLatencyHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/CoreDNSDown.md](../../runbooks/kubernetes/CoreDNSDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/CoreDNSHighErrorRate.md](../../runbooks/kubernetes/CoreDNSHighErrorRate.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/EtcdHighCommitDurations.md](../../runbooks/kubernetes/EtcdHighCommitDurations.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/EtcdHighFsyncDurations.md](../../runbooks/kubernetes/EtcdHighFsyncDurations.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/EtcdHighNumberOfLeaderChanges.md](../../runbooks/kubernetes/EtcdHighNumberOfLeaderChanges.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/EtcdMembersDown.md](../../runbooks/kubernetes/EtcdMembersDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeAPIServerDown.md](../../runbooks/kubernetes/KubeAPIServerDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeAPIServerErrorRate.md](../../runbooks/kubernetes/KubeAPIServerErrorRate.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeAPIServerHighInflight.md](../../runbooks/kubernetes/KubeAPIServerHighInflight.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeAPIServerHighLatency.md](../../runbooks/kubernetes/KubeAPIServerHighLatency.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeContainerNetworkErrors.md](../../runbooks/kubernetes/KubeContainerNetworkErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeDeploymentReplicasMismatch.md](../../runbooks/kubernetes/KubeDeploymentReplicasMismatch.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeHPAMaxedOut.md](../../runbooks/kubernetes/KubeHPAMaxedOut.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeJobFailed.md](../../runbooks/kubernetes/KubeJobFailed.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeNodeDiskPressure.md](../../runbooks/kubernetes/KubeNodeDiskPressure.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeNodeMemoryPressure.md](../../runbooks/kubernetes/KubeNodeMemoryPressure.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeNodeNotReady.md](../../runbooks/kubernetes/KubeNodeNotReady.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeNodePIDPressure.md](../../runbooks/kubernetes/KubeNodePIDPressure.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeNodeUnschedulable.md](../../runbooks/kubernetes/KubeNodeUnschedulable.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubePersistentVolumeFillingUp.md](../../runbooks/kubernetes/KubePersistentVolumeFillingUp.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubePersistentVolumeFillingUpCritical.md](../../runbooks/kubernetes/KubePersistentVolumeFillingUpCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubePodCPUThrottlingHigh.md](../../runbooks/kubernetes/KubePodCPUThrottlingHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubePodCrashLooping.md](../../runbooks/kubernetes/KubePodCrashLooping.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubePodMemoryNearLimit.md](../../runbooks/kubernetes/KubePodMemoryNearLimit.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubePodNotReady.md](../../runbooks/kubernetes/KubePodNotReady.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubePodOOMKilled.md](../../runbooks/kubernetes/KubePodOOMKilled.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeStatefulSetReplicasMismatch.md](../../runbooks/kubernetes/KubeStatefulSetReplicasMismatch.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeletDown.md](../../runbooks/kubernetes/KubeletDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/KubeletTooManyPods.md](../../runbooks/kubernetes/KubeletTooManyPods.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kubernetes/README.md](../../runbooks/kubernetes/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/kyverno/KyvernoAdmissionDenying.md](../../runbooks/kyverno/KyvernoAdmissionDenying.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kyverno/KyvernoAdmissionLatencyHigh.md](../../runbooks/kyverno/KyvernoAdmissionLatencyHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kyverno/KyvernoControllerDown.md](../../runbooks/kyverno/KyvernoControllerDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kyverno/KyvernoPolicyRuleErrors.md](../../runbooks/kyverno/KyvernoPolicyRuleErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/kyverno/README.md](../../runbooks/kyverno/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/services/CheckoutAvailabilityErrors.md](../../runbooks/services/CheckoutAvailabilityErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/CheckoutAvailabilityRefusingEverything.md](../../runbooks/services/CheckoutAvailabilityRefusingEverything.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/CheckoutAvailabilityUnknownSKU.md](../../runbooks/services/CheckoutAvailabilityUnknownSKU.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/DBClientErrorRate.md](../../runbooks/services/DBClientErrorRate.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/DBClientQueryP95High.md](../../runbooks/services/DBClientQueryP95High.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/FulfillmentStartOutboxFailed.md](../../runbooks/services/FulfillmentStartOutboxFailed.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/FulfillmentStartOutboxStalled.md](../../runbooks/services/FulfillmentStartOutboxStalled.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/GrpcServerHighErrorRate.md](../../runbooks/services/GrpcServerHighErrorRate.md) | Operator / verification | Structure only | Review sections: Impact, Escalation |
| [docs/runbooks/services/GrpcServerHighLatencyP95.md](../../runbooks/services/GrpcServerHighLatencyP95.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/InventoryGrpcErrorRatio.md](../../runbooks/services/InventoryGrpcErrorRatio.md) | Operator / verification | Structure only | Review sections: Meaning, Impact, Escalation |
| [docs/runbooks/services/InventoryReservationInfraErrors.md](../../runbooks/services/InventoryReservationInfraErrors.md) | Operator / verification | Structure only | Review sections: Meaning, Impact, Escalation |
| [docs/runbooks/services/InventoryReserveUnknownSKU.md](../../runbooks/services/InventoryReserveUnknownSKU.md) | Operator / verification | Structure only | Review sections: Meaning, Impact, Escalation |
| [docs/runbooks/services/KubeStateMetricsAbsent.md](../../runbooks/services/KubeStateMetricsAbsent.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/MicroserviceAllInstancesDown.md](../../runbooks/services/MicroserviceAllInstancesDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/MicroserviceApdexCritical.md](../../runbooks/services/MicroserviceApdexCritical.md) | Operator / verification | Structure only | Review sections: Diagnosis, Mitigation, Escalation |
| [docs/runbooks/services/MicroserviceDown.md](../../runbooks/services/MicroserviceDown.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/MicroserviceErrorRateCritical.md](../../runbooks/services/MicroserviceErrorRateCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/MicroserviceGoroutineLeak.md](../../runbooks/services/MicroserviceGoroutineLeak.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/MicroserviceHighErrorRate.md](../../runbooks/services/MicroserviceHighErrorRate.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/MicroserviceHighLatencyP95.md](../../runbooks/services/MicroserviceHighLatencyP95.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/MicroserviceHighLatencyP99.md](../../runbooks/services/MicroserviceHighLatencyP99.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/MicroserviceHighMemoryUsage.md](../../runbooks/services/MicroserviceHighMemoryUsage.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/MicroserviceLatencyCritical.md](../../runbooks/services/MicroserviceLatencyCritical.md) | Operator / verification | Structure only | Review sections: Diagnosis, Mitigation, Escalation |
| [docs/runbooks/services/MicroserviceNoSuccessfulRequests.md](../../runbooks/services/MicroserviceNoSuccessfulRequests.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/MicroserviceNoTraffic.md](../../runbooks/services/MicroserviceNoTraffic.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/OrderCancellationOutboxStalled.md](../../runbooks/services/OrderCancellationOutboxStalled.md) | Operator / verification | Structure only | Review sections: Impact, Mitigation, Escalation |
| [docs/runbooks/services/OrderInventoryCommitLagHigh.md](../../runbooks/services/OrderInventoryCommitLagHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/OrderManualReviewBacklog.md](../../runbooks/services/OrderManualReviewBacklog.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/OrderParticipantDisagreement.md](../../runbooks/services/OrderParticipantDisagreement.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/OrderProjectionWritesFailing.md](../../runbooks/services/OrderProjectionWritesFailing.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/OrderReconcilerBacklogNotDraining.md](../../runbooks/services/OrderReconcilerBacklogNotDraining.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/OrderReconcilerBacklogUnreadable.md](../../runbooks/services/OrderReconcilerBacklogUnreadable.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/OrderReconcilerDependencyUnreadable.md](../../runbooks/services/OrderReconcilerDependencyUnreadable.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/OrderReconcilerInvariantBreach.md](../../runbooks/services/OrderReconcilerInvariantBreach.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/OrderReconcilerPassTruncated.md](../../runbooks/services/OrderReconcilerPassTruncated.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/OrderSagaCompensationFailing.md](../../runbooks/services/OrderSagaCompensationFailing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/OrderSagaNotCompleting.md](../../runbooks/services/OrderSagaNotCompleting.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/OrderStartParticipantUnrecognised.md](../../runbooks/services/OrderStartParticipantUnrecognised.md) | Operator / verification | Structure only | Review sections: Escalation |
| [docs/runbooks/services/OrderStuckCancelling.md](../../runbooks/services/OrderStuckCancelling.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/OtelMetricsPipelineExportFailures.md](../../runbooks/services/OtelMetricsPipelineExportFailures.md) | Operator / verification | Focused edit | — |
| [docs/runbooks/services/PaymentAttemptEvidenceLost.md](../../runbooks/services/PaymentAttemptEvidenceLost.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/PaymentDoubtBacklogGrowing.md](../../runbooks/services/PaymentDoubtBacklogGrowing.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/PaymentDoubtStale.md](../../runbooks/services/PaymentDoubtStale.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/PaymentDoubtSweepFailing.md](../../runbooks/services/PaymentDoubtSweepFailing.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/PaymentProviderUnknownRate.md](../../runbooks/services/PaymentProviderUnknownRate.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/PaymentReconciliationDiscrepancy.md](../../runbooks/services/PaymentReconciliationDiscrepancy.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/PaymentReconciliationStale.md](../../runbooks/services/PaymentReconciliationStale.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/PaymentReconciliationWindowViolation.md](../../runbooks/services/PaymentReconciliationWindowViolation.md) | Operator / verification | Structure only | Review sections: Meaning, Impact, Escalation |
| [docs/runbooks/services/PgxPoolAcquireWaitHigh.md](../../runbooks/services/PgxPoolAcquireWaitHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/services/PgxPoolNearExhaustion.md](../../runbooks/services/PgxPoolNearExhaustion.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/services/README.md](../../runbooks/services/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/observability/OtelCollectorDown.md](../../runbooks/observability/OtelCollectorDown.md) | Operator / verification | Focused edit | — |
| [docs/runbooks/observability/PolicyReporterDown.md](../../runbooks/observability/PolicyReporterDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/observability/PyroscopeDown.md](../../runbooks/observability/PyroscopeDown.md) | Operator / verification | Focused edit | — |
| [docs/runbooks/observability/Watchdog.md](../../runbooks/observability/Watchdog.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGAuthorizationGuardMissing.md](../../runbooks/postgresql/CNPGAuthorizationGuardMissing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGAutovacuumFallingBehind.md](../../runbooks/postgresql/CNPGAutovacuumFallingBehind.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGBlockedQueries.md](../../runbooks/postgresql/CNPGBlockedQueries.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGCheckpointPressure.md](../../runbooks/postgresql/CNPGCheckpointPressure.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterHACritical.md](../../runbooks/postgresql/CNPGClusterHACritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterHAWarning.md](../../runbooks/postgresql/CNPGClusterHAWarning.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterHighConnectionsCritical.md](../../runbooks/postgresql/CNPGClusterHighConnectionsCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterHighConnectionsWarning.md](../../runbooks/postgresql/CNPGClusterHighConnectionsWarning.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterHighReplicationLag.md](../../runbooks/postgresql/CNPGClusterHighReplicationLag.md) | Operator / verification | Structure only | — |
| [docs/runbooks/postgresql/CNPGClusterInstancesOnSameNode.md](../../runbooks/postgresql/CNPGClusterInstancesOnSameNode.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLogicalReplicationErrors.md](../../runbooks/postgresql/CNPGClusterLogicalReplicationErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLogicalReplicationErrorsCritical.md](../../runbooks/postgresql/CNPGClusterLogicalReplicationErrorsCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLogicalReplicationLagging.md](../../runbooks/postgresql/CNPGClusterLogicalReplicationLagging.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLogicalReplicationLaggingCritical.md](../../runbooks/postgresql/CNPGClusterLogicalReplicationLaggingCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLogicalReplicationStopped.md](../../runbooks/postgresql/CNPGClusterLogicalReplicationStopped.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLogicalReplicationStoppedCritical.md](../../runbooks/postgresql/CNPGClusterLogicalReplicationStoppedCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLowDiskSpaceCritical.md](../../runbooks/postgresql/CNPGClusterLowDiskSpaceCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterLowDiskSpaceWarning.md](../../runbooks/postgresql/CNPGClusterLowDiskSpaceWarning.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterOffline.md](../../runbooks/postgresql/CNPGClusterOffline.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterPhysicalReplicationLagCritical.md](../../runbooks/postgresql/CNPGClusterPhysicalReplicationLagCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterPhysicalReplicationLagWarning.md](../../runbooks/postgresql/CNPGClusterPhysicalReplicationLagWarning.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGClusterStandbyNotStreaming.md](../../runbooks/postgresql/CNPGClusterStandbyNotStreaming.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/postgresql/CNPGClusterZoneSpreadWarning.md](../../runbooks/postgresql/CNPGClusterZoneSpreadWarning.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGControllerReconcileErrorsSpiking.md](../../runbooks/postgresql/CNPGControllerReconcileErrorsSpiking.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGDRClusterOffline.md](../../runbooks/postgresql/CNPGDRClusterOffline.md) | Operator / verification | Structure only | — |
| [docs/runbooks/postgresql/CNPGDeadlocksIncreasing.md](../../runbooks/postgresql/CNPGDeadlocksIncreasing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGDefaultPrivilegesDrift.md](../../runbooks/postgresql/CNPGDefaultPrivilegesDrift.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGIdleInTransaction.md](../../runbooks/postgresql/CNPGIdleInTransaction.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGInactiveSlotRetainingWAL.md](../../runbooks/postgresql/CNPGInactiveSlotRetainingWAL.md) | Operator / verification | Structure only | Review sections: Mitigation, Escalation |
| [docs/runbooks/postgresql/CNPGLongRunningTransaction.md](../../runbooks/postgresql/CNPGLongRunningTransaction.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGLowCacheHitRatio.md](../../runbooks/postgresql/CNPGLowCacheHitRatio.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGOperatorDown.md](../../runbooks/postgresql/CNPGOperatorDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGRoleConfigDrift.md](../../runbooks/postgresql/CNPGRoleConfigDrift.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGRoleMembershipDrift.md](../../runbooks/postgresql/CNPGRoleMembershipDrift.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGRoleMembershipGuardMissing.md](../../runbooks/postgresql/CNPGRoleMembershipGuardMissing.md) | Operator / verification | Structure only | Review sections: Impact, Escalation |
| [docs/runbooks/postgresql/CNPGTempFileSpill.md](../../runbooks/postgresql/CNPGTempFileSpill.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGTransactionIDWraparoundCritical.md](../../runbooks/postgresql/CNPGTransactionIDWraparoundCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGTransactionIDWraparoundWarning.md](../../runbooks/postgresql/CNPGTransactionIDWraparoundWarning.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CNPGWALArchiveFailing.md](../../runbooks/postgresql/CNPGWALArchiveFailing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/CnpgClusterFenced.md](../../runbooks/postgresql/CnpgClusterFenced.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/PgStatChDroppingEvents.md](../../runbooks/postgresql/PgStatChDroppingEvents.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/PgStatChExportFailing.md](../../runbooks/postgresql/PgStatChExportFailing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/PgStatChNotExporting.md](../../runbooks/postgresql/PgStatChNotExporting.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/PostgresWALSizeHigh.md](../../runbooks/postgresql/PostgresWALSizeHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/postgresql/README.md](../../runbooks/postgresql/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/postgresql/plan-regression-investigation.md](../../runbooks/postgresql/plan-regression-investigation.md) | Operator / verification | Structure only | Review sections: Meaning, Impact |
| [docs/runbooks/observability/telemetry-kind-verification.md](../../runbooks/observability/telemetry-kind-verification.md) | Operator / verification | Focused edit | — |
| [docs/runbooks/temporal/README.md](../../runbooks/temporal/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/temporal/TemporalActivityFailureRateHigh.md](../../runbooks/temporal/TemporalActivityFailureRateHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalPersistenceErrorRateHigh.md](../../runbooks/temporal/TemporalPersistenceErrorRateHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalScheduleToStartLatencyHigh.md](../../runbooks/temporal/TemporalScheduleToStartLatencyHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalServerDown.md](../../runbooks/temporal/TemporalServerDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalServiceErrorRateHigh.md](../../runbooks/temporal/TemporalServiceErrorRateHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalTaskQueueBacklogGrowing.md](../../runbooks/temporal/TemporalTaskQueueBacklogGrowing.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalWorkerRequestErrorRateHigh.md](../../runbooks/temporal/TemporalWorkerRequestErrorRateHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalWorkerTaskSlotsExhausted.md](../../runbooks/temporal/TemporalWorkerTaskSlotsExhausted.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/temporal/TemporalWorkflowFailureRateHigh.md](../../runbooks/temporal/TemporalWorkflowFailureRateHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/valkey/README.md](../../runbooks/valkey/README.md) | Operator / verification | Structure only | — |
| [docs/runbooks/valkey/ValkeyDown.md](../../runbooks/valkey/ValkeyDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/valkey/ValkeyHighClientConnections.md](../../runbooks/valkey/ValkeyHighClientConnections.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/valkey/ValkeyHighEvictionRate.md](../../runbooks/valkey/ValkeyHighEvictionRate.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/valkey/ValkeyHighMissRatio.md](../../runbooks/valkey/ValkeyHighMissRatio.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/valkey/ValkeyMemorySaturation.md](../../runbooks/valkey/ValkeyMemorySaturation.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/valkey/ValkeyMemorySaturationCritical.md](../../runbooks/valkey/ValkeyMemorySaturationCritical.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/valkey/ValkeyRejectedConnections.md](../../runbooks/valkey/ValkeyRejectedConnections.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAgentConfigurationReloadFailure.md](../../runbooks/victoriametrics/VMAgentConfigurationReloadFailure.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAgentPersistentQueueIsDroppingData.md](../../runbooks/victoriametrics/VMAgentPersistentQueueIsDroppingData.md) | Operator / verification | Focused edit | — |
| [docs/runbooks/victoriametrics/VMAgentPersistentQueueRunsOutOfSpaceIn12Hours.md](../../runbooks/victoriametrics/VMAgentPersistentQueueRunsOutOfSpaceIn12Hours.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAgentPersistentQueueRunsOutOfSpaceIn4Hours.md](../../runbooks/victoriametrics/VMAgentPersistentQueueRunsOutOfSpaceIn4Hours.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAgentRemoteWriteConnectionIsSaturated.md](../../runbooks/victoriametrics/VMAgentRemoteWriteConnectionIsSaturated.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAgentScrapePoolHasNoTargets.md](../../runbooks/victoriametrics/VMAgentScrapePoolHasNoTargets.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAgentTooManyRemoteWriteErrors.md](../../runbooks/victoriametrics/VMAgentTooManyRemoteWriteErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAgentTooManyScrapeErrors.md](../../runbooks/victoriametrics/VMAgentTooManyScrapeErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAlertAlertingRulesError.md](../../runbooks/victoriametrics/VMAlertAlertingRulesError.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAlertAlertmanagerErrors.md](../../runbooks/victoriametrics/VMAlertAlertmanagerErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAlertConfigurationReloadFailure.md](../../runbooks/victoriametrics/VMAlertConfigurationReloadFailure.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAlertRecordingRulesError.md](../../runbooks/victoriametrics/VMAlertRecordingRulesError.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAlertRemoteWriteDroppingData.md](../../runbooks/victoriametrics/VMAlertRemoteWriteDroppingData.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAlertRemoteWriteErrors.md](../../runbooks/victoriametrics/VMAlertRemoteWriteErrors.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMAlertTooManyMissedIterations.md](../../runbooks/victoriametrics/VMAlertTooManyMissedIterations.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMConcurrentInsertsHitTheLimit.md](../../runbooks/victoriametrics/VMConcurrentInsertsHitTheLimit.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMProcessNearFDLimits.md](../../runbooks/victoriametrics/VMProcessNearFDLimits.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMRowsRejectedOnIngestion.md](../../runbooks/victoriametrics/VMRowsRejectedOnIngestion.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMServiceDown.md](../../runbooks/victoriametrics/VMServiceDown.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMSingleDiskRunsOutOfSpace.md](../../runbooks/victoriametrics/VMSingleDiskRunsOutOfSpace.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMSingleDiskRunsOutOfSpaceIn3Days.md](../../runbooks/victoriametrics/VMSingleDiskRunsOutOfSpaceIn3Days.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMSingleMetadataCacheUtilizationIsTooHigh.md](../../runbooks/victoriametrics/VMSingleMetadataCacheUtilizationIsTooHigh.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMSingleRequestErrorsToAPI.md](../../runbooks/victoriametrics/VMSingleRequestErrorsToAPI.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMSingleTooHighChurnRate.md](../../runbooks/victoriametrics/VMSingleTooHighChurnRate.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMSingleTooHighSlowInsertsRate.md](../../runbooks/victoriametrics/VMSingleTooHighSlowInsertsRate.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMTooHighCPUUsage.md](../../runbooks/victoriametrics/VMTooHighCPUUsage.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMTooHighMemoryUsage.md](../../runbooks/victoriametrics/VMTooHighMemoryUsage.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMTooHighQueryLoad.md](../../runbooks/victoriametrics/VMTooHighQueryLoad.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMTooManyLogs.md](../../runbooks/victoriametrics/VMTooManyLogs.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMTooManyRestarts.md](../../runbooks/victoriametrics/VMTooManyRestarts.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/runbooks/victoriametrics/VMTooManyTSIDMisses.md](../../runbooks/victoriametrics/VMTooManyTSIDMisses.md) | Operator / verification | Structure only | Recovery is not a separate section; inspect inline evidence |
| [docs/reliability/slo/README.md](../../reliability/slo/README.md) | Platform/backend | Structure only | — |
| [docs/reliability/slo/annotation-driven-slo-controller.md](../../reliability/slo/annotation-driven-slo-controller.md) | Platform/backend | Structure only | — |
| [docs/reliability/slo/error-budget-policy.md](../../reliability/slo/error-budget-policy.md) | Platform/backend | Structure only | — |
| [docs/reliability/slo/fundamentals.md](../../reliability/slo/fundamentals.md) | Learner / concepts | Structure only | — |
| [docs/reliability/slo/getting-started.md](../../reliability/slo/getting-started.md) | Platform/backend | Structure only | — |
| [docs/observability/tracing/README.md](../tracing/README.md) | Platform/backend | Structure only | — |
| [docs/observability/tracing/architecture.md](../tracing/architecture.md) | Platform/backend | Structure only | — |
| [docs/observability/tracing/backends-comparison.md](../tracing/backends-comparison.md) | Platform/backend | Structure only | — |
| docs/observability/tracing/jaeger.md (removed 2026-12; in git history) | Platform/backend | Structure only | — |
| [docs/observability/tracing/service-graph.md](../tracing/service-graph.md) | Platform/backend | Structure only | — |
| docs/observability/tracing/tempo.md (removed 2026-12; in git history) | Platform/backend | Structure only | — |
| [docs/observability/tracing/victoriatraces.md](../tracing/victoriatraces.md) | Platform/backend | Structure only | — |
| [docs/services/README.md](../../services/README.md) | Service contract | Focused edit | — |
| [docs/observability/instrumentation/README.md](../instrumentation/README.md) | Service contract | Focused edit | — |
| [docs/observability/instrumentation/logs.md](../instrumentation/logs.md) | Service contract | Structure only | — |
| [docs/observability/instrumentation/metrics.md](../instrumentation/metrics.md) | Service contract | Structure only | — |
| [docs/observability/instrumentation/tracing.md](../instrumentation/tracing.md) | Service contract | Focused edit | — |
| [docs/observability/instrumentation/profiling.md](../instrumentation/profiling.md) | Service contract | Structure only | — |
| [docs/services/graceful-shutdown.md](../../services/graceful-shutdown.md) | Service contract | Structure only | — |
| [docs/observability/instrumentation/implement-in-go.md](../instrumentation/implement-in-go.md) | Service author guide | Focused edit | — |
| [docs/reliability/kind-e2e-audit.md](../../reliability/kind-e2e-audit.md) | Operator / verification | Structure only | — |
| [local-stack/docs/e2e-audit.md](repo:homelab/local-stack/docs/e2e-audit.md) | Operator / verification | Structure only | — |
