---
type: runbook
severity: critical
source: "operator-health (global singleton, ns `cloudnative-pg`)"
verified: "2026-12-30 homelab@d83c9651"
---

# CNPGOperatorDown

## Meaning

`up{namespace="cloudnative-pg", job=~".*cloudnative-pg.*"} == 0` for **5 minutes** —
an operator pod exists, but its metrics endpoint does not answer.

If there is no operator pod at all, the `up` series disappears and this alert does
**not** fire.

## Impact

No cluster reconciliation — failovers, backup jobs, scaling, and recovery may not
run. Existing Postgres processes continue until next failure needing operator.

The operator also serves the admission webhooks (`failurePolicy: Fail`). While it
is down, the API server refuses changes to CNPG objects, so `databases-local` can
fail to reconcile.

## Diagnosis

```bash
kubectl get pods -n cloudnative-pg
kubectl describe pod -n cloudnative-pg -l app.kubernetes.io/name=cloudnative-pg
kubectl logs -n cloudnative-pg -l app.kubernetes.io/name=cloudnative-pg --tail=100
# After a restart: the log of the container that stopped
kubectl logs -n cloudnative-pg -l app.kubernetes.io/name=cloudnative-pg --previous --tail=100
flux get helmrelease -n cloudnative-pg
```

## Mitigation

1. Read why the container stopped (`OOMKilled`, a failed probe, an error in the
   log) and fix that cause.
2. If the process hangs, restart it:
   `kubectl rollout restart deployment/cloudnative-pg -n cloudnative-pg`. This does
   not restart the databases.
3. If the Deployment is missing or wrong:
   `flux reconcile helmrelease cloudnative-pg -n cloudnative-pg`.
4. If the pod is healthy, check the scrape: PodMonitor `cloudnative-pg` in
   `cloudnative-pg`.

## Escalation

**P1** — page platform on-call; clusters may be stable short-term but cannot self-heal.
