---
type: hub
summary: "Trace an order through Temporal and determine whether the right worker queue is scaling."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Temporal & KEDA

An order is waiting for fulfillment, yet the worker count has barely changed. Is the workflow waiting for an event, or is a task waiting for a worker? Learn to distinguish those states before changing capacity.

## Chapters

1. [How Temporal works](temporal.md) — Distinguish workflow state from the activities a worker executes.
2. [Workflows and their workers](registry.md) — Match the order workflow to its owner, queue and worker.
3. [Backlog and autoscaling](worker-autoscaling.md) — Connect a queue measurement to the KEDA scaling decision.

## What does a zero backlog mean?

Compare the task queue polled by the worker with the queue watched by the scaler. A typo can leave the scaler watching an empty queue while real work accumulates elsewhere. When both names match, check the workflow history for a timer or pending event.

## Reference

- [Workflow diagrams](diagrams/README.md) — follow handoffs between services.
- [Temporal](../runbooks/temporal/README.md) and [KEDA](../runbooks/keda/README.md) runbooks — investigate execution and scaling separately.
- [Open questions](open-questions.md) — check unresolved assumptions.

## Hands-on labs

1. [Inspect worker autoscaling](worker-autoscaling-operations.md) — Match the trigger to its queue and verify the scaling response.
