---
type: runbook
severity: critical
source: homelab-extra
clusters: "`platform-db`, `product-db`, `product-db-replica`"
grafana: CloudNativePG
verified: "2026-12-30 homelab@d83c9651"
---

# CnpgClusterFenced

## Meaning

`cnpg_collector_fencing_on == 1` for **1 minute** — one **instance** is fenced. The
alert label `pod` names it. CNPG has shut down PostgreSQL in that pod and keeps the
pod running, so that the data does not change. The pod is not Ready.

The annotation `cnpg.io/fencedInstances` on the `Cluster` controls fencing. A person
sets it (`kubectl cnpg fencing on`). CNPG sets it itself for a cold volume-snapshot
backup, which this platform does not use, and when it changes a running cluster
into a replica cluster.

## Impact

| Fenced | Effect |
|---|---|
| The primary | All connections through `-rw` fail, reads and writes. CNPG does **not** fail over. Standbys still answer reads on `-ro` |
| One standby | The cluster has one less standby. Applications continue |
| Both standbys | Each `COMMIT` on the primary waits (`dataDurability: required`) |
| `*` (all) | Full outage of the cluster |

A fenced instance does not refresh its other metrics, so do not trust them.

## Diagnosis

```bash
# Which instances are fenced
kubectl get cluster -n "$NAMESPACE" "$CLUSTER" \
  -o jsonpath='{.metadata.annotations.cnpg\.io/fencedInstances}{"\n"}'
kubectl get cluster -n "$NAMESPACE" "$CLUSTER" -o jsonpath='{.status.currentPrimary}{"\n"}'
# Needs the cnpg plugin
kubectl cnpg status "$CLUSTER" -n "$NAMESPACE"
kubectl logs -n cloudnative-pg -l app.kubernetes.io/name=cloudnative-pg --tail=100
```

Check recent operator actions, failed failovers, or manual `kubectl cnpg fencing` commands.

## Mitigation

1. **Do not unfence blindly** — understand why fencing was applied (CNPG
   failure modes docs).
2. Follow [Emergency recovery](emergency-recovery.md)
   with IC approval.
3. After root cause fixed, lift the fence. PostgreSQL then starts again on the same
   data. A fenced primary returns as the primary.

   ```bash
   # One instance
   kubectl cnpg fencing off "$CLUSTER" <instance> -n "$NAMESPACE"
   # All instances. Use this form when the annotation is ["*"]
   kubectl cnpg fencing off "$CLUSTER" "*" -n "$NAMESPACE"
   # Without the plugin: remove the annotation, which lifts every fence
   kubectl annotate cluster "$CLUSTER" -n "$NAMESPACE" cnpg.io/fencedInstances-
   ```

## Escalation

**P0** if the primary or both standbys are fenced, else **P1** — coordinated with database recovery owner; never unfence without IC
go/no-go.
