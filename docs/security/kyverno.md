---
type: explanation
summary: "How Kyverno validates, reports and generates on the platform, which policies it runs in which mode, and how to operate, verify and troubleshoot it."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Kyverno

Kyverno is the policy engine of the platform: it validates, generates and cleans up Kubernetes resources at admission and in the background and, with one deliberate exception, it does all of it in **Audit** mode, so a violation is reported rather than blocked. This page is for operators who change a policy, verify policy behavior or investigate a report. It leaves out the per-policy tiers and prod-mode targets, which the [policy catalog](policy-catalog.md) owns.

## Why it exists

The platform is fully GitOps-driven through Flux. Drift from `kubectl edit` is rare,
so the highest-value Kyverno features are:

1. **Validate**: catch insecure manifests *before* they reach etcd
2. **Background scan**: surface violations in resources applied before Kyverno
3. **PolicyReports**: read them in the **Policy Reporter UI** at `kyverno.duynh.me` (deployed; see [Reports](#observability))

## How it works

### Architecture

```mermaid
flowchart LR
    Dev["Developer"] -->|"git push"| Repo["GitOps Repo"]
    Repo -->|"OCI artifact"| Flux["Flux Operator"]
    Flux -->|"kubectl apply"| API["K8s API Server"]
    API -->|"admission webhook"| Kyverno["Kyverno Admission"]
    Kyverno -->|"validate"| API
    API -->|"persist"| Etcd[("etcd")]
    Kyverno -->|"background scan"| Existing["Existing Resources"]
    Kyverno -->|"emit"| PR[("PolicyReport CRD")]
    PR -->|"watch + serve"| Reporter["Policy Reporter<br/>kyverno.duynh.me"]
    Kyverno -->|"metrics"| VMAgent["VMAgent"]
    VMAgent --> VMSingle[("VictoriaMetrics")]
    VMSingle --> Grafana["Grafana<br/>GitOps → Kyverno"]

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;

    class Dev,Repo external;
    class Flux,API,Kyverno,VMAgent,Grafana,Reporter platform;
    class Etcd,PR,VMSingle data;
    class Existing service;
```

### How an admission request is decided

One question only: what happens to a single `apply`. Background scan and the
cleanup policy are separate paths, described in other sections of this page.

```mermaid
flowchart TD
  apply["kubectl / Flux apply"] --> reachable{"Admission webhook<br/>reachable?"}
  reachable -->|"no"| fp{"failurePolicy<br/>of the matching policy"}
  fp -->|"Ignore<br/>every policy but one"| open["Admitted, unvalidated"]
  fp -->|"Fail<br/>disallow-default-namespace"| reject["Rejected"]
  reachable -->|"yes"| match{"Does a rule match<br/>this resource?"}
  match -->|"no"| admit["Admitted"]
  match -->|"yes"| verdict{"Validate"}
  verdict -->|"pass"| admit
  verdict -->|"fail, Audit<br/>13 policies"| audited["Admitted +<br/>PolicyReport entry"]
  verdict -->|"fail, Deny<br/>1 policy"| reject
  admit --> gen{"App-tier namespace?"}
  gen -->|"yes"| np["deny-all-ingress<br/>generated"]

  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
  class apply external
  class reachable,fp,match,verdict,gen platform
  class admit,open,audited,np data
  class reject external
```

The two paths worth remembering: an **unreachable webhook** admits almost
everything unvalidated, and an **Audit failure still admits**: it only writes a
report.

### Excluded namespaces (admission)

These namespaces are excluded from admission webhooks via `resourceFilters` in
the Helm release. Background scan does not use these filters, so a policy that
selects one of these namespaces still reports on it, but never blocks an apply.

- `kube-system`, `kube-public`, `kube-node-lease`: kubelet & control-plane
- `flux-system`: Flux reconciliation must never be blocked by Kyverno
- `kyverno`: self-protection
- `cert-manager`: webhook chains
- `external-secrets-system`: ESO controller

## Adoption matrix

| # | Feature | Adopted | Tier | Notes |
|---|---------|---------|------|-------|
| 1 | Validate | ✅ | 1 | Core use case |
| 2 | Mutate | ❌ none | 3 | No mutate rule deployed (zero `mutate:` blocks in `cluster-policies/`). If ever added: labels/annotations only, never spec (Flux drift) |
| 3 | Generate | ⚠️ partial | 3 | Only `default-deny` NetworkPolicy. ConfigMap/Secret stay in Flux ResourceSet |
| 4 | Verify Images (Cosign) | ⏳ planned, not deployed | 2 | Flux OCI Cosign verification is commented out on the local sources too |
| 5 | Cleanup Policies | ✅ | 4 | Completed/Evicted Pods > 24h |
| 6 | PolicyException | ✅ required | n/a | Only sanctioned way to whitelist |
| 7 | ValidatingAdmissionPolicy (CEL/VAP) | ❌ not adopted | n/a | No version blocker: the cluster runs Kind v1.35.8 (`scripts/kind-up.sh`) where the API is GA: the Gateway API CRD bundle already ships a `safe-upgrades` ValidatingAdmissionPolicy the cluster accepts. Candidate for CEL-only rules |
| 8 | Pod Security Standards | ✅ | 1 | Baseline cluster-wide; restricted-on-apps **disabled 2026-08-17** ([catalog: limits](policy-catalog.md#limits)) |
| 9 | PolicyReport CRD | ✅ | 1 | Auto, no config |
| 10 | Policy Reporter UI | ✅ | 2 | **Deployed** at `kyverno.duynh.me`: chart `kyverno/policy-reporter` 3.11.2 via `policy-reporter-local`, HTTPRoute in `routes/infra.yaml`, hostname in `scripts/setup-hosts.sh`. See [Reports](#observability) |
| 11 | Background scan | ✅ | 1 | Catches pre-Kyverno resources |
| 12 | Auto-gen rules | ✅ | 1 | Default-on; turned off on `require-probes` and `disallow-default-namespace` |
| 13 | JMESPath / context | ❌ | n/a | Belongs to the legacy rule engine, which Kyverno 1.20 removed. Every rule here is CEL |
| 14 | Foreach | ❌ | n/a | Belongs to the legacy rule engine. CEL `containers.all(...)` covers every container |
| 15 | `kyverno-policies` Helm chart | ❌ | n/a | Forked rules into repo, no chart |
| 16 | Kyverno CLI `test` | ✅ | 3 | Gate in this repo: `make validate` + the `validate` CI job; CLI pinned to the engine (v1.20.0) |
| 17 | Reports server | ❌ | n/a | KinD scale doesn't need it |
| 18 | Namespaced policies | ❌ none deployed | n/a | Every rule is cluster-scoped (`ValidatingPolicy`, `GeneratingPolicy`, `DeletingPolicy`; ADR-078) |
| 19 | Tracing (OTLP) | ❌ not adopted: blocked upstream of Kyverno | 3 | Metrics already answer "which policy is slow"; spans would arrive as orphan roots until **API server tracing** is enabled. [Full reasoning](#why-tracing-is-not-adopted) |

**Skipped on purpose**: full `kyverno-policies` chart (avoid implicit policies),
ConfigMap/Secret generation (handled by Flux), reports server (KinD scale).
VAP is no longer version-blocked (row 7): unadopted by choice, not constraint.

**Legacy policy types do nothing.** The platform runs engine v1.20, which no
longer evaluates the `kyverno.io` types (`ClusterPolicy`, `Policy`, the cleanup
policies and the v2 `PolicyException`). The chart refuses an upgrade while such
objects exist. Write every policy as a CEL type in `policies.kyverno.io`
(`ValidatingPolicy`, `GeneratingPolicy`, …). The move to those types is
[ADR-078](../decisions/adr/ADR-078-migrate-kyverno-policies-to-cel-types/)
(Accepted, Adoption **Complete** 2026-09-30), and no legacy Kyverno object is
rendered.
Only row 4 (Cosign) remains **⏳ planned**: it describes intent, and nothing for
it is deployed.

## Policy inventory

Every file under `kubernetes/infra/configs/kyverno/cluster-policies/`. This table
answers *what exists and what it does*; **per-policy tiers and prod-mode targets
are owned by [policy-catalog.md](policy-catalog.md)**. Do not
maintain a second copy of those here.

| Policy | Kind | Mode | `failurePolicy` | What the rule does |
|--------|------|------|-----------------|--------------------|
| `pss-baseline/` (10 policies) | `ValidatingPolicy` | Audit | `Ignore` | Pod Security Standards **baseline** as ten CEL `ValidatingPolicy` checks vendored from `kyverno/policies` `pod-security-vpol/baseline` (`cluster-policies/pss-baseline/`, ADR-078 step 3): `disallow-capabilities`, `disallow-host-namespaces`, `disallow-host-path`, `disallow-host-ports`, `disallow-host-process`, `disallow-privileged-containers`, `disallow-proc-mount`, `disallow-selinux`, `restrict-seccomp`, `restrict-sysctls`. A kustomize patch adds the 7-namespace exclusion and `failurePolicy: Ignore` (upstream sets neither; a CEL policy defaults to `Fail`) |
| `pss-restricted-apps` | n/a | **disabled 2026-08-17** | n/a | Commented out of the kustomization. `runAsNonRoot` fails structurally (most service images ship no non-root `USER`), so it produced 63 findings nobody could action. Re-enable conditions are in the file header |
| `disallow-latest-tag` | `ValidatingPolicy` | Audit | `Ignore` | Three CEL validations: an image must carry a tag, that tag must not be `latest` (containers, `initContainers`, `ephemeralContainers`), and an image volume must be pinned by digest (ADR-077). Autogen on; one report result per resource |
| `require-resources` | `ValidatingPolicy` | Audit | `Ignore` | CEL `containers.all(...)`: `requests.cpu`, `requests.memory`, `limits.memory` must be set. Scoped to the 11 [app namespaces](policy-catalog.md#conventions) |
| `require-probes` | `ValidatingPolicy` | Audit | `Ignore` | CEL `containers.all(...)`: `livenessProbe` + `readinessProbe` required, in the same 11 namespaces. Job-owned Pods excluded by a `matchCondition`; autogen explicitly off (`controllers: []`; a ValidatingPolicy autogens by default) |
| `disallow-default-namespace` | `ValidatingPolicy` | **Deny** | **`Fail`** | A Pod may not land in `default`. The only policy that blocks an apply. Autogen off |
| `default-deny-networkpolicy` | `GeneratingPolicy` | Generate | n/a | On a namespace labelled `platform.duynhlab.dev/tier: app` (CREATE or UPDATE), generates `deny-all-ingress` with `generator.Apply`; `generateExisting`, `synchronize` and `orphanDownstreamOnPolicyDelete` on. **Sole owner** of that object in app-tier namespaces: no static copy may exist (`make validate` refuses one) |
| `cleanup-completed-pods` | `DeletingPolicy` | Cleanup | n/a | Deletes `Succeeded`/`Failed` Pods older than 24 h (`time.now()` CEL), every 30 minutes |
| `cleanup-controller-rbac` | `ClusterRole` | n/a | n/a | **Not a policy**: the aggregated role that lets the cleanup controller delete Pods |

Two things about this table are easy to misread:

- **Audit is not a rollout accident.** Only `disallow-default-namespace`
  enforces, and that is the current intended state (see
  [Rollout strategy](#rollout-strategy)). A failing Audit policy is a
  `PolicyReport` entry, not a rejected apply.
- **`failurePolicy: Ignore` means a broken webhook fails open.** If the
  admission controller is down, applies succeed unvalidated. Only
  `disallow-default-namespace` (`Fail`) would block, which is why it is the one
  policy safe to enforce on a single-replica cluster.

## Exceptions

None is active. An exception is accepted only when the `PolicyException` object
itself lives in namespace `kyverno`, so an app team cannot self-waive by
shipping one alongside its workload.

| Exception | Waives | For | Expires |
|-----------|--------|-----|---------|
| n/a | n/a | **None active since 2026-09-30.** `openbao` and `postgres-operators` were removed as inert in ADR-078 step 3: every pod passes the CEL baseline without them | n/a |

The workflow for adding or retiring one, including the required annotations,
is owned by [policy-exceptions.md](policy-exceptions.md). The Envoy
Gateway data plane deliberately needs **no** exception: its listeners bind
10080/10443, above the privileged-port boundary.

## Rollout strategy

This is the order for a cluster that adopts Kyverno. The
[policy catalog](policy-catalog.md#policies) owns the mode of each policy today
and its production target.

| Phase | Duration | Action |
|-------|----------|--------|
| 0 | 1 day | Install Kyverno, no policies. Verify Flux still reconciles. |
| 1 | 7 days | Tier 1 policies in **Audit** mode. Watch `PolicyReport` via Grafana. |
| 2 | 1 day | Add `PolicyException` for legitimate operator violations. |
| 3 | indefinite | Flip Tier 1 policies to **Enforce**. On Kind only `disallow-default-namespace` has made this step. |
| 4 | 14 days | Tier 2 (verifyImages, NetworkPolicy validate) in Audit. |
| Any | n/a | Tier 3 generate and Tier 4 cleanup block no request, so they need no audit window. Both run on Kind. |

Rollout guidance for `failurePolicy`:

- `Ignore` for every policy in Audit. A CEL policy defaults to `Fail`, so set it
- `Fail` only on a policy that denies, and only where refusing requests during a
  Kyverno outage is acceptable. Today that is `disallow-default-namespace`
- Never `Fail` on mutation webhooks (causes drift loop with Flux)

## Observability

- **Metrics**: `serviceMonitor.enabled: true` **under each of the four
  controllers** in the HelmRelease → 4 ServiceMonitors → VM operator converts to
  VMServiceScrape → VMAgent (`selectAllByDefault`) → VictoriaMetrics. Jobs are
  the Service names: `kyverno-svc-metrics` (admission),
  `kyverno-background-controller-metrics`,
  `kyverno-cleanup-controller-metrics`, `kyverno-reports-controller-metrics`.
  The nesting is the whole point. The chart defines no `metricsService` or
  `serviceMonitor` at the **top level**: Helm accepts them there and ignores
  them. Until 2026-08-21 the values had them there, and the cluster carried zero
  ServiceMonitors and zero `kyverno_*` series.
- **Dashboard**: chart-native. `grafana.enabled` + `grafana.grafanaDashboard.create`
  render a ConfigMap plus a `GrafanaDashboard` CR whose `matchLabels` already
  match this platform's Grafana `instanceSelector`; a post-render patch pins it to
  the **GitOps** folder. No vendored JSON, so nothing to drift: the same reasoning as
  cert-manager's chart-native ServiceMonitor.
- **Alerts**: 4, in `prometheusrules/kyverno/alerts.yaml`,
  catalogued at [`alert-catalog.md` § Kyverno admission](../observability/alerting/alert-catalog.md#kyverno-admission)
  with one runbook each under [`runbooks/kyverno/`](../runbooks/kyverno/README.md).
  `KyvernoPolicyRuleErrors` cannot fire today; see [Limits](#limits).
- **Logs**: nothing to wire. Vector tails every pod that does not carry
  `platform.duynhlab.dev/otlp-logs=true`, so Kyverno's stdout is already in
  VictoriaLogs (`namespace:"kyverno"`). Only `level` is lifted to a queryable
  field; promoting other JSON keys would need a container-scoped merge branch in
  Vector's `add_labels`, as the Envoy access log has. That is a known gap, not done.
- **Tracing**: **not enabled, and the reason is not cost**; see
  [Why tracing is not adopted](#why-tracing-is-not-adopted) after this list.
- **Reports**: **Policy Reporter** at `kyverno.duynh.me`: chart
  `kyverno/policy-reporter` 3.11.2, delivered by the `policy-reporter-local`
  Kustomization (`controllers/policy-reporter`). Three Deployments: the core
  (watches PolicyReports, serves the REST API and Prometheus metrics), the **UI**,
  and the **Kyverno plugin**. `kubectl get policyreport -A` still works and is the
  fallback the `PolicyReporterDown` alert points at.
  - **What the plugin buys.** Without it the UI lists *results*: a resource, a
    rule name, a status. With it a result resolves back to the policy behind it.
    `GET /vpol/v1/policies` on the plugin returns each `ValidatingPolicy` with its
    title, category, severity and description, which is what turns
    "`require-resources` failed" into something actionable. The plugin does not
    list the `GeneratingPolicy` or the `DeletingPolicy`.
  - **Admin surface, fenced like its siblings.** The route lives in
    `configs/envoy-gateway/routes/infra.yaml` beside the Flux, RustFS and OpenBAO
    UIs, and carries the same CIDR fence (`policies/security-admin-cidr.yaml`) and
    admin rate limit (`policies/btp-admin.yaml`). Both target same-namespace
    routes only, so each gained a `policy-reporter` block; an entry in the
    `monitoring` one would not have applied.
  - **Enforcement is unaffected if it is down.** Kyverno keeps admitting and keeps
    writing reports; only the browsable view stops. That is why
    `PolicyReporterDown` is `warning`, not `critical`.

### Why tracing is not adopted

**The reason is not span volume or effort. It is that there is nothing for the
spans to attach to.**

Tracing earns its cost when a span can be *correlated*: when the admission call
is one segment of a larger request's trace. Nothing on this cluster puts trace
context into an admission request:

| Producer | Emits traces? |
|---|---|
| Envoy Gateway (edge) | ✅ OTLP gRPC to the collector |
| Keycloak | ✅ `KC_TRACING_ENABLED` |
| The Go services | ✅ via `pkg/obsx` |
| **Kubernetes API server** | ❌ no `TracingConfiguration` in `scripts/kind-up.sh` or `clusters/local/` |
| **Flux / `kubectl`** | ❌ do not propagate trace context into admission |

So Kyverno spans would arrive as **orphan roots**: a pile of parentless spans
that join nothing.

**And the question tracing was going to answer is already answered.** Tracing
would show per-policy latency inside admission, but so do the metrics, with
percentiles and several dimensions:

```promql
histogram_quantile(0.99,
  sum by (le, policy_name, resource_kind) (
    rate(kyverno_validating_policy_execution_duration_seconds_bucket[5m])
  )
)
```

Engine v1.20 has one such histogram for each policy kind.
`kyverno_validating_policy_execution_duration_seconds` carries `policy_name`,
`policy_validation_mode`, `policy_background_mode`, `resource_kind`, `result` and
`execution_cause`. For "which policy is slow, on which kind", an
aggregate histogram is the better instrument, not the worse one.

**The prerequisite, if this is ever revisited:** enable API server tracing
(`TracingConfiguration` pointing at
`otel-collector-opentelemetry-collector.monitoring.svc:4317`) *first*. Until
admission is part of a real trace, Kyverno tracing adds a surface to audit and
returns spans nobody can follow.

**And when it is enabled, mind the nesting.** The chart (3.10.0) defines
`tracing:` **four times: once per controller** (`admissionController`,
`backgroundController`, `cleanupController`, `reportsController`), exactly like
`serviceMonitor`. Setting it at the top level of `values` is accepted by Helm and
silently ignored, the same failure as the top-level `serviceMonitor` under
[Observability](#observability). Verify against the rendered
Deployment, never the values file.

## Operations

### View policy reports

Browsable at **`kyverno.duynh.me`** (Policy Reporter; see [Observability](#observability)).
The Kyverno plugin is what makes a failing result name the policy that failed,
rather than the rule id.

The CLI still works and is the fallback when the UI is down:

```bash
# Cluster-wide PolicyReports
kubectl get clusterpolicyreport -A
kubectl get policyreport -A

# Pretty summary for one namespace
kubectl describe policyreport -n product
```

### Add a new policy

1. Branch off main
2. Add a `ValidatingPolicy` (or another `policies.kyverno.io` type) to `kubernetes/infra/configs/kyverno/cluster-policies/`
3. Add unit tests at `kubernetes/infra/configs/kyverno/tests/<policy>/`: a
   `kyverno-test.yaml` plus a `resources.yaml`. Cover a **pass** case, a **fail**
   case, and, where a `PolicyException` applies, the **skip** case; `make
   validate` runs them and fails the PR if any expectation moves
4. PR with `validationActions: [Audit]`
5. Merge → wait 7 days → review reports
6. Second PR flips `validationActions` to `[Deny]`

### Add a PolicyException

PolicyException is the **only** sanctioned escape hatch. Never loosen the policy
itself. The object goes in `kubernetes/infra/configs/kyverno/exceptions/` and must
live in namespace `kyverno` to be accepted.

The required annotations and the full add/retire workflow are owned by
[policy-exceptions.md § Workflow](policy-exceptions.md); no exception
is active today (see [Exceptions](#exceptions) above).

### Emergency disable

Kyverno has no annotation that disables a policy. The nearest thing, the
`reports.kyverno.io/disabled` label, silences **reports**, not enforcement. Two
facts shape what "disable" means on this cluster:

- Only `disallow-default-namespace` can block an apply today
  (`validationActions: [Deny]`, `failurePolicy: Fail`). The other thirteen are
  Audit/Ignore, so disabling one of them changes reports, not admission.
- Flux owns the policy objects (`kyverno-policies-local`, server-side apply,
  `interval: 10m`, `prune: true`). Any field the manifest sets is put back on
  the next reconcile. On Kind the source is the OCI artifact `make flux-push`
  builds, so there is no Git source to race.

**Normal path** (minutes, and the change is in the history): edit the policy
under `cluster-policies/`, then push.

| Edit | Effect |
|---|---|
| `validationActions: [Audit]` | Keeps evaluating and reporting; stops blocking. The usual choice |
| `spec.evaluation.admission.enabled: false` | No admission evaluation at all; background scans and reports continue |
| `failurePolicy: Ignore` | Only changes what happens when the **webhook** fails; a healthy webhook still denies |

```bash
make validate && make flux-push
flux reconcile kustomization kyverno-policies-local --with-source
```

**Break-glass**, for when Flux must not win for a while:

```bash
flux suspend kustomization kyverno-policies-local
kubectl patch validatingpolicy disallow-default-namespace --type=merge \
  -p '{"spec":{"validationActions":["Audit"]}}'
# fix forward in Git (the same edit as above), make flux-push, then:
flux resume kustomization kyverno-policies-local
```

Resume is what ends the break-glass: Flux re-applies the manifest, so if Git
still says `[Deny]`, resume re-enforces. Measured 2026-10-01 on Kind: the
patched policy admitted a `default`-namespace pod, and the resume put `[Deny]`
back within one reconcile. Do not delete the policy: Flux recreates it and
the PolicyReports lose their history.

An exemption that is not an emergency goes through a `PolicyException`
([Add a PolicyException](#add-a-policyexception)).

### Debug blocked admission

```bash
# Recent events
kubectl get events -A --sort-by='.lastTimestamp' | grep -i kyverno

# Kyverno admission logs
kubectl logs -n kyverno -l app.kubernetes.io/component=admission-controller --tail=200
```

### Verification runbook

Run after any change under `configs/kyverno/`, and as the first step when
admission behaves unexpectedly.

#### The four controllers are up

```bash
kubectl -n kyverno get deploy
kubectl -n flux-system get kustomization kyverno-policies-local
```

**Expected**: four Deployments (admission, background, cleanup, reports), each
`1/1`. The Kustomization is `Ready=True`. If admission is `0/1`, remember the
`Ignore` policies (every one but `disallow-default-namespace`) are now failing open.

#### The webhooks are registered

```bash
kubectl get validatingwebhookconfigurations | grep kyverno
kubectl get validatingpolicy
```

**Expected**: Kyverno's validating webhook configurations exist; every policy
is a CEL type, and `pss-restricted-apps` stays commented out of the
kustomization.

```bash
kubectl get validatingpolicy,generatingpolicy,deletingpolicy
```

**Expected**: 14 ValidatingPolicies (all `READY true`), `default-deny-networkpolicy`
and `cleanup-completed-pods`.

#### Only one policy enforces

```bash
kubectl get validatingpolicy -o custom-columns='NAME:.metadata.name,ACTION:.spec.validationActions,FAILPOL:.spec.failurePolicy'
```

**Expected**: `disallow-default-namespace` is `[Deny]`/`Fail`; every other row
is `[Audit]`/`Ignore`. A second `[Deny]` row that nobody planned is a regression:
compare against [Policy inventory](#policy-inventory).

#### The Deny policy actually blocks

```bash
kubectl run kyverno-probe --image=nginx:1.29-alpine -n default --dry-run=server
```

**Expected**: the apply is **rejected**, citing `disallow-default-namespace`. A
success here means either the webhook is not registered or the policy has drifted
to Audit. Both are silent failures otherwise. (`--dry-run=server` runs admission
without creating anything.)

#### Reports exist and are readable

```bash
kubectl get clusterpolicyreport,policyreport -A | head
kubectl get policyreport -n product -o wide
```

**Expected**: reports present, with `PASS`/`FAIL` counts. Audit-mode failures
appear here rather than blocking; browse them at `kyverno.duynh.me`.

#### The generate rule produced its NetworkPolicy

```bash
kubectl get networkpolicy -A -l 'generate.kyverno.io/policy-name=default-deny-networkpolicy'
kubectl get ns -l platform.duynhlab.dev/tier=app --no-headers | wc -l
```

**Expected**: one `deny-all-ingress` per app-tier namespace: the two counts
match. A missing one means the background controller has not reconciled that
namespace.

#### The policy fixtures pass

```bash
make validate      # includes the Kyverno CLI test fixtures
```

**Expected**: every fixture suite under `configs/kyverno/tests/`
(`disallow-default-namespace`, `disallow-latest-tag`, `pss-baseline`,
`require-probes`, `require-resources`) passes.
This is the same gate the `validate` CI job runs, with the CLI pinned to engine
v1.20.0. The gate also fails if any result comes back `Excluded`: the CLI scores
an expected `pass` as met when a rule was skipped, so a green run alone does not
prove a policy evaluated anything.

#### Metrics are actually arriving

```bash
kubectl -n kyverno get servicemonitor
```

**Expected**: **four** ServiceMonitors, one per controller. Zero is the specific
failure this platform has already hit once; see the nesting note under
[Observability](#observability).

### Troubleshooting

#### An apply was rejected and the message names Kyverno

```bash
kubectl get events -A --sort-by='.lastTimestamp' | grep -i kyverno | tail -20
kubectl logs -n kyverno -l app.kubernetes.io/component=admission-controller --tail=200
```

Only `disallow-default-namespace` can reject on policy grounds. If the rejection
names anything else, a policy has drifted out of Audit. Check
[which policy enforces](#only-one-policy-enforces).

#### A policy reports `error` instead of pass or fail

A CEL validation failed to evaluate, so it reached no verdict. The usual cause is
an expression that reads an optional field which the resource does not have. Guard
the field with `has(...)`, or use the optional form `object.?field.orValue(...)`.
The policies here do both. Add the failing resource to the policy's fixture and
reproduce the error with `kyverno test` before you change the policy.

#### One policy reports nothing while the others do

A resource that a `matchCondition` skips gets no entry in a PolicyReport, so a
policy that skips every resource is invisible rather than failing. A
`matchCondition` that errors has the same effect under `failurePolicy: Ignore`.
Check the policy's `matchConditions` and its `namespaceSelector`: `require-probes`
and `require-resources` name their namespaces one by one, so a new service
namespace is silent until it is on both lists. Test a suspect policy with
`kyverno test <dir> --detailed-results`, or with
`kyverno apply <policy> --cluster -n <ns>`.

#### Nothing is being reported at all

Check the reports controller first, not the admission one: it runs the background
scan and writes the PolicyReports. The background controller handles generate
rules.

```bash
kubectl -n kyverno logs -l app.kubernetes.io/component=reports-controller --tail=100
```

#### `kyverno.duynh.me` does not resolve or returns 403

The route is CIDR-fenced like the other admin UIs. Confirm the hostname is in
`/etc/hosts` (`scripts/setup-hosts.sh`) and that you are reaching it from an
allowed source. Enforcement is unaffected; see the Reports bullet under
[Observability](#observability).

#### Failure modes worth knowing

| Symptom | Cause | Signal |
|---------|-------|--------|
| Applies succeed but nothing is validated | Admission controller down; every policy except `disallow-default-namespace` is `failurePolicy: Ignore` and fails open | `KyvernoControllerDown`; `kubectl -n kyverno get deploy` |
| A legitimate manifest is blocked | It landed in `default`: the one Deny policy | Rejection message names `disallow-default-namespace` |
| Zero `kyverno_*` series in VictoriaMetrics | `serviceMonitor` set at the top level of Helm values instead of per controller; the chart ignores it silently | `kubectl -n kyverno get servicemonitor` returns nothing |
| Audit findings nobody can action | A policy the platform structurally cannot satisfy (what took `pss-restricted-apps` out) | Rising `FAIL` counts with no owner |
| A new app namespace has no default-deny | Missing `platform.duynhlab.dev/tier: app` label, so the generate rule never matched | The [NetworkPolicy verification](#the-generate-rule-produced-its-networkpolicy) counts disagree |
| Exception stops working | `PolicyException` was created outside ns `kyverno` | Findings reappear for an exempted workload |

## On this platform

| Object | File |
|---|---|
| Kyverno HelmRelease | [`kubernetes/infra/controllers/kyverno/`](repo:homelab/kubernetes/infra/controllers/kyverno/) |
| Policy Reporter HelmRelease | [`kubernetes/infra/controllers/policy-reporter/`](repo:homelab/kubernetes/infra/controllers/policy-reporter/) |
| Policies | [`kubernetes/infra/configs/kyverno/cluster-policies/`](repo:homelab/kubernetes/infra/configs/kyverno/cluster-policies/) |
| PolicyException resources | [`kubernetes/infra/configs/kyverno/exceptions/`](repo:homelab/kubernetes/infra/configs/kyverno/exceptions/) |
| Kyverno CLI fixtures | [`kubernetes/infra/configs/kyverno/tests/`](repo:homelab/kubernetes/infra/configs/kyverno/tests/) |
| Kustomization `kyverno-policies-local` | [`kubernetes/clusters/local/kyverno.yaml`](repo:homelab/kubernetes/clusters/local/kyverno.yaml) |
| Kustomization `policy-reporter-local` | [`kubernetes/clusters/local/policy-reporter.yaml`](repo:homelab/kubernetes/clusters/local/policy-reporter.yaml) |
| Policy Reporter HTTPRoute | [`kubernetes/infra/configs/envoy-gateway/routes/infra.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/routes/infra.yaml) |
| Admin CIDR fence | [`kubernetes/infra/configs/envoy-gateway/policies/security-admin-cidr.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/security-admin-cidr.yaml) |
| Admin rate limit | [`kubernetes/infra/configs/envoy-gateway/policies/btp-admin.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/btp-admin.yaml) |
| Kyverno alerts | [`kubernetes/infra/configs/observability/metrics/prometheusrules/kyverno/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/kyverno/alerts.yaml) |
| Admission rules, short form for agents | [`AGENTS.md`](repo:homelab/AGENTS.md) |
| Admin UI hostnames | [`scripts/setup-hosts.sh`](repo:homelab/scripts/setup-hosts.sh) |
| Kind cluster creation | [`scripts/kind-up.sh`](repo:homelab/scripts/kind-up.sh) |

### Deployment summary

| Component | Configuration |
|---|---|
| **Chart** | `kyverno/kyverno` 3.10.0 (engine v1.20.0), four controllers (admission, background, cleanup, reports) |
| **Policies** | 16 deployed, **all CEL** (ADR-078 complete): 14 `ValidatingPolicy` (ten of them the PSS baseline), 1 `GeneratingPolicy` and 1 `DeletingPolicy`, plus 1 disabled legacy file (`pss-restricted-apps`). See [Policy inventory](#policy-inventory) |
| **Enforcing** | Exactly one: `disallow-default-namespace` (ValidatingPolicy, `validationActions: [Deny]`, `failurePolicy: Fail`). The other thirteen validating policies are Audit |
| **Exceptions** | None active (the last two were removed as inert, 2026-09-30); accepted only from ns `kyverno` |
| **Tests** | 5 CLI fixture suites under `configs/kyverno/tests/`, run by `make validate` + the `validate` CI job (fails on any `Excluded` result) |
| **Reports UI** | Policy Reporter 3.11.2 at `kyverno.duynh.me` (**deployed**) |
| **Flux** | `kyverno-policies-local` (`./configs/kyverno`), after `controllers-local` + `monitoring-local` |
| **Signals** | 4 ServiceMonitors · 4 alerts + 4 runbooks · chart-native Grafana dashboard |
| **Contract** | [policy-catalog.md](policy-catalog.md#what-a-manifest-must-satisfy) owns what a manifest must satisfy and the mode of each policy |

### Repository layout

```text
kubernetes/
  infra/
    controllers/kyverno/          # HelmRelease (Kyverno chart 3.10.0)
    controllers/policy-reporter/  # HelmRelease (policy-reporter 3.11.2) — the reports UI
    configs/kyverno/
      cluster-policies/           # 16 CEL policies (14 Validating, 1 Generating, 1 Deleting) + 1 disabled legacy file
      exceptions/                 # PolicyException resources (none active; CEL form documented in kustomization.yaml)
      tests/                      # Kyverno CLI fixtures (5), run by `make validate`
  clusters/local/
    kyverno.yaml                  # Kustomization kyverno-policies-local
    policy-reporter.yaml          # Kustomization policy-reporter-local
```

The Kyverno controller is bundled into the `controllers-local` Kustomization;
policies live in their own (`kyverno-policies-local`, after `controllers-local`
and `monitoring-local`) so they can be re-pushed without restarting Kyverno.

## Limits

| Item | Limit |
|---|---|
| Admission enforcement | Only `disallow-default-namespace` blocks an apply. Every other validating policy is Audit. |
| Webhook failure | Every policy except `disallow-default-namespace` is `failurePolicy: Ignore` and fails open when the admission controller is down. |
| `pss-restricted-apps` | Disabled 2026-08-17: most service images ship no non-root `USER`. |
| Image verification (Cosign) | Planned, not deployed. |
| Tracing | Not adopted: nothing on the cluster puts trace context into an admission request. |
| `KyvernoPolicyRuleErrors` | The alert reads `kyverno_policy_results_total`, which engine v1.20 no longer emits, so it cannot fire. The current series is `kyverno_validating_policy_results_total{result="error"}`. |
| Log fields | Only `level` is lifted to a queryable field in VictoriaLogs. |

## Related

### On this site

- Policy catalog (what a manifest must satisfy, per-policy tiers and prod-mode targets): [`docs/security/policy-catalog.md`](policy-catalog.md)
- Exception registry and workflow: [`docs/security/policy-exceptions.md`](policy-exceptions.md)
- Security area hub: [`docs/security/README.md`](README.md)
- Alert rows and runbooks: [`alert-catalog.md` § Kyverno admission](../observability/alerting/alert-catalog.md#kyverno-admission) · [`runbooks/kyverno/`](../runbooks/kyverno/README.md)

### External references

- [Kyverno documentation](https://kyverno.io/docs/)
