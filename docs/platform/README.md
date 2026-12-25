---
type: hub
summary: "The delivery index covers GitOps setup, ResourceSets, edge routing, CI/CD and ongoing operations."
verified: ""
---

# Platform delivery

Flux delivers infrastructure and applications to local Kind from OCI artifacts using Kustomize and Helm.

## Set up and verify Kind

| Page | When to read |
|---|---|
| [`setup.md`](setup.md) | First bring-up, Makefile commands, hosts |
| [`flux-waves.md`](flux-waves.md) | The dependency order of every Flux wave, what each applies, and the repository layout |
| [`seed-data.md`](seed-data.md) | Demo users, seeded rows, and how the seed runs on Kind and local-stack |
| [`kind-e2e-audit.md`](../reliability/kind-e2e-audit.md) | **The Kind cluster gate** — K0–K6 runbook proving Flux delivered the pinned images, admission, the real edge, and cluster-only telemetry. Twin of the [Compose E2E audit](repo:homelab/local-stack/docs/e2e-audit.md) |
| [`application-delivery.md`](application-delivery.md) | ResourceSet contract, image pins, domain labels |
| [`add-a-service.md`](add-a-service.md) | Onboard a new microservice: namespace, InputProvider, verification |
| [`roll-out-a-service-image.md`](roll-out-a-service-image.md) | Move an image pin on Kind, release and roll back the order worker |

## Operate the cluster

| Page | When to read |
|---|---|
| [`envoy-gateway.md`](../networking/envoy-gateway.md) | The edge: resource model, policy attachment, both provider modes, failure modes |
| [`keycloak.md`](../security/keycloak.md) | The identity provider: deployment, realm import, database, reset procedure, signals |
| [`kyverno.md`](../security/kyverno.md) | Admission policy tiers, Audit→Enforce, PolicyExceptions |
| [`worker-autoscaling.md`](../workflows/worker-autoscaling.md) | Who owns `replicas`, the backlog signal and how to read it, the alert traps a Kind drill exposed |
| [`mcp-servers.md`](mcp-servers.md) | VictoriaMetrics/Logs/Flux/Grafana MCP servers for AI-assisted ops |
| [`mcp-servers-connect.md`](mcp-servers-connect.md) | Connect an AI client to the MCP servers, verify the path and troubleshoot it |
| [`open-questions.md`](open-questions.md) | The statements on these pages that are still in doubt |

## Plan and release changes

| Page | When to read |
|---|---|
| [Track platform work](work-tracking.md) | Issue intake, priorities, Project views, and evidence before completion |
| [CI/CD](../ci-cd/README.md) | Application-repo pipelines: standard, pipeline, branching and release, testing and quality gates, rulesets, workflow templates |
| [Git commits and PRs](https://github.com/duynhlab/skills) | Branch names, commit and squash messages, PR titles and descriptions: the duynhlab plugin's `git-pr` skill |

## Compare historical and external designs

| Page | When to read |
|---|---|
| [`gke-internal-dns.md`](../networking/gke-internal-dns.md) | **Reference only** — GKE + Cloud DNS patterns; not homelab topology |
| [Architecture diagrams](architecture/README.md) | Draw.io sources and previews by platform area |
| [Platform architecture diagrams](diagrams/README.md) | Previews and source files of the RFC-0011 reference designs |

Workflow templates (not prose docs): [`ci-cd/templates/`](../ci-cd/templates/check.yml).

## Delivery facts

| Component | Deployment |
|---|---|
| **Deployed today** | Kind cluster — `kubernetes/clusters/local/` (32 declared Flux Kustomizations; `mcp-local` commented out, so 31 apply) |
| **Applications** | 10 Go microservices + React frontend + back-office portal + Temporal workers (`order-worker`, `checkout-worker`) + `mockpay` |
| **GitOps** | Flux Operator + OCI artifacts + Kustomize — [`setup.md`](setup.md) |
| **App onboarding** | Domain ResourceSets + InputProviders — [`application-delivery.md`](application-delivery.md) |
| **Edge** | Envoy Gateway on the Gateway API — [`envoy-gateway.md`](../networking/envoy-gateway.md) |
| **Worker scaling** | KEDA per worker version — [`worker-autoscaling.md`](../workflows/worker-autoscaling.md) |
| **Release flow** | `dev` → `main` promotion, and a tag that promotes the tested image — [ADR-091](../decisions/adr/ADR-091-dev-and-main-branch-promotion/README.md), [ADR-092](../decisions/adr/ADR-092-promote-the-tested-image-on-release/README.md); Kind runs `dev` images. See [CI/CD](../ci-cd/README.md) |
| **Planned (not in homelab yet)** | Prod cluster overlay (`kubernetes/clusters/production/` stub) |
| Bootstrap | `make up` creates Kind and the local OCI registry (`localhost:5050`) and installs Flux Operator through OpenTofu |
| Manifests | Direct Kustomize manifests in `infra/` and `apps/` since the 2026-01-12 refactor. Flux manages Helm deployments through HelmRelease CRDs |
| Setup | [Quick start](setup.md) in 3 commands (5 minutes) |
| Ownership | Service repositories own handlers and logic. Homelab owns manifests, pins, routes and the docs index |
| Policy targets | Production TLS and a `uat` promotion stage are **planned** |

## Flux dependency summary

Flux reconciles infrastructure before applications in [dependency order](flux-waves.md#waves).

`make flux-sync` (inside `make sync`) reconciles only a **subset** of Kustomizations
— see [`flux-waves.md`](flux-waves.md#reconcile-the-waves) for the caveat. After infra-only changes, reconcile the
specific Kustomization or run `make sync`.

---

## Document map

| Doc | When to read |
|-----|----------------|
| [Track platform work](work-tracking.md) | Issue intake, priorities, Project views, and evidence before completion |
| [`setup.md`](setup.md) | First bring-up, Makefile commands, hosts |
| [`flux-waves.md`](flux-waves.md) | The dependency order of every Flux wave, what each applies, and the repository layout |
| [`seed-data.md`](seed-data.md) | Demo users, seeded rows, and how the seed runs on Kind and local-stack |
| [`kind-e2e-audit.md`](../reliability/kind-e2e-audit.md) | **The Kind cluster gate** — K0–K6 runbook proving Flux delivered the pinned images, admission, the real edge, and cluster-only telemetry. Twin of the [Compose E2E audit](repo:homelab/local-stack/docs/e2e-audit.md) |
| [`application-delivery.md`](application-delivery.md) | ResourceSet contract, image pins, domain labels |
| [`add-a-service.md`](add-a-service.md) | Onboard a new microservice: namespace, InputProvider, verification |
| [`roll-out-a-service-image.md`](roll-out-a-service-image.md) | Move an image pin on Kind, release and roll back the order worker |
| [`envoy-gateway.md`](../networking/envoy-gateway.md) | The edge: resource model, policy attachment, both provider modes, failure modes |
| [`worker-autoscaling.md`](../workflows/worker-autoscaling.md) | Who owns `replicas`, the backlog signal and how to read it, the alert traps a Kind drill exposed |
| [`keycloak.md`](../security/keycloak.md) | The identity provider: deployment, realm import, database, reset procedure, signals |
| [CI/CD](../ci-cd/README.md) | Application-repo pipelines: standard, pipeline, branching and release, testing and quality gates, rulesets, workflow templates |
| [Git commits and PRs](https://github.com/duynhlab/skills) | Branch names, commit and squash messages, PR titles and descriptions: the duynhlab plugin's `git-pr` skill |
| [`kyverno.md`](../security/kyverno.md) | Admission policy tiers, Audit→Enforce, PolicyExceptions |
| [`mcp-servers.md`](mcp-servers.md) | VictoriaMetrics/Logs/Flux/Grafana MCP servers for AI-assisted ops |
| [`mcp-servers-connect.md`](mcp-servers-connect.md) | Connect an AI client to the MCP servers, verify the path and troubleshoot it |
| [`gke-internal-dns.md`](../networking/gke-internal-dns.md) | **Reference only** — GKE + Cloud DNS patterns; not homelab topology |

Workflow templates (not prose docs): [`ci-cd/templates/`](../ci-cd/templates/check.yml).

---

## References

- [`kubernetes/clusters/local/`](repo:homelab/kubernetes/clusters/local/) — Flux Kustomization CRs
- [`kubernetes/infra/`](repo:homelab/kubernetes/infra/) — controllers + configs
- [`kubernetes/apps/`](repo:homelab/kubernetes/apps/) — ResourceSets and InputProviders
- [`terraform/README.md`](repo:homelab/terraform/README.md) — Flux Operator bootstrap
