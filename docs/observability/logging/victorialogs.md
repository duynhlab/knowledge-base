---
type: explanation
summary: "How VictoriaLogs stores the platform's logs: the streams model, the deployed VLSingle, every ingest contract, retention and the scale-out path."
verified: "2026-12-28 homelab@958176b6"
---

# VictoriaLogs

VictoriaLogs is the **backend** of the logs pillar: a single-binary log database that both log paths ([hub](README.md)) land in (Vector over jsonline, the OpenTelemetry Collector over OTLP), queryable with LogsQL and correlated to traces by `trace_id`. This page owns the store: the streams model, the deployed `VLSingle`, every ingest contract, retention, and the scale-out path. Collection is [`vector.md`](vector.md); the query language is [`logsql-guide.md`](logsql-guide.md).

## How it works

### The streams model

VictoriaLogs indexes logs by **stream**: the unique combination of a small set
of **stream fields**, declared per ingest request via the `VL-Stream-Fields`
header. A stream behaves like a Prometheus time series (cheap to seek, cheap
to filter), and everything else in the record is a **regular field**, stored
columnar and searchable without being indexed as an identity.

That split is the whole design contract:

- **Stream fields** must be **low-cardinality** and stable for a workload's
  lifetime: `namespace`, `service`, `pod_name`, `container_name` on the Vector
  path; `service.name` on the OTLP path. Filtering by stream
  (`_stream:{...}`) skips every non-matching stream without reading it.
- **High-cardinality values stay in the record body**: `trace_id`,
  `user_id`. They remain first-class queryable fields (`trace_id:abc123`), but
  they never multiply the stream index. This is exactly the failure mode that
  forces label discipline on Loki; VictoriaLogs makes the safe layout the
  natural one.

The rule to carry to any scale: **never promote a high-cardinality field to a
stream field.** One stream here breaks it on purpose: the PostgreSQL plans stream
has `query_id` as a stream field, so that every plan of one query is one lookup.
Only queries slower than 1s create a record there, which keeps the number of
streams small.

### Ingestion endpoints

| Endpoint | Purpose | Used by |
|----------|---------|---------|
| `/insert/jsonline` | JSON Lines ingest | Vector sinks (infra path) |
| `/insert/opentelemetry/v1/logs` | OTLP logs ingest | OpenTelemetry Collector (app path) |
| `/insert/elasticsearch` | Elasticsearch-compatible bulk API | available, unused here |
| `/select/logsql/query` | LogsQL query API | Grafana datasource, `curl` |

### Per-sender ingest contract

Each sender declares its own stream identity and message field in request
headers. **The headers differ per sink**, and getting them wrong silently
produces unqueryable streams:

| Sender / sink | `VL-Msg-Field` | `VL-Stream-Fields` |
|---|---|---|
| Collector `otlp_http/victorialogs` | OTLP body | `service.name` |
| Vector `victorialogs_all` | `message` | `namespace,service,pod_name,container_name` |
| Vector `victorialogs_pg_plans` | `plan_json` | `cluster_name,namespace,database,query_id` |
| Vector `victorialogs_pg_parse_failures` | `message` | `kubernetes.container_name,kubernetes.pod_name` |

All three Vector sinks also send `VL-Time-Field: timestamp` and the default
multi-tenancy headers `AccountID: "0"` / `ProjectID: "0"`. Sink internals
(inputs, batching, buffers) are in [`vector.md`](vector.md#sinks).

### Stream catalog

What actually lands in the store, by stream identity:

| Stream | Fields | Content |
|---|---|---|
| **App services** | `service.name` = `product`, `cart`, `checkout`, … + workers `order-worker`, `checkout-worker` | `slogx` records via the otelslog bridge → Collector; `trace_id` a regular field |
| **Edge runtime** | `namespace`, `service` (= `envoy`), `pod_name`, `container_name` | Envoy *process* lines via the dedicated Vector source (ADR-061). The edge **access log is not in this store**: it is ClickHouse-only; see [hub § edge](README.md#edge-logs-adr-061-access--clickhouse-runtime--victorialogs) |
| **Infra / everything else** | `namespace`, `service`, `pod_name`, `container_name` | Vector-tailed stdout: databases, frontend, system pods. `service` comes from the pod's `app.kubernetes.io/name` label, else its `app` label, else the pod name |
| **PG query plans** | `cluster_name`, `namespace`, `database`, `query_id` | Parsed `auto_explain` execution plans (`plan_json` as message); requires `auto_explain.log_format: "json"` on the CNPG cluster (set on platform-db/product-db). See [`vector.md § PostgreSQL pipeline`](vector.md#postgresql-pipeline) |
| **PG parse failures** | `kubernetes.container_name`, `kubernetes.pod_name` | Records the plan parser dropped, for debugging the parser itself |

**pgaudit** records ride the infra stream, not a dedicated one: `platform-db` and
`product-db` enable `pgaudit` (`pgaudit.log = 'ddl, write'`), CNPG formats the rows
as JSON, and they land via `victorialogs_all`. The whole CNPG envelope is the
`_msg`, with `"logger":"pgaudit"` a key *inside* it (not a queryable field).
Verified live for `platform-db` and `product-db`. Query with a word filter,
`unpack_json` for structure:
`_stream:{namespace="platform"} "pgaudit" | unpack_json | filter logger:=pgaudit`
([recipe](logsql-guide.md#pgaudit-rides-the-infra-stream-as-raw-cnpg-json)).

### Grafana datasource & trace correlation

The Grafana datasource is provisioned by GitOps as plugin `victoriametrics-logs-datasource`. Its UID is `victorialogs` and its URL is `http://vlsingle-victoria-logs.monitoring.svc.cluster.local:9428`.

Correlation runs both ways on the `trace_id` field:

- **Trace → log.** `datasource-victoriatraces.yaml` sets `tracesToLogsV2` with
  `filterByTraceID: true`. Grafana then builds `trace_id:="<id>"` for a
  VictoriaLogs target and shows **Logs for this trace** on the trace and in a
  span's **Links** menu. Without `filterByTraceID` (and with no custom query)
  Grafana creates no link at all.
- **Log → trace.** `datasource-victorialogs.yaml` declares a `derivedFields`
  entry on the `trace_id` field, so an expanded record shows **View trace**,
  which opens the trace in VictoriaTraces.
- **Trace → metrics.** The span **Links** menu also offers request rate, error
  rate and p95 latency from the `spanmetrics_*` series, filtered by
  `span_name`. The Jaeger API returns the service as `serviceName`, not as a
  tag, so the link cannot filter by service: a span name that several services
  share sums all of them.

Verified 2026-11-03 on local-stack (Grafana 13.3.0, VictoriaLogs plugin
0.33.1): all three links opened the expected query and returned data for one
`product` trace. The Kind datasources carry the same settings and have not
been clicked through on Kind.

## Scaling: VLSingle → VictoriaLogs cluster

**VLSingle is single-node**: no replication, no HA; homelab-grade as deployed.
When one node stops being enough, the upgrade path is the VictoriaLogs cluster
topology (`vlinsert` / `vlstorage` / `vlselect`) for horizontal scale-out. The
cluster does not replicate logs between its storage nodes; high availability needs
two clusters that receive the same logs. **Same LogsQL, same ingest contract, no sender changes**: the two
ingest endpoints above move behind `vlinsert`.

## Verification

```bash
# CR + pod status
kubectl get vlsingle -n monitoring
kubectl get pods -n monitoring -l app.kubernetes.io/name=vlsingle

# Health + a direct LogsQL query
kubectl port-forward -n monitoring svc/vlsingle-victoria-logs 9428:9428
curl http://localhost:9428/health
curl -G 'http://localhost:9428/select/logsql/query' \
  --data-urlencode 'query=_stream:{namespace="product"}' --data-urlencode 'limit=10'

# PG plan stream has data
curl -G 'http://localhost:9428/select/logsql/query' \
  --data-urlencode 'query=_stream:{cluster_name!=""}' --data-urlencode 'limit=10'
```

## Troubleshooting: logs ingested but blank in Grafana

Logs answer on VictoriaLogs' own API but Explore / a panel is empty:

1. **Reachable from the Grafana pod?**
   ```bash
   kubectl exec -n monitoring deploy/grafana-deployment -- \
     wget -qO- --timeout=5 http://vlsingle-victoria-logs.monitoring.svc.cluster.local:9428/health
   ```
2. **Datasource healthy?** Plugin `victoriametrics-logs-datasource`, UID
   `victorialogs`, provisioned by `datasource-victorialogs.yaml`:
   Connections → Data sources → VictoriaLogs → Save & Test.
3. **Query shape.** Widen the time range (retention is 7d: an empty "Last 15
   minutes" is often a quiet window), and put **only stream fields** inside
   `_stream:{...}`. A non-stream field there matches nothing; use a field
   filter instead ([guide](logsql-guide.md#gotchas)).

Pipeline-side failures (nothing ingested at all, PG plans missing) are
[`vector.md § Troubleshooting`](vector.md#troubleshooting).

## On this platform

| Item | Value |
|---|---|
| **Deployment** | `VLSingle` CRD (VM Operator), name `victoria-logs`, ns `monitoring` |
| **Service** | `vlsingle-victoria-logs.monitoring.svc` `:9428` |
| **Retention** | `7d`, 20Gi PVC (ClickHouse `otel_logs` is the 90-day second store: [schema-and-queries](../../databases/clickhouse/schema-and-queries.md)) |
| **Ingest** | `/insert/jsonline` (Vector) · `/insert/opentelemetry/v1/logs` (Collector) |
| **Query** | LogsQL: `/select/logsql/query` + Grafana datasource `victorialogs` |

| Object | File |
|---|---|
| `VLSingle` `victoria-logs` manifest | [`kubernetes/infra/configs/observability/logging/victorialogs/vlsingle.yaml`](repo:homelab/kubernetes/infra/configs/observability/logging/victorialogs/vlsingle.yaml) |
| Collector `otlp_http/victorialogs` manifest | [`kubernetes/infra/controllers/tracing/otel-collector/otel-collector.yaml`](repo:homelab/kubernetes/infra/controllers/tracing/otel-collector/otel-collector.yaml) |
| Grafana datasource `victorialogs` CR | [`kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/datasource-victorialogs.yaml) |

### VLSingle deployment

The store is the **operator-managed `VLSingle` CRD**, not a Helm chart: the VM
Operator (which also runs VMSingle/VMAgent, see
[`../metrics/victoriametrics.md`](../metrics/victoriametrics.md)) reconciles it
into a Deployment with a PVC.

```yaml
apiVersion: operator.victoriametrics.com/v1
kind: VLSingle
metadata:
  name: victoria-logs
  namespace: monitoring
spec:
  image:
    repository: victoriametrics/victoria-logs
    tag: v1.56.0
  retentionPeriod: "7d"
  storage:
    resources:
      requests:
        storage: 20Gi
  resources:
    requests:
      cpu: 50m
      memory: 192Mi
    limits:
      cpu: 500m
      memory: 768Mi
```

Two settings carry history worth knowing:

- **No `removePvcAfterDelete`.** The field was removed from the manifest after the
  CRDs-catalog schema check in `flux-validate.sh` reported that the `VLSingle`
  schema did not define it and the API server pruned it silently. The CRD of the
  deployed operator (v0.75.0) defines it. Without it the PVC stays when the
  `VLSingle` is deleted.
- **Memory limit is 768Mi, not the 128Mi it started at.** The fleet-wide CNPG
  postgres/pgaudit volume OOMKilled the store repeatedly (exit 137); every OOM
  restart dropped Vector's sink connection and lost in-flight records (sparse
  pgaudit rows first). The manifest comment records the bump.

## Limits

| Item | Limit |
|---|---|
| Retention | `7d` |
| PVC | 20Gi |
| Replication and HA | None: VLSingle is single-node |
| PVC fill guard `KubePersistentVolumeFillingUp` | Inactive on Kind |

### Retention & sizing

`7d` / 20Gi suits the homelab; VictoriaLogs compresses well, so size production
by *ingest-rate × retention*. The practical limit is **PVC fill**, and the
guard has a caveat: `KubePersistentVolumeFillingUp` exists (warning <15% free,
critical <5%) but is **inactive on Kind**, because the local-path CSI reports no
kubelet VolumeStats ([alert catalog](../alerting/alert-catalog.md)). On this
cluster the fill limit is effectively unwatched; on a real CSI it is covered.

## Related

### On this site

- [Logging hub](README.md): architecture, the two paths, why this stack.
- [Vector pipeline](vector.md) · [LogsQL guide](logsql-guide.md)
- [Application logging (app contract)](../instrumentation/logs.md): the
  [OTel LogRecord data model](../instrumentation/logs.md#otel-log-data-model) every exported record follows.
- [ClickHouse `otel_logs`](../../databases/clickhouse/README.md): the 90-day SQL second store ([schema-and-queries](../../databases/clickhouse/schema-and-queries.md)).

### External references

- [VictoriaLogs docs](https://docs.victoriametrics.com/victorialogs/) ·
  [data ingestion](https://docs.victoriametrics.com/victorialogs/data-ingestion/) ·
  [VLSingle operator resource](https://docs.victoriametrics.com/operator/resources/vlsingle/)
