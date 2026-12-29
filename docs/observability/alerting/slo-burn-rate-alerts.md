---
type: explanation
summary: "Burn-rate alerts fire when a service consumes its error budget too quickly."
verified: "2026-12-29 homelab@195d426b"
---

# SLO burn-rate alerts

SLO burn-rate alerts are **Layer 2** of the [two-layer alerting strategy](./README.md). Sloth generates their recording rules from `PrometheusServiceLevel` CRDs, the `slo` chart and `slo-alerts.yaml` emit the alerts, and VMAlert evaluates both against VMSingle. For the *concept* (why burn rate, what an error budget is) read [SLO fundamentals](../../reliability/slo/fundamentals.md) first.

## How it works

### The method: multi-window, multi-burn-rate

Two failure modes need different sensitivity:

| Mode | Signature | Right detector |
|---|---|---|
| **Sudden** outage | 5xx jumps from 0 → 90% in seconds | Short window (5 min), high burn rate |
| **Slow** degradation | 5xx drifts up over hours | Long window (6 h to 3 d), moderate burn rate |

A single threshold on a single window can't satisfy both: pick a low threshold and you flap; pick a high one and you miss the slow burn. The **multi-window multi-burn-rate** pattern from Google SRE Workbook ch. 5 AND-gates a short window with a long window so each alert needs *both* time scales to agree before firing.

### Burn rate, in one line

```text
burn_rate = (actual error fraction during window) / (1 - SLO objective)
```

`burn_rate = 1` means "you'll burn the whole 30-day budget exactly at day 30". `burn_rate = 14.4` means "you'll burn it in `30/14.4 ≈ 2 days`".

### Why exactly 14.4× and 6×?

Numbers come from the workbook and are calibrated for a **30-day** SLO window:

| Severity | Long window | Short window | Burn rate | Budget consumed if it persists for the full long window | Time-to-exhaustion if rate stays |
|---|---|---|---|---|---|
| **Page** | 1 h | 5 min | **14.4×** | 2% of 30-day budget in 1 h | ~2 days |
| **Page** | 6 h | 30 min | **6×** | 5% of 30-day budget in 6 h | 5 days |
| **Ticket** | 1 d | 2 h | **3×** | 10% of 30-day budget in 1 d | 10 days |
| **Ticket** | 3 d | 6 h | **1×** | 10% of 30-day budget in 3 d | 30 days |

Either row of a severity is enough to fire it. The short window confirms the burn is happening *right now*: both windows of a row must be over the threshold.

For a deeper derivation see the SRE Workbook chapter on alerting on SLOs, linked under [External references](#external-references). Sloth implements the "Multiwindow, Multi-Burn-Rate Alerts" variant.

### What Sloth generates per SLO

Each `PrometheusServiceLevel` produces a `PrometheusRule` containing **recording rules**; the **2 alerts per SLO** are emitted beside it with a minimum-events guard (see [Minimum-events guard](#minimum-events-guard)). With 10 HTTP services (inventory opts out of the chart SLOs) covered by 2 SLOs each (availability and latency), inventory by 2 gRPC SLOs, and Keycloak by 2 hand-written identity SLOs (`login-availability`, `auth-latency`), that is **24 SLOs / 48 alerts**.

### Minimum-events guard

A ratio over a handful of events is not a burn rate. On an idle Kind cluster,
3 slow requests out of 8 in six hours paged `CheckoutHighLatency` and failed the
K5.8 gate. Sloth v0.16's `PrometheusServiceLevel` has no field for a minimum
event count (the only alert option is `disable`). The platform therefore splits
the work:

- **Sloth** keeps the SLIs and every recording rule, so the error budget and the
  SLO dashboards are exact. `pageAlert` and `ticketAlert` are `disable: true`.
- **The alerts** are emitted elsewhere with the names, labels (`severity`,
  `sloth_severity`, `channel`, `category`, `service`) and annotations Sloth would
  have generated. The expression is Sloth's own: page 14.4× over 5m and 1h, or 6×
  over 30m and 6h; ticket 3× over 2h and 1d, or 1× over 6h and 3d.
- **One addition:** each arm also requires at least `N` events in its long
  window, counted on the SLO's own total counter
  (`and on() sum(increase(<total>[<long window>])) >= N`). `N` defaults to 10.
  Below it, one event moves the ratio by more than 10 points.

| SLOs | Where the alerts live | `N` |
|---|---|---|
| 10 HTTP services × 2 | `slo` chart `templates/prometheusrule.yaml` (`<service>-slo-burn`) | `minEvents` (10) |
| inventory × 2, keycloak × 2 | `sloth/slo-alerts.yaml` | 10 |

`sloth_id`, `sloth_slo` and `sloth_service` survive on the result series, so the
Alertmanager routes and inhibitions that match them are unchanged. Accepted
trade-off: below 10 events in an hour the 14.4× arm stays silent, and below 10 in
six hours no page can fire; the ticket arms (1d and 3d long windows) still catch a
sustained problem.

### Recording rules (per SLO, per window)

```promql
# Sliding-window SLI error ratio over 5m / 30m / 1h / 2h / 6h / 1d / 3d
slo:sli_error:ratio_rate5m{sloth_service="user", sloth_slo="availability"}
slo:sli_error:ratio_rate1h{sloth_service="user", sloth_slo="availability"}
slo:sli_error:ratio_rate6h{sloth_service="user", sloth_slo="availability"}

# Budget and objective metadata
slo:current_burn_rate:ratio{sloth_service="user", sloth_slo="availability"}
slo:period_error_budget_remaining:ratio{sloth_service="user", sloth_slo="availability"}
slo:objective:ratio{sloth_service="user", sloth_slo="availability"}
```

### The 2 alerts (Sloth default labels)

Each SLO has exactly two alert rules, one per severity, under one alert name:

| Alert name pattern | Severity label | Arms (short / long window) | Wakes you up? |
|---|---|---|---|
| `<Service>HighErrorRate` (page) | `severity: page` | 14.4× over 5m / 1h, or 6× over 30m / 6h | **Yes** |
| `<Service>HighErrorRate` (ticket) | `severity: ticket` | 3× over 2h / 1d, or 1× over 6h / 3d | No: business-hours follow-up |

The name tells the SLO:

| SLO | Alert name (default) | What it means |
|---|---|---|
| Availability | `<Service>HighErrorRate` | 5xx fraction is burning the availability budget |
| Latency | `<Service>HighLatency` | Fraction of requests slower than 500 ms is burning the latency budget |

(Names are configurable through `alertNames` in the `slo` chart values; defaults above match the chart at the time of writing.)

### Standard alert labels and annotations

Every burn-rate alert carries:

| Field | Source | Used for |
|---|---|---|
| `sloth_service` | `PrometheusServiceLevel.spec.service`, through the recording rule | Dashboards, Karma filter |
| `sloth_slo` | SLO name (`availability` / `latency`, or the inventory and Keycloak names) | Karma filter, inhibition |
| `sloth_severity` | `page` or `ticket` | Inhibition in VMAlertmanager |
| `severity` | mirrors `sloth_severity` | VMAlertmanager standard label |
| `channel`, `category`, `service` | the rule itself | Filtering; `service` is the inhibition key |
| `title`, `summary`, `description` | annotations written in the rule | Alert payload |

## Per-service overrides

SLOs are wired through the `slo` Helm chart, one `<service>-slo` HelmRelease per service. See [`getting-started.md`](../../reliability/slo/getting-started.md) for the full flow. Alert behaviour is controlled by these values:

```yaml
labels:                       # labels on the PrometheusServiceLevel, not on the alerts
  team: platform
  env: monitoring
availability:
  objective: 99.5             # moves the absolute error rate each burn rate stands for
latency:
  objective: 95.0
  threshold: "0.5"            # 500 ms — the bucket le="..."
alertNames: {}                # override the default alert names
minEvents: 10                 # guard: requests needed in each arm's long window
tiers: [...]                  # page/ticket arms and channels; Sloth's 30-day defaults
```

**Tightening the SLO** (e.g. `99.5 → 99.9`) **automatically tightens the alerts**: the burn-rate maths is anchored on `1 - objective`, so 14.4× of a smaller error budget triggers on a smaller absolute error rate. You don't (and shouldn't) hand-edit the burn-rate thresholds.

To change `severity` or `channel` on the alerts, set `tiers` in the chart values. The other alert labels are fixed in the chart template. Do not edit Sloth's output (it gets regenerated).

## Where to see firing alerts

The platform exposes alerts at every layer of the pipeline. Use whichever fits the situation:

| Tool | URL | Best for |
|---|---|---|
| **Karma** | [karma.duynh.me](https://karma.duynh.me) | The on-call view: groups, silences, history, multi-AM aggregation. **Scaled to 0** locally: `kubectl scale deploy/karma -n monitoring --replicas=1` first |
| **VMAlert UI** | [vmalert.duynh.me](https://vmalert.duynh.me) | Inspect rule definitions, evaluation timing, last error |
| **Sloth UI** | [slo.duynh.me](https://slo.duynh.me) | SLO-centric view: which SLOs are over budget, SLI chart, burn chart. **Scaled to 0** locally: `kubectl scale deploy/sloth-ui -n monitoring --replicas=1` first |
| **Grafana** | [grafana.duynh.me](https://grafana.duynh.me) | Dashboards in the `SLO` folder: overview (grafana.com 14643) and detail (grafana.com 14348) |
| **VMSingle (vmui)** | [vmui.duynh.me/vmui](https://vmui.duynh.me/vmui) | Ad-hoc PromQL on `slo:*` recording rules |

For routing semantics (group_by, receivers, silences) see [`README.md`](./README.md) (the alerting overview). VMAlertmanager sends `severity: critical` and `page` to `slack-critical` and everything else, including `ticket`, to `slack-default`; the `slack_api_url` is a placeholder pending secret injection, and PagerDuty is planned.

## On-call handling

When a burn-rate alert fires, work the problem in this order:

### Page alert (`severity=page`): wake-up

1. **Acknowledge** within 5 minutes with a short silence in Karma. It stops the repeat notifications. Karma's one-click acknowledgement is off by default and not enabled here.
2. **Identify scope**:
   - Open Sloth UI → service detail. Is *one* SLO burning, or both? Is *one* service burning, or many?
   - One service, one SLO → a code/dependency issue specific to that path.
   - All services, availability SLO → infra-wide (gateway, network, DB, control plane).
3. **Correlate with deploys / config changes**:
   - Flux UI ([ui.duynh.me](https://ui.duynh.me)): recent reconciliations.
   - Service repo Git log around the burn start time.
4. **Drill into Layer-1 alerts** for the same service in Karma. `MicroserviceHighErrorRate`, `MicroserviceHighLatencyP95` etc. usually point at the proximate cause faster than the SLO alert.
5. **Mitigate**, then **silence** the SLO alert in Karma with a clear comment + expiry. Don't leave silences open-ended.

### Ticket alert (`severity=ticket`): next business hours

1. Confirm the burn is real (Sloth UI → SLI chart). Transient bumps that didn't hit page severity can resolve on their own.
2. If the trend continues, file a ticket and treat it as planned reliability work.
3. Check [`error-budget-policy.md`](../../reliability/slo/error-budget-policy.md): if the budget is below 20%, follow the policy gates on deploys.

### Per-SLI starter checks

The panels are on the [Microservices (OTel) dashboard](../grafana/dashboard-reference.md).

| SLO | First Grafana panel | First PromQL query |
|---|---|---|
| Availability | "Server Error Rate by Method and Endpoint (5xx)" | `sum by(http_route)(rate(http_server_request_duration_seconds_count{app="<svc>",http_response_status_code=~"5.."}[5m]))` |
| Latency | "Response time 95th percentile" | `histogram_quantile(0.95, sum by(le,http_route)(rate(http_server_request_duration_seconds_bucket{app="<svc>"}[5m])))` |

## Testing and verification

### Confirm the rules exist after you enable an SLO

```bash
# PrometheusServiceLevel reconciled OK
kubectl get prometheusservicelevel -A
kubectl get prometheusservicelevel <svc>-slo -n monitoring   # GEN OK = true

# Sloth generated the recording-rule PrometheusRule
kubectl get prometheusrule -n monitoring -l app.kubernetes.io/managed-by=sloth

# The chart emitted the burn-rate alerts
kubectl get prometheusrule <svc>-slo-burn -n monitoring

# VM Operator converted both to VMRules
kubectl get vmrule -n monitoring | grep -E '<svc>-slo'
```

### Confirm VMAlert picked it up

Open [vmalert.duynh.me](https://vmalert.duynh.me) and search for the alert name (`<Service>HighErrorRate` etc.). You should see the rule, the last evaluation timestamp, and the current value.

### Force the alert to fire (synthetic load)

Real traffic is the safest source. If you need to synthesise traffic for testing burn-rate alerts, generate it ad-hoc against the public endpoints via the edge. **Do not** invent endpoints (`/api/error`, `/api/slow`): none exist in the services. To exercise the availability SLO, target a real handler and induce errors via fault injection or by toggling a feature flag.

### Test the routing without real traffic

The commands below send a fake alert directly to VMAlertmanager through a port-forward, then open Karma. With no `endsAt`, the alert resolves on its own after `resolve_timeout` (5 minutes).

```bash
# Send a fake alert directly to VMAlertmanager
kubectl -n monitoring port-forward svc/vmalertmanager-victoria-metrics 9093 &

curl -X POST http://localhost:9093/api/v2/alerts -H 'Content-Type: application/json' -d '[{
  "labels": { "alertname": "UserHighErrorRate", "severity": "page", "sloth_service": "user", "sloth_slo": "availability" },
  "annotations": { "summary": "synthetic test" }
}]'

# Verify in Karma
open https://karma.duynh.me
```

## On this platform

| Object | File |
|---|---|
| Keycloak identity SLOs (`login-availability`, `auth-latency`), hand-written | [`kubernetes/infra/configs/observability/sloth/keycloak-login-slo.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/keycloak-login-slo.yaml) |
| Inventory gRPC SLOs (`grpc-availability`, `reserve-latency`), hand-written | [`kubernetes/infra/configs/observability/sloth/inventory-grpc-slo.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/inventory-grpc-slo.yaml) |
| Alerts for inventory × 2 and keycloak × 2 | [`kubernetes/infra/configs/observability/sloth/slo-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/sloth/slo-alerts.yaml) |
| Alerts for the 10 HTTP services × 2 (`<service>-slo-burn`) | `templates/prometheusrule.yaml` in the [`slo` Helm chart](https://github.com/duynhlab/helm-charts/tree/main/charts/slo) |

## Limits

| Item | Limit |
|---|---|
| Traffic volume | **Burn-rate maths assumes a stable traffic volume.** At very low RPS one bad request can blow the short-window burn rate. The [minimum-events guard](#minimum-events-guard) keeps an arm silent until its long window holds at least 10 events; above that, low traffic can still be noisy. |
| Mixed-traffic services | **Mixed-traffic services** (background jobs piggybacking on the same `http_server_request_duration_seconds`) pollute the SLI. Filter at the SLI level (`http_route!~"…"`) if needed. |
| SLI window | **The objective is over 30 days, but VMSingle keeps 7 days of data.** The 30-day error ratio and the remaining budget are therefore computed from at most the last 7 days here. A burn older than that no longer counts. The alert windows (up to 3 days) are not affected. |
| Notification delivery | **Notification delivery is pending.** VMAlertmanager has `slack-default`/`slack-critical` receivers wired, but `slack_api_url` is a placeholder. Until it is set (via External Secrets / OpenBAO), a page alert is visible only in Karma, VMAlert and Grafana. Track via the [Future Roadmap in `alerting/README.md`](./README.md#future-roadmap). |
| VMAlert UI | **The VMAlert UI** shows rule definitions and their state only; for live SLI shape, prefer the Sloth UI or Grafana SLO dashboards. |

## Related

### On this site

- [SLO fundamentals](../../reliability/slo/fundamentals.md): concepts (read first if unfamiliar)
- [SLO system overview](../../reliability/slo/README.md): architecture and SLI queries
- [Error Budget Policy](../../reliability/slo/error-budget-policy.md): deploy gates
- [Alerting overview](./README.md): Layer 1 + Layer 2 pipeline
- [Microservices runbooks](../../runbooks/services/README.md): Layer-1 per-alert investigation

### External references

- [Google SRE Workbook: Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/): origin of the method
- [Sloth](https://github.com/slok/sloth): generator details and alert overrides (the sloth.dev docs site no longer serves the alerts page)
- [sloth.dev](https://sloth.dev): the Sloth site
