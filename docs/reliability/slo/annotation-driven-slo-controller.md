---
type: explanation
summary: "The design explores whether a controller could generate service objectives from Kubernetes annotations."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Annotation-driven SLO controller

This page is a research and design document for a proposed controller that would generate SLOs from annotations on Deployments. It is not implemented, and nothing in it is deployed on the platform. It is documented for future use when the platform scales beyond ~50 services or requires multi-team SLO ownership. How SLOs are generated today is in the [SLO system overview](./README.md).

## Why it exists

### When to use this approach

Use an annotation-driven controller instead of Helm chart integration when:

- Services are deployed by several charts or tools, so one shared template no longer reaches them all
- Teams own their Deployments and want to define SLO targets independently
- Per-environment overrides are needed without Helm values (e.g., production vs staging)
- Service count exceeds ~50 and centralized chart management becomes a bottleneck

## How it works

### Architecture

```mermaid
flowchart LR
    deployment["Deployment annotations<br/>(planned input)"]
    controller["SLO Controller<br/>(planned)"]
    psl["PrometheusServiceLevel"]
    sloth["Sloth Operator"]
    promRule["PrometheusRule"]
    vmop["VM Operator"]
    vmRule["VMRule"]
    vmAlert["VMAlert"]
    vmSingle[("VMSingle")]

    deployment -.->|"planned: watch"| controller
    controller -.->|"planned: create / update"| psl
    psl -->|reconcile| sloth
    sloth -->|generate| promRule
    promRule -->|convert| vmop --> vmRule -->|evaluate| vmAlert
    vmAlert -->|query| vmSingle

    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef metric fill:#ffe8cc,color:#111,stroke:#e8590c;
    class deployment,controller planned;
    class psl,promRule,vmRule data;
    class sloth,vmop platform;
    class vmAlert,vmSingle metric;
```

In this proposed path, the controller would watch Deployments with
`slo.platform/*` annotations and create, update, or delete
`PrometheusServiceLevel` CRDs. The downstream path already exists: Sloth
generates `PrometheusRule` resources, VM Operator converts them to `VMRule`,
and VMAlert evaluates them against VMSingle.

## Annotation design

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: user
  namespace: user
  annotations:
    slo.platform/enabled: "true"

    # Availability SLO (5xx errors)
    slo.platform/availability-objective: "99.5"

    # Latency SLO
    slo.platform/latency-objective: "95.0"
    slo.platform/latency-threshold: "0.5"

    # Error rate SLO (4xx + 5xx)
    slo.platform/error-rate-objective: "99.0"

    # Optional overrides (defaults from controller config)
    slo.platform/team: "platform"
    slo.platform/metric-name: "http_server_request_duration_seconds"
    # No job-label knob: the OTLP push path has no `job` label (vmagent maps
    # service_name->app, k8s_namespace_name->namespace).
    slo.platform/app-label: "user"
```

### Annotation reference

| Annotation | Required | Default | Description |
|---|---|---|---|
| `slo.platform/enabled` | Yes | - | Enable SLO generation |
| `slo.platform/availability-objective` | No | `99.5` | Availability target (%) |
| `slo.platform/latency-objective` | No | `95.0` | Latency target (%) |
| `slo.platform/latency-threshold` | No | `0.5` | Latency threshold (seconds) |
| `slo.platform/error-rate-objective` | No | `99.0` | Error rate target (%). An objective that the current `slo` chart does not have |
| `slo.platform/team` | No | `platform` | Team label on PrometheusServiceLevel |
| `slo.platform/metric-name` | No | `http_server_request_duration_seconds` | Base metric name |
| `slo.platform/app-label` | No | pod's `app.kubernetes.io/name` label | Value of the `app` selector on the SLI. **There is no `job` label to key on**: the services push OTLP, so vmagent maps `service_name`→`app` and `k8s_namespace_name`→`namespace` and never synthesises a scrape `job`. A `job` selector would produce SLIs that select nothing |

## Implementation outline

The code in this section is a sketch. It has not been compiled.

### Tech stack

- **Language**: Go
- **Framework**: kubebuilder v4 + controller-runtime v0.19+
- **CRD**: No new CRD needed: it generates existing `PrometheusServiceLevel`

### Controller logic

```go
func (r *SLOReconciler) Reconcile(ctx context.Context, req ctrl.Request) (ctrl.Result, error) {
    var deploy appsv1.Deployment
    if err := r.Get(ctx, req.NamespacedName, &deploy); err != nil {
        return ctrl.Result{}, client.IgnoreNotFound(err)
    }

    if deploy.Annotations["slo.platform/enabled"] != "true" {
        return r.cleanupSLO(ctx, deploy)
    }

    psl := r.buildPrometheusServiceLevel(deploy)

    // Server-side apply ensures idempotent updates
    return ctrl.Result{}, r.Patch(ctx, psl,
        client.Apply, client.FieldOwner("slo-controller"))
}

func (r *SLOReconciler) buildPrometheusServiceLevel(
    deploy appsv1.Deployment,
) *slothv1.PrometheusServiceLevel {
    ann := deploy.Annotations
    name := deploy.Name
    ns := deploy.Namespace

    availObj := parseFloat(ann, "slo.platform/availability-objective", 99.5)
    latObj := parseFloat(ann, "slo.platform/latency-objective", 95.0)
    latThreshold := getString(ann, "slo.platform/latency-threshold", "0.5")
    errObj := parseFloat(ann, "slo.platform/error-rate-objective", 99.0)
    team := getString(ann, "slo.platform/team", "platform")
    metric := getString(ann, "slo.platform/metric-name", "http_server_request_duration_seconds")
    app := getString(ann, "slo.platform/app-label", deploy.Labels["app.kubernetes.io/name"])

    psl := &slothv1.PrometheusServiceLevel{
        ObjectMeta: metav1.ObjectMeta{
            Name:      name,
            Namespace: "monitoring",
        },
        Spec: slothv1.PrometheusServiceLevelSpec{
            Service: name,
            Labels: map[string]string{
                "team": team, "env": "monitoring",
                "service": name, "namespace": ns,
            },
            SLOs: []slothv1.SLO{
                buildAvailabilitySLO(name, ns, metric, app, availObj),
                buildLatencySLO(name, ns, metric, app, latObj, latThreshold),
                buildErrorRateSLO(name, ns, metric, app, errObj),
            },
        },
    }

    // No owner reference: the Deployment and the PrometheusServiceLevel live in
    // different namespaces, and Kubernetes does not allow an owner across
    // namespaces. cleanupSLO and a finalizer on the Deployment do the deletion.
    return psl
}
```

### RBAC requirements

```go
// +kubebuilder:rbac:groups=apps,resources=deployments,verbs=get;list;watch;update;patch
// +kubebuilder:rbac:groups=sloth.slok.dev,resources=prometheusservicelevels,verbs=get;list;watch;create;update;patch;delete
```

### Setup (main.go)

```go
func main() {
    mgr, _ := ctrl.NewManager(ctrl.GetConfigOrDie(), ctrl.Options{
        Scheme: scheme,
    })

    // Watch every Deployment. A filter on the annotation would also hide the
    // update that removes it, and cleanupSLO would never run.
    ctrl.NewControllerManagedBy(mgr).
        For(&appsv1.Deployment{}).
        Complete(&SLOReconciler{
            Client: mgr.GetClient(),
            Scheme: mgr.GetScheme(),
        })

    mgr.Start(ctrl.SetupSignalHandler())
}
```

### Deployment

The manifest is shortened. The admission policies also require a liveness and a readiness probe.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: slo-controller
  namespace: monitoring
spec:
  replicas: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: slo-controller
  template:
    metadata:
      labels:
        app.kubernetes.io/name: slo-controller
    spec:
      serviceAccountName: slo-controller
      containers:
        - name: controller
          image: ghcr.io/duynhlab/slo-controller/slo-controller:0.1.0
          resources:
            requests:
              memory: "64Mi"
              cpu: "10m"
            limits:
              memory: "128Mi"
              cpu: "50m"
```

## Real-world references

### Coroot

Coroot uses the same annotation pattern for SLO auto-discovery:

```yaml
annotations:
  coroot.com/slo-availability-objective: 99.9%
  coroot.com/slo-latency-objective: 99.9%
  coroot.com/slo-latency-threshold: 100ms
```

Coroot also uses annotations for database monitoring:

```yaml
annotations:
  coroot.com/postgres-scrape: "true"
  coroot.com/postgres-scrape-credentials-secret-name: pg-cluster
```

## On this platform

The controller is not implemented, so there is no object or file to list. The platform generates SLOs with the Helm chart, the "current" column of the comparison.

### Comparison: Helm chart vs annotation controller

| Aspect | Helm Chart (current) | Annotation Controller |
|---|---|---|
| **Complexity** | Low (Helm template only) | Medium (build + deploy controller) |
| **Maintenance** | Chart update = SLO update | Controller may not need updates for new services |
| **Flexibility** | Override via Helm values | Override via annotations (more granular) |
| **Multi-chart** | One `slo` chart, installed next to any workload | One controller for all charts/deployments |
| **GitOps** | SLO = its own `<service>-slo` HelmRelease | SLO = part of Deployment manifest |
| **Failure mode** | Failed upgrade = the previous SLO stays | Controller down = existing SLOs preserved |
| **Decoupling** | SLO changes without a re-deploy of the service | Annotation on the Deployment object changes without a new rollout |
| **Scale sweet spot** | 1-50 services, single shared chart | 50+ services, multiple charts, multi-team |

### Migration path (Helm to annotation)

When the time comes to migrate:

1. Deploy the SLO controller alongside Sloth Operator
2. Add annotations to Deployments (can coexist with Helm-generated SLOs initially)
3. Verify controller-generated `PrometheusServiceLevel` matches Helm-generated ones
4. Make the controller create the burn-rate alerts too: the `slo` chart renders them today, with a minimum-events guard that Sloth has no field for
5. Remove the `<service>-slo` HelmReleases from the domain ResourceSets
6. Retire the `slo` chart

The migration is safe because:
- Both approaches generate `PrometheusServiceLevel` objects of the same shape
- Sloth Operator processes them identically
- Controller uses server-side apply for idempotent updates

## Related

### On this site

- [SLO system overview](./README.md)

### External references

- [Coroot SLO inspections](https://docs.coroot.com/inspections/slo/)
