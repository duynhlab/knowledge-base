---
type: reference
summary: "A service's reliability target determines how much failure its error budget allows."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Error budget policy

The **error budget** is the acceptable amount of failure for a service: the difference between 100% and the SLO target. This page gives the calculation, the deployment gates that follow from the remaining budget, and the queries that track it. The concepts are explained in [SLO fundamentals](./fundamentals.md).

## Error budget calculation

### Formula

```text
Error Budget = 1 - SLO Target
```

### Examples

| SLO Target | Error Budget | 30-day Budget | 7-day Budget |
|------------|--------------|---------------|--------------|
| 99.5% | 0.5% | 3.6 hours | 50.4 minutes |
| 95.0% | 5.0% | 36 hours | 8.4 hours |
| 99.0% | 1.0% | 7.2 hours | 1.68 hours |

### 30-day budget example

For 99.5% availability target:
- **Total time**: 30 days = 720 hours
- **Error budget**: 0.5% = 3.6 hours
- **Meaning**: Service can be down 3.6 hours/month without violating SLO

## Budget consumption

### Burn rate

Burn rate measures how fast error budget is consumed:

```text
burn_rate = actual_error_rate / target_error_rate
```

**Examples**:
- **1x**: Consuming at target rate (budget exhausted in 30 days) ✅
- **2x**: Consuming 2x faster (budget exhausted in 15 days) ⚠️
- **6x**: Consuming 6x faster (budget exhausted in 5 days) 🔴
- **14.4x**: Consuming 14.4x faster (budget exhausted in about 2 days) 🚨

### Time to exhaustion

Time until error budget is fully consumed:

```text
time_to_exhaustion = remaining_budget / (burn_rate * target_error_rate)
```

The remaining budget is a duration, and so is the result. With the full 3.6 hours of a 99.5% target and a burn rate of 14.4: `3.6 h / (14.4 * 0.005) = 50 h`, about 2 days.

## Deployment gates

Deployment decisions follow the remaining budget. People apply these gates: no pipeline reads the budget or blocks a deployment. The examples use the 3.6 hours of a 99.5% target.

| Budget | Status | Actions | Example |
|---|---|---|---|
| > 50% | ✅ Healthy | Normal deployments allowed. Feature development continues. No restrictions. | 60% budget remaining = 2.16 hours/month |
| 20-50% | ⚠️ Warning | Deployments require approval. Review recent changes. Monitor closely. Consider pausing risky features. | 30% budget remaining = 1.08 hours/month |
| 10-20% | 🔴 Critical | Deployments paused. Focus on stability. Investigate root causes. Fix existing issues first. | 15% budget remaining = 32.4 minutes/month |
| < 10% | 🚨 Emergency | All deployments blocked. Emergency response mode. Immediate investigation. Rollback if needed. | 5% budget remaining = 10.8 minutes/month |

## Budget tracking

### Current budget status

Query error budget remaining:

```promql
# Error budget remaining (0-1 scale)
slo:period_error_budget_remaining:ratio{sloth_service="user", sloth_slo="availability"}

# Error budget remaining (percentage)
slo:period_error_budget_remaining:ratio{sloth_service="user", sloth_slo="availability"} * 100
```

### Burn rate monitoring

Query burn rate:

```promql
# Current burn rate
slo:current_burn_rate:ratio{sloth_service="user", sloth_slo="availability"}
```

## Budget consumption by team

### Tracking

Track budget consumption by team/service:

```promql
# Budget consumed by service
1 - slo:period_error_budget_remaining:ratio{sloth_service="user", sloth_slo="availability"}

# Budget consumed percentage
(1 - slo:period_error_budget_remaining:ratio{sloth_service="user", sloth_slo="availability"}) * 100
```

### Reporting

Monthly reports should include:
- Budget consumed per service
- Budget remaining per service
- Top consumers of budget
- Trends over time

## Budget-based feature velocity

### Concept

Use error budget to balance:
- **Feature velocity**: Speed of new features
- **Reliability**: Service stability

### Decision matrix

| Budget | Feature Velocity | Reliability Focus |
|--------|------------------|-------------------|
| > 50% | High | Maintain |
| 20-50% | Medium | Improve |
| 10-20% | Low | Stabilize |
| < 10% | None | Emergency |

## Limits

| Item | Limit |
|---|---|
| Window | VMSingle keeps 7 days of data and the objective window is 30 days. The recorded remaining budget covers at most the last 7 days, so an older burn no longer counts. |

## Related

### On this site

- [SLO fundamentals](./fundamentals.md)

### External references

- [Google SRE Book - Error Budgets](https://sre.google/sre-book/service-level-objectives/)
- [Error Budget Policy Template](https://sre.google/workbook/error-budget-policy/)
