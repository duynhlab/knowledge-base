---
type: how-to
summary: "Add a KEDA scaler to a new Temporal worker, verify it, tune its numbers, pause it for a drill and check a KEDA upgrade."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Operate worker autoscaling

Add a KEDA scaler to a new Temporal worker, then verify, tune and pause it. This page is for someone who ships a worker or runs a drill on one. It leaves out why the scaler is built this way: see [Worker autoscaling](worker-autoscaling.md).

## Steps

These steps add a scaler to a new worker. Steps 1 to 4 are the changes that have to line up. The field people get wrong is `taskQueue`, in step 1.

1. Copy the template `kubernetes/apps/order-fulfillment-scaler.yaml`. Change `metadata.name`, `metadata.namespace`, `spec.workerDeploymentRef.name`, and `triggers[0].metadata.taskQueue`.

   `taskQueue` must equal the `TASK_QUEUE` env value of the worker exactly. The controller injects the worker's identity, but it does **not** inject this field. A typo here scales on a queue that does not exist, and the scaler quietly reports a backlog of zero forever.

2. Leave the three sentinels as `""`. `workerDeploymentName`, `workerDeploymentBuildId` and `namespace` are controller-owned. Present-and-empty means "inject". **Absent means "leave alone"**, which silently scales on the whole queue and not on the share of this version. The webhook rejects a non-empty value. The same holds for `scaleTargetRef: {}`.

3. Remove `spec.replicas` from the `WorkerDeployment` of the worker (see [Two writers on one replica field](worker-autoscaling.md#two-writers-on-one-replica-field)). `make validate` fails if you forget.

4. Add nothing to the KEDA release. `ScaledObject` is already in `workerResourceTemplate.allowedResources`, which drives both the webhook allow-list and the RBAC of the controller.

5. Validate the manifests and sync them to the cluster. The second command changes the cluster.

   ```bash
   make validate && make sync
   ```

6. Check the result with the block in [Verify](#verify).

## Tune the numbers

| Knob | Now | Raise it when | Cost of raising |
|---|---|---|---|
| `targetQueueSize` | `5` | scale-out is too twitchy. Desired replicas is `ceil(backlog / target)`, so `5` first scales out at a backlog of 6 | slower reaction to a real burst |
| `maxReplicaCount` | `3` | the queue stays deep at max. `KubeHPAMaxedOut` is the signal | Kind has been CPU-starved before; check node allocatable first |
| `minReplicaCount` | `1` | | **do not lower.** A draining version with no pollers stalls its pinned workflows silently. Scale-from-zero is declined here on purpose |
| `pollingInterval` | `15` (seconds) | the API budget binds (below) | up to `pollingInterval` of extra latency before a burst is seen |
| `cooldownPeriod` | `120` (seconds) | replicas flap after a spike | idle pods held longer |

### The API budget

KEDA polls and does not scrape, against `FrontendGlobalWorkerDeploymentReadRPS = 50` per Temporal namespace. The cost is `(number of ScaledObjects) / pollingInterval` requests per second. Two templates at one version each on a 15 s poll is **≈ 0.13 RPS**, under 0.3 % of the budget. It becomes a real constraint only in the hundreds of queues × versions. The upstream table puts 250 scalers on a 10 s poll at half the budget.

## Pause scaling safely

For a drain drill or a debugging session, pause the **rendered** `ScaledObject` and do not patch replicas. A patch to `WorkerDeployment.spec.replicas` puts the controller back into managed mode and reintroduces the [two-writer fight](worker-autoscaling.md#two-writers-on-one-replica-field).

The commands below annotate the first `ScaledObject` in namespace `order` on the cluster, which freezes its replica count. The last command removes the annotation.

```bash
SO=$(kubectl -n order get scaledobject -o name | head -1)
kubectl -n order annotate $SO autoscaling.keda.sh/paused=true --overwrite
# ... do the thing, then:
kubectl -n order annotate $SO autoscaling.keda.sh/paused-
```

While the annotation is set, KEDA stops its scaling loop and deletes the HPA of the `ScaledObject`, so the replica count stays where it is. KEDA creates the HPA again when the annotation goes. The controller re-renders the object on reconcile. Check that the annotation survived if the pause needs to outlive a rollout.

## Upgrade KEDA

Before a bump, read the notes of the `temporal` scaler in the KEDA changelog, then check that neither template uses a field that the new version drops. KEDA deprecated three trigger fields in favour of the Worker Deployment fields: `buildId`, `selectAllActive` and `selectUnversioned`. In 2.21.2 they are still accepted but no longer change what the scaler reads. This grep, in the platform repository, must print nothing:

```bash
grep -rE "buildId|selectAllActive|selectUnversioned" kubernetes/apps/*-scaler.yaml
```

`includeRunningWorkflowCount` is also unused on purpose, because `minReplicaCount: 1` already keeps one replica.

## Where it lives

| Object | File |
|---|---|
| Scaler template to copy | [`kubernetes/apps/order-fulfillment-scaler.yaml`](repo:homelab/kubernetes/apps/order-fulfillment-scaler.yaml) |
| Scaler template of the checkout worker | [`kubernetes/apps/checkout-abandon-scaler.yaml`](repo:homelab/kubernetes/apps/checkout-abandon-scaler.yaml) |

## Verify

Run this block after any change to a scaler. Each command reads from the cluster and changes nothing.

```bash
# 1. Did the controller render one per live version, and inject the identity?
kubectl get scaledobject -A -o yaml | yq '.items[] | {
  "name": .metadata.name, "target": .spec.scaleTargetRef.name,
  "trigger": .spec.triggers[0].metadata }'
#    expect workerDeploymentName: <ns>/<wd-name>, workerDeploymentBuildId: <build>,
#    namespace: mop — all three written by the controller from the "" sentinels

# 2. Does the autoscaler actually own replicas?
kubectl -n order get wd order-fulfillment -o jsonpath='{.spec.replicas}'   # must print nothing

# 3. Is the HPA healthy, or starved of its metric?
kubectl -n order describe hpa | grep -E "ScalingActive|AbleToScale|FailedGetExternalMetric"

# 4. Per-version status, including render failures the webhook let through
kubectl get workerresourcetemplate -A -o jsonpath='{.items[*].status.versions}' | jq .
```

## Related

- [Worker autoscaling](worker-autoscaling.md): why the scaler is rendered per version, and the traps behind each step.
- [Temporal workflow registry](registry.md): the workers and task queues that a scaler can target.
- [KEDA runbooks](../runbooks/keda/README.md): the alerts for this component.
