---
type: hub
summary: "Temporal runs the platform's long-lived workflows; this topic covers the workflow model, the registry and how workers scale."
verified: ""
---

# Temporal and workflows

Order fulfilment and other multi-step work run as Temporal workflows. A service
starts a workflow, a worker in the same service executes its activities, and
KEDA scales the workers on task-queue backlog.

| I want to | Start here |
|-----------|------------|
| Understand how the platform uses Temporal | [Temporal workflows](temporal.md) |
| Find a workflow, its task queue and its owner | [Workflow registry](registry.md) |
| See how workers scale on backlog | [Worker autoscaling](worker-autoscaling.md) |
| Add, verify, tune or pause a worker scaler | [Operate worker autoscaling](worker-autoscaling-operations.md) |
| Follow a workflow across services | [Workflow diagrams](diagrams/) |
| Handle a Temporal alert | [Temporal runbooks](../runbooks/temporal/) |
| Handle a scaling alert | [KEDA runbooks](../runbooks/keda/) |
| See which statements are still in doubt | [Open questions](open-questions.md) |
