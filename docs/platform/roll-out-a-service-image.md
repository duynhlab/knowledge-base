---
type: how-to
summary: "Run a new service image on Kind through a pin pull request, and release the versioned order worker with a one-line change."
verified: "2026-12-30 homelab@95b11f43"
---

# Roll out a service image

Move the image pin of a service so that Kind runs a new build, then confirm the rollout. This page is for anyone who ships a change from an application repository to the cluster. It leaves out why tags are pinned: see [Image tags](application-delivery.md#image-tags).

Kind is the dev environment. It runs the `sha-<short>` images that the `dev` branch of each application repository builds ([Branching and release](../ci-cd/branching-and-release.md#run-a-change-on-kind)). A push to `dev` does **not** update the platform repository or deploy to Kind automatically. A pin pull request does.

## Steps

1. Merge the change into the `dev` branch of the application repository and read the `sha-<short>` tag from the `build` job summary.

2. Update every consumer of that image in the platform repository in one pin pull request. [Which files pin an image](#which-files-pin-an-image) lists them.

3. Validate before you publish the manifests:

   ```bash
   make validate
   ```

4. Reconcile Kind. Bootstrap a missing cluster with `make up`. Use `make sync` for an existing cluster. `make sync` pushes your working tree to the cluster:

   ```bash
   make sync
   make flux-status
   flux get helmreleases -A
   kubectl get pods -n <service>
   kubectl get pods -n <service> \
     -o jsonpath='{.items[*].spec.containers[*].image}'
   ```

5. Confirm the rollout as [Verify](#verify) describes.

6. Run the local-stack E2E audit (its runbook is in [Where it lives](#where-it-lives)) and the [Kind E2E audit](repo:homelab/docs/operations/kind-e2e-audit.md) on the pinned commits. Every row must pass before those commits are promoted and tagged.

A release tag adds `X.Y.Z` to the same digest, so Kind does not need a new pin after the release. Pinning `X.Y.Z` instead of the `sha-<short>` changes the name, not the image.

**Note:** The `$imagepolicy` comments are update markers. Without active `ImagePolicy` and `ImageUpdateAutomation` resources they have no runtime effect.

### Which files pin an image

| Image | Required pin in the platform repository |
|-------|----------------------|
| Standard service | `kubernetes/apps/services/<service>.yaml` → `image_tag` |
| Checkout | Checkout service pin **and** `kubernetes/apps/checkout-worker.yaml` |
| Payment | Payment service pin **and** `kubernetes/apps/mockpay.yaml` |
| Frontend | `kubernetes/apps/frontend-rs.yaml` |
| Backoffice portal | `kubernetes/apps/backoffice-rs.yaml`. The tag is only deployable if its build carried the cluster build args (see the comment in the file) |
| Order API | `kubernetes/apps/services/order.yaml` → `image_tag` |
| Order worker | **One line**: the `image:` tag in `kubernetes/apps/order-worker.yaml`. Nothing else: see [Release the order worker](#release-the-order-worker) |

## Release the order worker

Releasing the order worker is **one line and no manual step** ([ADR-054](../decisions/adr/ADR-054-temporal-worker-controller/)). The earlier instructions describe a model that no longer exists: add `order-worker-<build>.yaml` side by side, run the activation Job, delete the old file at `DRAINED`. The [RFC-0021 cutover/rollback](../decisions/rfc/RFC-0021/cutover-rollback.md) runbook is kept as the **historical** procedure. Do not follow it.

The commands edit one manifest and push your working tree to the cluster:

```bash
# 1. Edit ONE line. Nothing else in the file changes.
$EDITOR kubernetes/apps/order-worker.yaml     # image: ...order-service:<new tag>

# 2. Validate, then publish.
make validate && make flux-push && make flux-sync

# 3. Watch the controller do the rest. Ramp % walks the rollout.steps.
kubectl -n order get wd order-fulfillment -w
#   NAME               CURRENT      TARGET       RAMP %
#   order-fulfillment  <old build>  <new build>  10   -> 50 -> (empty when promoted)
```

`checkout-worker` follows the same lifecycle ([ADR-064](../decisions/adr/ADR-064-all-workers-under-controller/)). It is the `WorkerDeployment` `checkout-abandon` in the `checkout` namespace. Its `image:` tag moves in the same pull request as the checkout service pin, because both run one image on one tag.

### Steps that the controller retired

You do NOT do any of these:

| Retired step | Why |
|---|---|
| Copy the manifest to a new filename | There is one `WorkerDeployment`, forever. The controller creates the per-version `Deployment`s |
| Set `TEMPORAL_WORKER_BUILD_ID` | The controller **derives** the build id and injects it. Hand-setting it gives the pod two identities; `make validate` rejects that |
| Update `service.version` | It is read from the `temporal.io/build-id` pod label via `fieldRef`, so it follows the build id by itself |
| Run `kubectl create job --from=cronjob/temporal-worker-set-current-version` | The CronJob is deleted. The controller sets the Current version through the Temporal API |
| Read `describe-version` and delete the old file | `sunset` does it: scale to zero 1h after the server reports the version `drained`, then delete on the next reconcile (`deleteDelay: 0s`) |

### The build id

The build id is not the image tag, and that surprises people. It is the image prefix plus a hash of the whole pod template, so a resources or env edit mints a version too. That is stricter than the old tag-only rule, and it is the reason a release is one line. The build id is written down nowhere in git. Read the live value:

```bash
kubectl -n order get wd order-fulfillment      # CURRENT / TARGET / RAMP % are printer columns
kubectl -n order get po -L temporal.io/build-id
```

## Where it lives

| Object | File |
|---|---|
| Service InputProviders, which hold `image_tag` | [`kubernetes/apps/services/`](repo:homelab/kubernetes/apps/services/) |
| Order API pin | [`kubernetes/apps/services/order.yaml`](repo:homelab/kubernetes/apps/services/order.yaml) |
| `WorkerDeployment` of the order worker | [`kubernetes/apps/order-worker.yaml`](repo:homelab/kubernetes/apps/order-worker.yaml) |
| Checkout worker | [`kubernetes/apps/checkout-worker.yaml`](repo:homelab/kubernetes/apps/checkout-worker.yaml) |
| HelmRelease `mockpay` | [`kubernetes/apps/mockpay.yaml`](repo:homelab/kubernetes/apps/mockpay.yaml) |
| ResourceSet `rs-frontend` | [`kubernetes/apps/frontend-rs.yaml`](repo:homelab/kubernetes/apps/frontend-rs.yaml) |
| ResourceSet `rs-backoffice` | [`kubernetes/apps/backoffice-rs.yaml`](repo:homelab/kubernetes/apps/backoffice-rs.yaml) |
| Local-stack E2E audit runbook | [`local-stack/docs/e2e-audit.md`](repo:homelab/local-stack/docs/e2e-audit.md) |

## Verify

Confirm that the affected Kustomization and HelmRelease are Ready, that the rollout is healthy, and that the pod runs the exact tag that you pinned. A local-stack pass does not waive a Kind failure: admission, NetworkPolicy, TLS, CNPG, secrets and Flux behavior exist only in the cluster gate.

For the order worker, verify an actual saga. The audit row is [K4.10 of the Kind E2E audit](repo:homelab/docs/operations/kind-e2e-audit.md#k4-the-real-edge-and-identity), which drives a checkout to confirm and asserts `Status COMPLETED` with a `BuildId` equal to the `CURRENT` that the watch command prints.

## Roll back

Rolling the order worker back is the same one line in reverse: set the tag to the previous image.

If that template was deployed before, the build id is **the same one it had**. `ComputeBuildID` is deterministic over the image reference plus the pod template, so a revert promotes that version again rather than minting a third. If the controller already deleted the drained Deployment, it creates one with the same build id. A new id appears only for a template that this `WorkerDeployment` has never carried. This was verified on the cluster on 2026-08-22: reverting a memory-limit change re-promoted `2.5.0-498f` with its original `healthySince`, and the abandoned build moved into `status.deprecatedVersions`.

Either way the build that you abandon drains on its own, and workflows already pinned to it keep running to completion on it. That is the guarantee, and it is why a rollback needs no hurry.

## Related

- [Application delivery](application-delivery.md): how a pin reaches a HelmRelease.
- [Branching and release](../ci-cd/branching-and-release.md): the `dev` to `main` flow that produces the images.
- [Kind E2E audit](repo:homelab/docs/operations/kind-e2e-audit.md): the gate that every pinned commit must pass.
- [ADR-054](../decisions/adr/ADR-054-temporal-worker-controller/): the controller that versions the order worker.
- [RFC-0021 cutover and rollback](../decisions/rfc/RFC-0021/cutover-rollback.md): the historical procedure.
