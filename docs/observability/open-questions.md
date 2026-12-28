---
type: audit
summary: "The open questions about the observability guides: what the repositories cannot settle, and what would settle it."
verified: ""
---

# Open questions about the observability guides

The guides were checked against the platform repository on 2026-12-28. These are the statements that check could not settle: each needs a run on a live cluster, a source for a figure, or a decision by the owner. The dated audits and the diagrams were not part of the check.

## Alerting strategy

Page: [alerting/README.md](alerting/README.md).

| Statement on the page | Doubt |
|---|---|
| Grafana's **Alert rules** page lists VMAlert's rules through the `VictoriaMetrics (Prometheus)` datasource. | The manifests set `manageAlerts: true` and `vmalert.proxyURL`. Nobody has recorded the list on Grafana 13.4.0. Opening the page on a running cluster settles it. |

## Alert catalog

Page: [alerting/alert-catalog.md](alerting/alert-catalog.md).

| Statement on the page | Doubt |
|---|---|
| Rows marked `VERIFY-AT-KIND`: `EdgeUpstreamNoHealthyEndpoints`, `EdgeUpstreamTimeoutRatioHigh`, `EdgeCertExpiringSoon`, the seven adopted ClickHouse alerts on the per-pod `:9363` scrape, the two KEDA job names and the `KubeHPAMaxedOut` series. | The rules match the manifests, but the series and label names need a query on a running cluster. |

## Alert dashboard tools compared

Page: [alerting/dashboard-comparison.md](alerting/dashboard-comparison.md).

| Statement on the page | Doubt |
|---|---|
| Versions, star counts and activity of the tools. | The page now dates them to March 2026. They were not measured again. A new look at each repository settles them, if the comparison is to be reused. |

## Grafana

Page: [grafana/README.md](grafana/README.md).

| Statement on the page | Doubt |
|---|---|
| "Limits": the update behaviour of the dashboards as code (#1273). | It was observed with an earlier operator and Grafana. Updating one board on a cluster with operator 5.26.0 and Grafana 13.4.0 settles it. |

## Dashboard V2: which resource carries which schema

Page: [grafana/dashboards-v2.md](grafana/dashboards-v2.md).

| Statement on the page | Doubt |
|---|---|
| The runtime results of 2026-09-21. | They come from operator 5.25.0 and Grafana 13.2.0. The platform pins 5.26.0 and 13.4.0. The CRD and source claims were read again; the results need a new run. |
| The reproduction block. | It now takes a folder and a board from artifact `v0.10.0`. The file names exist at that tag, but the block has not been run. |

## Grafana metrics datasource: VictoriaMetrics plugin

Page: [grafana/datasources.md](grafana/datasources.md).

| Statement on the page | Doubt |
|---|---|
| The Alerting UI lists the rules through `VictoriaMetrics (Prometheus)`, and the VM plugin does not provide them. | Same check as for the alerting strategy page: open **Alert rules** on Grafana 13.4.0. |

## Logging

Page: [logging/README.md](logging/README.md).

| Statement on the page | Doubt |
|---|---|
| The comparison table for VictoriaLogs, Loki and ELK, and the "Strengths / weaknesses" text (footprint, ops cost, high-cardinality behavior, community size). | No source or measurement is cited and none was looked up. The upstream documentation of the three products, or a dated measurement, would settle it. |

## Metrics

Page: [metrics/README.md](metrics/README.md).

| Statement on the page | Doubt |
|---|---|
| "VMSingle uses far less RAM/disk than Prometheus for the same series count". | No measurement is cited. A dated measurement of both on the same series, or a cited benchmark, would settle it. |
| The Origin column of the methods table (Tom Wilkie, Brendan Gregg, Google SRE). | The attributions were not looked up. A link to each original text would settle it. |

## Streaming aggregation

Page: [metrics/streaming-aggregation.md](metrics/streaming-aggregation.md).

| Statement on the page | Doubt |
|---|---|
| The worst-case bound of about 2,100 series for each replica, and the fleet table built on 600 series for each replica. | The bound uses the runtime series of the scrape era (~250) and an assumed 48 route and status combinations. A new count of series per service in VMSingle (`count by (app) ({app!=""})`) would settle it. |

## VictoriaMetrics operator stack

Page: [metrics/victoriametrics.md](metrics/victoriametrics.md).

| Statement on the page | Doubt |
|---|---|
| "Why it exists" says that the stack uses fewer resources than `kube-prometheus-stack`. | No measurement is cited. A dated comparison would settle it. |
| The Valkey chart and Sloth cannot create VictoriaMetrics objects, so the Prometheus CRDs are required. | The charts do create Prometheus objects here. That they have no VictoriaMetrics option was not checked. The values of the pinned Valkey chart and the Sloth documentation would settle it. |

## Distributed tracing

Page: [tracing/README.md](tracing/README.md).

| Statement on the page | Doubt |
|---|---|
| "Performance characteristics": sampling overhead < 1% CPU, memory overhead < 50MB, export latency < 100ms P99. | No recorded measurement supports these figures, and the page now says so. A measurement on Kind would settle them; otherwise the owner can decide to delete the rows. |

## Distributed tracing architecture

Page: [tracing/architecture.md](tracing/architecture.md).

| Statement on the page | Doubt |
|---|---|
| "Head-based sampling in collector" is listed as future work. | The edge already samples head-based. The page now reads it as probabilistic sampling on top of the edge decision, which is an interpretation. The owner decides whether to keep the item. |
