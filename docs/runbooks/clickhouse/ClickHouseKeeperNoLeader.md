---
type: runbook
severity: critical
category: observability
source: "`.../prometheusrules/observability/clickhouse-alerts.yaml`"
metrics: "`ClickHouseAsyncMetrics_KeeperIsLeader` — the CHK's own `:7000` Prometheus endpoint"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "ClickHouse → Server engine"
local_stack: "not present — local-stack runs single-node with no Keeper"
---

# ClickHouseKeeperNoLeader

## Meaning

```promql
(count(ClickHouseAsyncMetrics_KeeperIsLeader == 1) OR on() vector(0)) == 0
```

The 3-node ClickHouse Keeper quorum has **no leader**. Without a leader, raft
cannot commit, so replicated DDL and replication bookkeeping stop.

Note the `OR on() vector(0)`. That is deliberate and load-bearing: it makes the
alert fire when the Keeper series **disappear entirely**, not only when they
report zero. Without it, losing the whole quorum would produce silence. It also
means that a broken scrape of all three Keeper pods fires this alert.

Healthy reads exactly `1` — one leader, two followers.

## Impact

Replicas keep serving **reads**. Inserts fail at once or after a few retries,
because each insert into a replicated table commits in Keeper. When the Keeper
session expires, the replica also goes **readonly**
([ClickHouseReadonlyReplica](ClickHouseReadonlyReplica.md)). The OTel exporter then
queues, retries and finally drops.

The `otel` database is `ENGINE = Replicated`, so its table DDL propagates through
Keeper. With no leader, the `clickhouse-schema` Job cannot create anything and a
replica joining fresh cannot initialise its tables.

## Diagnosis

```bash
kubectl get chk -n monitoring keeper
kubectl get pods -n monitoring -l clickhouse-keeper.altinity.com/chk=keeper -o wide
for i in 0 1 2; do
  echo "--- keeper $i"
  kubectl logs -n monitoring chk-keeper-keeper-0-$i-0 -c clickhouse-keeper --tail=200 | grep -iE 'raft|leader|election'
done
```

From the server side — the column names are valid on 26.11:

```sql
DESCRIBE TABLE system.zookeeper_connection;
SELECT name, host, is_expired, session_timeout_ms, session_uptime_elapsed_seconds
FROM system.zookeeper_connection;
```

`is_expired = 1` is what turns a replica readonly. `session_timeout_ms` is
`30000` (30 seconds) by default. The alert waits 5 minutes, so the sessions have
normally expired before it fires.

### PromQL

```promql
(count(ClickHouseAsyncMetrics_KeeperIsLeader == 1) OR on() vector(0)) == 0
count(ClickHouseAsyncMetrics_KeeperIsLeader)          # should be 3 — fewer means pods are gone
max(ClickHouseAsyncMetrics_KeeperSyncedFollowers)     # healthy >= 2
```

## Mitigation

1. Quorum needs 2 of 3. Count the running keeper pods first — with only one up,
   no election can complete and the fix is to get a second back, not to restart
   the survivor.
2. Restart the pod that is unhealthy, not the leader-less quorum wholesale.
   Never delete a Keeper PVC to recover: it holds the raft log and the replication
   metadata.
3. `clickhouse-keeper-local` is a **separate Flux wave** that `clickhouse-local`
   depends on, precisely so the CHI is never applied before Keeper exists. If
   both are being created, order matters and waiting is correct.
4. The CHI references the CHK **by name** and resolves it **once**, failing open:
   if Keeper was absent at resolve time the rendered config gets an empty
   `<zookeeper>` and never re-resolves. If Keeper is healthy but servers still
   cannot reach it, check that the servers actually have keeper endpoints in
   their config. A restart of the server pods does not render it again. Only an
   operator reconcile does:
   `kubectl -n monitoring rollout restart deploy/clickhouse-operator-altinity-clickhouse-operator`.

## Escalation

Critical. Writes to the `otel` tables have already stopped when this fires. The
collector retries a batch for at most 5 minutes and then drops it, so data is being
lost now.

## Related

- [ClickHouseKeeperQuorumDegraded](ClickHouseKeeperQuorumDegraded.md) — the
  warning that usually precedes this.
- [ClickHouseReadonlyReplica](ClickHouseReadonlyReplica.md) — the consequence.
- [ClickHouseZooKeeperExceptions](ClickHouseZooKeeperExceptions.md) — the
  server-side symptom of Keeper trouble.
