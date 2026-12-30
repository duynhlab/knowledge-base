---
type: runbook
severity: critical
category: workflow
source: "`kubernetes/infra/configs/temporal/prometheusrule.yaml`"
metrics: "`up{job=~\".*temporal.*\"} == 0`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Observability → Temporal — Workflows & Activities (row \"Server\") · Temporal Web (`temporal.duynh.me`)"
local_stack: "the scrape is present (job `temporal`); the rule is not loaded there"
---

# TemporalServerDown

## Meaning

A target of the Temporal namespace has failed its scrape for 5 minutes. The regex
matches **five jobs**. Four are server roles and one is not:

| Job | Role |
|---|---|
| `temporal-frontend-headless` | The gRPC entry point every worker and client talks to |
| `temporal-history-headless` | Owns the 512 history shards and all workflow state |
| `temporal-matching-headless` | Task queues; also registers worker deployment versions |
| `temporal-worker-headless` | Temporal's **own system worker**, not an application worker |
| `temporal-worker-controller-metrics-service` | The Worker Controller, which is not part of the server. Read the `job` label before you call it a server outage |

The rule has no `absent()` half. If a Service or its pods are gone, the target
disappears and nothing fires. Count the jobs (below) when you suspect that.

The application workers (`checkout-worker`, `order-worker`) are deliberately
**not** matched — their metrics arrive by OTLP without a `temporal-*` job label.

## Impact

Depends entirely on which component, and they are not equivalent:

- **frontend** — nothing can reach Temporal. Workers cannot poll, `checkout` and
  `order` cannot start workflows.
- **history** — workflow state is unavailable; running workflows stall. The most
  damaging of the four.
- **matching** — task dispatch stops; workers poll into silence.
- **worker** (system) — Temporal's internal workflows stop. New worker versions
  cannot be registered or promoted, so worker rollouts stall. Least urgent, and
  easy to misread as an application worker outage.
- **Worker Controller** — workflows keep running. New worker versions are not
  rolled out and drained ones are not removed.

Workflows are durable: a component returning restores progress rather than
losing it. What is lost is time, and any activity that times out meanwhile.

## Diagnosis

```bash
kubectl get pods -n temporal -o wide
kubectl describe pod -n temporal <pod> | tail -30
kubectl logs -n temporal <pod> --tail=50
kubectl logs -n temporal <pod> --previous --tail=50   # only after a restart
kubectl get cluster -n platform platform-db           # the server cannot start without it
```

### The failure this platform actually sees on a cold bring-up

Every component crashlooping at once with:

```text
sql schema version compatibility check failed:
  pq: relation "schema_version" does not exist
```

is **not** an outage. The services start before the `temporal-schema-…` Job has
created the schema and exit 1; they succeed on retry once it completes. Expect 2
to 4 restarts on each of frontend, history, matching and worker during a cold
`make up`. Confirm with `reason: Error` and `exitCode: 1` — not `OOMKilled`:

```bash
kubectl get pods -n temporal -o jsonpath='{range .items[*]}{.metadata.name}{"  "}{.status.containerStatuses[0].lastState}{"\n"}{end}'
```

### PromQL

```promql
up{job=~".*temporal.*"} == 0
count by (job) (up{job=~".*temporal.*"})   # five jobs, one target each
```

## Mitigation

1. **Cold bring-up, schema race** → wait for the schema Job to complete
   (`kubectl get jobs -n temporal`). No action needed.
2. **Crashloop with another reason** → read the log; check
   [FluxHelmReleaseNotReady](../gitops/FluxHelmReleaseNotReady.md), since Temporal
   is a HelmRelease.
3. **Pod running but unscraped** → this is a monitoring failure, not an outage.
   Check the ServiceMonitor and whether the pod's metrics port answers.
4. **history specifically** → give it room. It carries all 512 shards and has a
   memory limit of 1Gi for that reason; the other roles have 512Mi. Change
   `server.history.resources` in
   `kubernetes/infra/controllers/temporal/helmrelease.yaml`.

## Escalation

Critical. Name the component when you escalate — "Temporal is down" is five
different incidents with different urgencies, and history is the one that
matters most.

## Related

- [TemporalServiceErrorRateHigh](TemporalServiceErrorRateHigh.md) — degraded
  rather than absent.
- [TemporalPersistenceErrorRateHigh](TemporalPersistenceErrorRateHigh.md) — the
  database-facing cause that often precedes a component failing.
- [FluxHelmReleaseNotReady](../gitops/FluxHelmReleaseNotReady.md)
