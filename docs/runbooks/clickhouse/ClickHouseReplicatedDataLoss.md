---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/observability/clickhouse-alerts.yaml`"
metrics: "`increase(ClickHouseProfileEvents_ReplicatedDataLoss[10m]) > 0`, `max by (replica)`, from `:9363`"
status: active
verified: "2026-12-30 homelab@d83c9651"
status_note: "fires on the first lost part"
dashboard: "ClickHouse → Server engine (replication row)"
local_stack: "not present — no replication in the compose stack"
---

# ClickHouseReplicatedDataLoss

## Meaning

This replica needed a data part, asked every other replica — including the
ones currently offline, by checking their Keeper entries — and none of them
had it. ClickHouse gives up on that part and creates an **empty part with the same
name** in its place. The rows are gone unless a detached copy exists; the traces
are this counter and a log line.

Critical at the first increment. There is no rate at which losing telemetry
rows is acceptable, and there is nothing to debounce: the event has already
happened. `increase[10m]` keeps a single increment visible for ten minutes
against a 30 s scrape.

## Impact

A window of rows is missing from one `otel.*` table on **every** replica (if
any replica still had the part, this would not have fired). For logs and
traces inside the last 7 days, VictoriaLogs and VictoriaTraces hold their own
copies and the SQL view alone has the gap. For the edge access log
(ClickHouse-only, ADR-061) and for anything older than 7 days, the rows are
gone. The size of the loss is the size of one part — minutes of data for a new part, up to
one day for a merged one.

## Diagnosis

```bash
CH_USER="$(kubectl -n monitoring get secret clickhouse-credentials \
  -o jsonpath='{.data.username}' | base64 -d)"

# 1. Which part, from the replica's log
kubectl -n monitoring logs <replica pod from the alert> -c clickhouse --since=1h | grep -E 'is lost forever|No active replica has part' | tail -20

# 2. Is it really on nobody? Check every replica's active and detached parts for the name.
#    An active part with 0 rows is the empty replacement, not the data.
#    A detached name can have a prefix, for example broken_<part>.
for i in 0 1 2; do
  echo "--- 0-$i"
  kubectl -n monitoring exec -it chi-clickhouse-otel-0-$i-0 -c clickhouse -- \
    clickhouse-client --user="$CH_USER" --ask-password --query "
    SELECT 'active' AS state, table, name, toString(rows) AS detail FROM system.parts WHERE name = '<part>' AND active
    UNION ALL
    SELECT 'detached', table, name, ifNull(reason, '') FROM system.detached_parts WHERE name LIKE '%<part>%'"
done

# 3. What was lost — the partition tells you the day; part_log tells you the rows.
#    part_log is local to each replica, so repeat this on 0-1 and 0-2
kubectl -n monitoring exec -it chi-clickhouse-otel-0-0-0 -c clickhouse -- \
  clickhouse-client --user="$CH_USER" --ask-password --query "
  SELECT event_time, event_type, table, part_name, rows, error, exception
  FROM system.part_log WHERE part_name = '<part>' ORDER BY event_time"

# 4. The queue entry that gave up
kubectl -n monitoring exec -it <replica pod> -c clickhouse -- \
  clickhouse-client --user="$CH_USER" --ask-password --query "
  SELECT table, type, new_part_name, num_tries, last_exception FROM system.replication_queue
  WHERE new_part_name = '<part>' OR last_exception LIKE '%<part>%'"
```

How a 3-replica store gets here: one replica loses its PVC (node rebuild on
local-path — the storage class has no quota and no snapshot), and by the time
it comes back the other two have already TTL-dropped or merged away the part it
was asked to fetch. Or a part was detected broken and detached on every copy.
Check `system.detached_parts` on all three: a detached copy can be recoverable, an
absence is not.

### PromQL

```promql
max by (replica) (increase(ClickHouseProfileEvents_ReplicatedDataLoss{job="clickhouse-server"}[10m]))
max by (replica) (ClickHouseAsyncMetrics_NumberOfDetachedParts{job="clickhouse-server"})
```

## Mitigation

1. **Part found detached on some replica**: run
   `ALTER TABLE otel.<table> ATTACH PART '<part>'` on that replica. Replication then
   copies it to the others. If the detached name has a prefix, name the directory:
   `ATTACH PART '<part>' FROM '<detached name>'`. Read
   `system.detached_parts.reason` first. A part with the reason `broken` can fail
   to attach. Do not run `DROP DETACHED PART` before the rows are back.
2. **Part found nowhere**: nothing restores it. Record the table, partition
   and row count from `part_log` in the incident, and note whether
   VictoriaLogs/VictoriaTraces cover the window.
3. **Root cause is a lost PVC**: that replica is fine going forward; the loss
   is historical. Confirm `ClickHouseReplicationLag` on it clears as it
   catches up on what still exists.
4. Do **not** `DROP TABLE` and recreate on the affected replica to "clean up".
   The `otel` database is `ENGINE = Replicated`, so the drop runs on **every**
   replica and deletes the whole table.

## Escalation

Page — this is confirmed data loss, even when small. The incident record needs
the row count and the window. If it fires on more than one part, or repeatedly,
the cause is ongoing (a disk, a broken-part storm) rather than a one-off, and
[ClickHouseDiskCritical](ClickHouseDiskCritical.md) / the node are the next
place to look.

## Related

- [ClickHouseReplicationLag](ClickHouseReplicationLag.md) — a queue stuck on a part nobody has fires this after giving up.
- [ClickHouseDiskAlmostFull](ClickHouseDiskAlmostFull.md) — a full disk stops fetches and merges.
- [ClickHouseKeeperNoLeader](ClickHouseKeeperNoLeader.md) — a long quorum outage with a rolling PVC loss is the worst-case path here.
