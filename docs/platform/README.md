---
type: hub
summary: "Trace an image from a Git change to the Pod that serves a request."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Platform & GitOps

The build passed. Why is the service still running yesterday’s image? Follow one request to the Pod that handled it, then trace that Pod’s image back to the change in Git.

## Chapters

1. [Request path](diagrams/README.md) — Find the gateway, service and workload behind a URL.
2. [How Flux orders changes](flux-waves.md) — Identify the dependency that can hold up reconciliation.
3. [Application delivery](application-delivery.md) — Follow an image pin through the service definition and Helm release.

## Where did the change stop?

Compare the image in the registry, the version pinned in Git and the image running in the Pod. If Git still names the previous version, a fresh reconciliation will keep deploying it. If Git already names the new version, inspect the [Flux dependencies](flux-waves.md#conventions) and [release status](application-delivery.md#debug-a-failed-delivery).

## Reference

- [Architecture atlas](architecture/README.md) and [delivery reference](delivery-map.md) — locate a component, its manifests and the integration notes.
- [Release pipeline](../ci-cd/README.md) — check which artifact passed the gates.
- [Flux troubleshooting](delivery-map.md#troubleshooting) — select a runbook by symptom.

## Hands-on labs

1. [Bootstrap a Kind cluster](setup.md) — Check that Flux reconciles the dependencies.
2. [Add a service](add-a-service.md) — Find the new workload in its namespace.
3. [Roll out an image](roll-out-a-service-image.md) — Verify the running version and identify the rollback point.
