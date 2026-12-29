---
type: explanation
summary: "The primer connects service indicators, objectives and agreements to error budgets and burn rates."
verified: "2026-12-29 homelab@3bf76ae5"
---

# SLO fundamentals

This page is a plain-English primer on SLA, SLO, SLI, error budget and burn rate, written against the platform's stack: Sloth v0.16.0, VictoriaMetrics and the Go services. Read it before the [setup guide](./getting-started.md) and the [SLO system overview](./README.md). It leaves the alerting math to [SLO burn-rate alerts](../../observability/alerting/slo-burn-rate-alerts.md) and the policy to the [error budget policy](./error-budget-policy.md).

## Why it exists

You cannot ship "100% uptime": networks drop packets, kernels panic, GC pauses happen. Trying to is infinitely expensive and **kills feature velocity**, because every change is a risk to perfection. SRE flips the question:

*How much unreliability can our users tolerate before they care?*

That tolerable amount becomes the **error budget**. As long as you stay inside it, you ship features. When you bust it, you slow down and stabilise. SLOs make that trade-off **explicit and measurable** instead of a tribal argument between Dev and Ops.

## How it works

| Term | What it is | Owns | Platform example |
|---|---|---|---|
| **SLI** | A *measurement*. A number between 0 and 1 (or %) that says "what fraction of events succeeded?" | Engineering | `successful_requests / total_requests` for `user` |
| **SLO** | A *target* on an SLI over a *window*. Internal commitment. | Engineering + Product | `availability >= 99.5%` over rolling 30 days |
| **SLA** | A *contract* with an external party. Usually weaker than the SLO and has financial / legal consequences. | Legal + Sales | We don't have one: internal platform |
| **Error Budget** | `1 - SLO`. The acceptable failure quota inside the window. | SRE + Product | `0.5%` of 30 days = 3.6 hours of "down" |
| **Burn Rate** | How fast you are spending the budget *right now*, normalised so `1x` = "you'll exhaust it exactly at the end of the window" | Alerts | `14.4x` → budget gone in ~2 days, page someone |

If you remember nothing else: **SLI is what you measure, SLO is the line you draw, error budget is the room between them, burn rate is how fast you're eating that room.**

## Agreements, objectives and indicators

```mermaid
flowchart LR
    SLI["SLI<br/>(measurement)<br/>e.g. 99.7% non-5xx"]
    SLO["SLO<br/>(internal target)<br/>e.g. >= 99.5%"]
    SLA["SLA<br/>(external contract)<br/>e.g. >= 99.0% or refund"]

    SLI -->|aggregated over window<br/>compared to target| SLO
    SLO -->|relax + add penalty| SLA

    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    class SLI metric;
    class SLO data;
    class SLA external;
```

**Hard rule:** `SLA target < SLO target < 100%`. The SLO must be *stricter* than the SLA so that you have a buffer to detect and fix problems before you owe a customer money.

This platform is internal: we maintain SLOs only. There is no SLA.

## Choosing an SLI

A good SLI is a **ratio of good events to total events**, evaluated over a window. The "ratio" form is what Sloth (and Google's burn-rate maths) require.

### The four classics (Google "Golden Signals")

| Type | Good event | Bad event | Use for |
|---|---|---|---|
| **Availability** | HTTP 2xx/3xx/4xx | HTTP 5xx | Anything served over HTTP |
| **Latency** | response < threshold | response >= threshold | User-facing requests |
| **Quality** | request returned full data | request returned degraded data | Search, recommendations |
| **Throughput** | message processed | message dropped | Async / streaming |

### Platform SLIs

The ten HTTP services share the OTel semantic convention metric `http_server_request_duration_seconds`, which `otelgin` emits (see [Tracing architecture](../../observability/tracing/architecture.md)). From it come **2 SLIs per service**:

| SLI | Good = | Bad = | PromQL skeleton |
|---|---|---|---|
| **Availability** | not 5xx | 5xx | `count{http_response_status_code=~"5.."}` / `count` |
| **Latency** | served in < 500 ms | took >= 500 ms | `(count - bucket{le="0.5"})` / `count` |

inventory has two gRPC SLIs instead, and Keycloak has two of its own.

(Full PromQL forms are in the [service SLO reference](./service-slos.md#sli-queries-promql).)

### Why a *ratio* over a window, not "current p95"?

Because **error budgets need to add up**. If your SLI is "p95 right now", two consecutive windows where it's marginally bad don't accumulate into anything you can budget against. Ratios do:

1,000 requests and 3 were errors → SLI in this window = 99.7%. Tomorrow, 1,000 / 5 errors → 99.5%. Add the windows: 2,000 / 8 errors → 99.6%. The maths composes.

## Setting an SLO

```text
SLO = "X% of events should be good, measured over window W"
```

For us: **99.5% of `user` requests must be non-5xx, measured over a rolling 30-day window.**

Two knobs:

1. **The objective (`X%`)**: start lower than feels right. 99.5% is a fine starting point for a non-payment-critical HTTP service. 99.99% sounds aspirational and turns into background pain as soon as a noisy neighbour blips. Tighten *only after* you've consistently beaten the looser target for two cycles.
2. **The window (`W`)**: short windows are noisy (one bad lunch hour blows your whole budget); long windows are sluggish to react. **30 days rolling** is the industry default and what we use.

### The 99.x cheatsheet (per 30 days)

| SLO | Error budget | "Allowed downtime" / 30 d |
|---|---|---|
| 99% | 1% | **7.2 hours** |
| 99.5% | 0.5% | 3.6 hours |
| 99.9% | 0.1% | 43 minutes |
| 99.95% | 0.05% | 21.6 minutes |
| 99.99% | 0.01% | 4.3 minutes |
| 99.999% | 0.001% | **26 seconds** |

Each extra 9 costs roughly **10× more engineering** for ~10× less budget. Do not chase 9s for fun.

## Error budgets

**Error budget = `1 - SLO`**, expressed as the share of bad events you're allowed.

### Two ways to look at it

1. **As time** (intuitive but only correct for availability): "we may be down 3.6 h / month".
2. **As events** (always correct): "out of 10 M requests this month, 50 K may fail".

For latency SLIs the *event* view is the only honest one: it doesn't matter when the slow requests happened, only how many.

### What the budget unlocks

The budget is a **policy lever**, not a vanity stat. The platform policy lives in [error budget policy](./error-budget-policy.md). Summary:

| Budget remaining | What changes |
|---|---|
| > 50% | Ship freely. |
| 20–50% | Deployments require approval; risky features may wait. |
| 10–20% | Deployments are paused; work goes to stability. |
| < 10% | All deployments are blocked; emergency response and rollback only. |

### Reading it from VictoriaMetrics

Sloth records the remaining budget of the period with a recording rule:

```promql
slo:period_error_budget_remaining:ratio{sloth_service="user", sloth_slo="availability"}
```

`1.0` = budget untouched. `0.0` = budget exhausted. Negative = SLO already missed.

## Burn rate

Burn rate is the **multiplier on your steady-state spend**. By construction:

```text
burn_rate = (actual error fraction in the lookback window)
            ─────────────────────────────────────────────
                 (target error fraction = 1 - SLO)
```

* `burn_rate = 1` → you're spending the budget exactly at the rate it replenishes; you'll exit the 30-day window with budget = 0.
* `burn_rate = 14.4` → you'll burn the **whole 30-day budget in `30 / 14.4 ≈ 2 days`**. Wake someone up.
* `burn_rate = 6` → you'll burn the whole budget in `30 / 6 = 5 days`. Held over 6 hours, this still pages.
* `burn_rate = 3` → 10 days left. Open a ticket.

### Worked availability example

`user` SLO: availability 99.5% (target error fraction `0.005`).

* In the last hour, `user` returned `7.5%` 5xx.
* Burn rate = `0.075 / 0.005` = **15×**.
* Time-to-exhaustion if it stays this bad: `30 days / 15 = 2 days`.

That's exactly the regime the **page** alert is calibrated for (see next section).

### Why use burn rate for 5xx alerts?

Because 7.5% 5xx is catastrophic for `user` (99.5% target → budget evaporates in 2 d), but only a 1.5× burn for an experimental endpoint with a 95% SLO. That still overspends the budget if it lasts all month, but it is far below the paging threshold. Burn rate **normalises by the target** so the same threshold works everywhere.

## Multi-window burn-rate alerts

Two failure modes you must distinguish:

| Failure mode | Looks like | Detect with |
|---|---|---|
| **Sudden** | Outage at 14:03; 5xx spikes from 0 to 90% | **Short window** (5 min) + **high burn rate** (≥14.4×) |
| **Slow** | Memory leak; 5xx drift from 0.1 → 1.5% over a day | **Long window** (6 h to 3 d) + **moderate burn rate** (1× to 6×) |

A single threshold can't satisfy both: low threshold = noisy, high threshold = misses slow burns. The standard answer is **several thresholds, each AND-gated across two windows** so you get both fast detection *and* low false positives.

| Alert | Short window | Long window | Burn rate | What it means |
|---|---|---|---|---|
| **Page** | 5 min | 1 h | 14.4× | Will exhaust 30-day budget in ~2 days. Wake somebody. |
| **Page** | 30 min | 6 h | 6× | Will exhaust in 5 days. Still wake somebody. |
| **Ticket** | 2 h | 1 d | 3× | Will exhaust in 10 days. Fix in business hours. |
| **Ticket** | 6 h | 3 d | 1× | Will exhaust exactly at the end of the window. Fix in business hours. |

Both windows of a row must agree the budget is burning before the alert fires, and either row of a severity is enough. That is what kills false positives without sacrificing speed.

Sloth generates the recording rules behind these alerts. The alerts themselves come from the `slo` Helm chart, and from one hand-written rule file for inventory and Keycloak, because each row also needs a minimum number of events. Numbers and on-call procedure are in
[SLO burn-rate alerts](../../observability/alerting/slo-burn-rate-alerts.md).

## On this platform

The platform uses **two alerting layers** on purpose:

```mermaid
flowchart LR
    L1["Layer 1 — Threshold alerts<br/>e.g. MicroserviceDown,<br/>P95 latency > 1 s"] --> R1["Catch obvious failure<br/>(seconds-to-minutes)"]
    L2["Layer 2 — SLO burn-rate alerts<br/>page (14.4x, 6x) + ticket (3x, 1x)"] --> R2["Catch slow degradation<br/>that eats the budget"]

    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class L1,L2 metric;
    class R1,R2 platform;
```

**They're not redundant.** Threshold alerts answer *"is something broken right now?"*. SLO alerts answer *"are we on track to break our promise to users this month?"*. You need both.

Full layering and pipeline diagrams: [Alerting overview](../../observability/alerting/README.md).

### Common pitfalls

| Pitfall | Why it bites | Our defence |
|---|---|---|
| Picking an SLO no human ever picked. *"99.99% sounds good."* | Burns engineering effort with nothing to show. | Defaults are 99.5% availability and 95% latency: concrete numbers in the [service SLO reference](./service-slos.md#slo-targets). Bump only after sustained over-performance. |
| Mixing SLA and SLO numbers | Causes panic when the SLO trips even though the SLA is fine. | We only have SLOs. SLA = N/A. |
| Alerting on raw error % | Same threshold can't serve a 99% and a 99.99% service. | We alert on **burn rate**, not error %. |
| Single-window alerts | Either flap on transient blips or miss slow burns. | Every alert row needs **two windows** to agree. |
| Ignoring the policy when budget burns | Alerts fire forever; team learns to mute. | [Error budget policy](./error-budget-policy.md): explicit gates on deploys. |
| "We can't measure it" | True for some custom flows; engineering punts on SLOs. | Standard `http_server_request_duration_seconds` middleware in every service: every HTTP microservice automatically gets 2 SLOs (availability and latency). |

## Limits

| Item | Limit |
|---|---|
| Window | VMSingle keeps 7 days of data and the objective window is 30 days. The recorded remaining budget covers at most the last 7 days. |
| Notifications | The Slack webhook is a placeholder, so a page alert does not reach anybody outside the cluster yet. |

## Related

### On this site

| You want to… | Read |
|---|---|
| Enable / customise SLOs for a service | [Getting started with SLOs](./getting-started.md) |
| Understand the full architecture (CRDs, Sloth, VMAlert) | [SLO system overview](./README.md) |
| Understand the burn-rate alert maths and on-call flow | [SLO burn-rate alerts](../../observability/alerting/slo-burn-rate-alerts.md) |
| Decide whether to deploy when budget is low | [Error budget policy](./error-budget-policy.md) |
| See the SLOs / SLIs in a UI | [https://slo.duynh.me](https://slo.duynh.me) (Sloth UI) or Grafana SLO dashboards |

### External references

- Google SRE Book: [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)
- Google SRE Workbook: [Implementing SLOs](https://sre.google/workbook/implementing-slos/)
- Google SRE Workbook: [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) (origin of multi-window multi-burn-rate)
- Google SRE Workbook: [Error Budget Policy template](https://sre.google/workbook/error-budget-policy/)
- Sloth: [Introduction & concepts](https://sloth.dev/introduction/)
