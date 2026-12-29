---
type: runbook
severity: warning
category: errors
source: "[`kyverno/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/kyverno/alerts.yaml)"
metrics: "`kyverno_policy_results_total{rule_result=\"error\"}`"
status: active
status_note: "cannot fire: Kyverno 1.20 does not emit `kyverno_policy_results_total`; the replacement is `kyverno_validating_policy_results_total{result=\"error\"}`"
dashboard: "GitOps → Kyverno"
local_stack: "not present — no Kubernetes admission layer in the compose stack"
---

# KyvernoPolicyRuleErrors

## Meaning

**This alert cannot fire today.** The rule reads `kyverno_policy_results_total`,
which Kyverno 1.20 (the deployed engine) no longer emits. The series that replaces
it for validating policies is
`kyverno_validating_policy_results_total{result="error"}`. Until the rule reads
it, silence here proves nothing: run the queries under [PromQL](#promql) by hand.

The alert means that a policy returned **`error`** rather than a verdict: Kyverno
could not evaluate it. This is not a stricter `fail` — it is the **absence of a decision**.

The reason this alert exists at all is that an `error` is *invisible*. Every
validating policy but `disallow-default-namespace` runs in `Audit` mode, where a `fail` is a report entry
and nothing more; an `error` is also just a report entry, and on a dashboard or
in a `grep` it reads exactly like a compliant resource. The policy appears to be
protecting something and is protecting nothing.

With the CEL policies the usual cause is an expression that reads an absent field
without a guard. The report message then names the field, for example
`error: no such key: ownerReferences`.

An error in a `matchCondition` is different. Under `failurePolicy: Ignore` the
policy is **skipped**, so the result is `skip`, not `error`, and no series or
report shows it as an error.

Two instances from the legacy `ClusterPolicy` form of `require-probes`, which
ADR-078 replaced on 2026-09-30:

- **Autogen path rewriting.** `require-probes` produced **28** `error` results
  because Kyverno's autogen rewrote `request.object.metadata.ownerReferences`
  into `request.object.spec.template.metadata.ownerReferences`, which does not
  exist on a controller. Fixed with `autogen-controllers: none` (#848).
- **A null in a JMESPath.** The same rule then measured
  `ownerReferences[?kind=='Job'] | length(@)` with no default, so any Pod
  carrying **no** `ownerReferences` — a bare manifest, anything `kubectl run`
  creates — made the expression measure a null and error out. Real workloads are
  ReplicaSet-owned, so the field exists and the cluster never showed it. Found
  by the policy fixtures on their first run, fixed with a `|| ` + backtick-`[]`
  default, and pinned by `tests/require-probes`.

Both were found by *running* something, never by reading the manifest. The CEL
form keeps both lessons: autogen is off, and `has(object.metadata.ownerReferences)`
guards the field.

## Impact

Whatever the policy was supposed to check is unchecked, for the resources that
error. In `Audit` mode nothing breaks and nothing warns — the finding is simply
never made. With `[Deny]` the consequence flips: `failurePolicy: Fail` refuses the
request, and `Ignore` admits it.

## Diagnosis

### PromQL

```promql
# The deployed expression. It returns nothing on Kyverno 1.20
sum(rate(kyverno_policy_results_total{rule_result="error"}[10m])) > 0

# The same question on the series that 1.20 emits
sum(rate(kyverno_validating_policy_results_total{result="error"}[10m])) > 0

# Which policy, on which kind, at admission or in the background scan
sum by (policy_name, resource_kind, execution_cause) (
  rate(kyverno_validating_policy_results_total{result="error"}[10m])
)

# The generating policy has its own series
sum by (policy_name) (rate(kyverno_generating_policy_results_total{result="error"}[10m]))

# Sanity that the series exists: expect at least result="pass"
sum by (result) (rate(kyverno_validating_policy_results_total[10m]))
```

`execution_cause` is `admission_request` or `background_scan`. A CEL policy has no
rule names, so there is no `rule_name` label. The exact resource is in the
PolicyReport.

### Grafana

- **GitOps → Kyverno** — the chart's board already reads the per-kind series of
  1.20. Split the policy results by `result`: any `error` is the whole signal.

### kubectl / logs

```bash
POLICY="${POLICY:?set POLICY to the policy_name from the grouped PromQL query}"

# The report carries the evaluation message, which the metric does not
kubectl get policyreport -A -o json \
  | jq -r --arg p "$POLICY" '.items[] | .scope as $s | .results[]?
      | select(.result=="error" and .policy==$p)
      | "\($s.kind) \($s.namespace)/\($s.name)  \(.message)"' | sort -u

# Admission results come from the admission controller, background results from
# the reports controller
kubectl -n kyverno logs -l app.kubernetes.io/component=admission-controller --tail=200 \
  | grep -i -E 'error|no such key'
kubectl -n kyverno logs -l app.kubernetes.io/component=reports-controller --tail=200 \
  | grep -i -E 'error|no such key'

# Reproduce offline against the exact resource -- this is the fast loop
NS="${NS:?set NS to the namespace of the resource}"
POD="${POD:?set POD to the name of the resource}"
kubectl get pod -n "$NS" "$POD" -o yaml > /tmp/r.yaml
kyverno apply "kubernetes/infra/configs/kyverno/cluster-policies/$POLICY.yaml" \
  --resource /tmp/r.yaml --policy-report
```

The ten PSS baseline policies are in the subfolder `pss-baseline/`.

### VictoriaLogs / traces

```logsql
_time:1h namespace:"kyverno" | filter _msg:~"no such key|failed to evaluate|failed to load context" | limit 50
```

## Mitigation

1. Reproduce with `kyverno apply` against the offending resource. An
   un-reproducible error is a Kyverno bug; a reproducible one is a policy bug,
   and almost always a **missing guard** on an optional field.
2. Fix the expression, and add the failing shape to the policy's fixture under
   [`configs/kyverno/tests/`](repo:homelab/kubernetes/infra/configs/kyverno/tests/)
   **in the same PR**. `make validate` then keeps it fixed — that is the whole
   point of the fixtures, and how the second instance above was caught.
3. Common causes:
   - an absent field read without a guard → `has(...)`, or
     `object.?field.orValue(...)`
   - autogen rewriting a path the policy depends on →
     `spec.autogen.podControllers.controllers: []`
   - a lookup in a CEL variable (API call, ConfigMap) that is unavailable. No
     policy here makes one today

**Do not** silence this by narrowing the policy's `matchConstraints` until the erroring
resources fall outside it. That converts a visible error into invisible
non-coverage, which is strictly worse and much harder to find later.

## Escalation

**Ticket**, with one exception: if the erroring policy runs `[Deny]` — today
only `disallow-default-namespace` — escalate, because its `failurePolicy: Fail`
now refuses requests that the policy cannot evaluate.

## Related

```bash
git log --oneline -5 -- kubernetes/infra/configs/kyverno/cluster-policies/
```

- [KyvernoAdmissionDenying](./KyvernoAdmissionDenying.md) — the opposite: the
  policy decided, and said no.
- [`configs/kyverno/tests/`](repo:homelab/kubernetes/infra/configs/kyverno/tests/)
  — the offline gate that catches this class before it reaches a cluster.
