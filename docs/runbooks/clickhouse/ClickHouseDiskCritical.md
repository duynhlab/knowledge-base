---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/observability/clickhouse-alerts.yaml`"
metrics: "`chi_clickhouse_metric_DiskFreeBytes{disk=\"default\"} / chi_clickhouse_metric_DiskTotalBytes{disk=\"default\"} < 0.05` — the hot disk only; on Kind the cold tier (RustFS) lives on the same node filesystem, so moving parts cold frees nothing here"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "ClickHouse → Data analysis · ClickHouse → Server engine"
local_stack: "present — same ratio `< 0.05` from the server's `ClickHouseAsyncMetrics_Disk*_default` on the named docker volume; there growing the volume is a real option"
---

# ClickHouseDiskCritical

## Meaning

Under 5% free on the filesystem behind a ClickHouse replica for 5 minutes.

**This ratio is the node's filesystem, not the 10Gi PVC.** The `standard`
StorageClass on Kind is `rancher.io/local-path`, whose PVs are hostPath
directories: `requests.storage: 10Gi` is advisory, nothing enforces it, and the
disk ClickHouse sees is the whole Kind node's disk — shared with every other pod
scheduled there, including a CNPG instance and everything else on that worker.

That also means **growing the PVC is not a mitigation**: `allowVolumeExpansion`
is unset and there is no quota to grow. The alert summary says "node filesystem"
for this reason.

The rule reads only `disk="default"`. The S3 disks report a placeholder size, so a
query without that label is not useful.

## Impact

MergeTree refuses writes as the filesystem fills. Inserts fail, merges fail, and
because the disk is the *node's*, the damage is not contained to ClickHouse —
Postgres and every other pod on that worker are on the same filesystem.

## Diagnosis

```bash
CH_USER="$(kubectl -n monitoring get secret clickhouse-credentials \
  -o jsonpath='{.data.username}' | base64 -d)"

# Which table is the eater -- includes system.* tables, which is often the answer
kubectl exec -it -n monitoring chi-clickhouse-otel-0-0-0 -c clickhouse -- \
  clickhouse-client --user="$CH_USER" --ask-password --query "
  SELECT database, table, formatReadableSize(sum(bytes_on_disk)) AS size, sum(rows) AS rows
  FROM system.parts WHERE active AND disk_name = 'default' GROUP BY database, table ORDER BY sum(bytes_on_disk) DESC LIMIT 15"

# Node-level truth
kubectl get pods -n monitoring -o wide | grep chi-clickhouse
kubectl exec -n monitoring chi-clickhouse-otel-0-<n>-0 -c clickhouse -- df -h /var/lib/clickhouse
kubectl describe node <node> | grep -A8 Conditions
```

**Check `system.*` before assuming it is `otel.*`.** The engine's own log tables
have their own retention story: six carry a 30-day TTL and eight carry a 7-day
TTL. See the hub's
[engine's own log tables](../../databases/clickhouse/README.md#the-engines-own-log-tables).

### PromQL

```promql
chi_clickhouse_metric_DiskFreeBytes{disk="default"} / chi_clickhouse_metric_DiskTotalBytes{disk="default"} < 0.05
min by (hostname) (chi_clickhouse_metric_DiskFreeBytes{disk="default"} / chi_clickhouse_metric_DiskTotalBytes{disk="default"})
```

## Mitigation

1. Free space on the node first. This is a node problem as much as a ClickHouse
   one, and it loses no telemetry.
2. Find the eater with the `system.parts` query above.
3. If it is `system.*`, check for `<name>_0` leftovers. Changing a system
   table's engine or TTL renames the old table. The copy gets no new rows, so it is
   safe to drop when nobody needs its history. Do it on each replica.
4. If it is `otel.*`, dropping a daily partition is the last resort. It
   **permanently deletes that day on every replica**, and the edge access log has no
   other copy. Parts older than 7 days are on the cold tier, so first list the
   partitions that are still on the local disk:
   ```sql
   SELECT partition, formatReadableSize(sum(bytes_on_disk)) AS size
   FROM system.parts
   WHERE active AND disk_name = 'default' AND database = 'otel' AND table = 'otel_logs'
   GROUP BY partition ORDER BY partition;

   ALTER TABLE otel.otel_logs DROP PARTITION '<oldest day in that list>';
   ```
   ClickHouse removes the files some minutes later, not at once.
5. **Do not** try to grow the PVC. See above.

The 90-day TTL cannot rescue a same-day spike; it deletes by age,
not on pressure.

## Escalation

Critical, and escalate on the **node**, not only on ClickHouse. Everything
sharing that worker's filesystem is at risk, and the ClickHouse alert is simply
the one that noticed first.

## Related

- [ClickHouseDiskAlmostFull](ClickHouseDiskAlmostFull.md) — the 15% warning that
  should have fired first.
- [ClickHouseTooManyParts](ClickHouseTooManyParts.md) — merge starvation inflates
  on-disk size.
- Hub: [Retention & compression](../../databases/clickhouse/README.md#retention--compression)
