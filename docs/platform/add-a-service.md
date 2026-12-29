---
type: how-to
summary: "Add a new microservice to an existing domain: declare its namespace, write its InputProvider and confirm that the domain ResourceSet renders it."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Add a service

Onboard a new microservice into an existing domain. This page is for anyone who adds a service to the platform. It leaves out how the ResourceSets and the template work: see [Application delivery](application-delivery.md).

## Before you start

- Pick the domain of the service and the database cluster that goes with it: see [Domains](application-delivery.md#domains).

## Steps

1. Declare the namespace in `kubernetes/infra/controllers/namespaces.yaml`, with the label `platform.duynhlab.dev/tier: app`. Kyverno generates the `deny-all-ingress` policy of the namespace from that label.

   That file is the only owner of the namespace. The network policies, database secrets and edge routes land in the namespace before `apps-local` runs, and a Kustomization does not create namespaces. The domain template renders no Namespace. It used to, and every ResourceSet apply then took the Namespace over and deleted the labels missing from its copy (2026-09-29).

2. Create the InputProvider file `kubernetes/apps/services/<name>.yaml`:

   ```yaml
   apiVersion: fluxcd.controlplane.io/v1
   kind: ResourceSetInputProvider
   metadata:
     name: rsip-<name>
     namespace: default
     labels:
       app.kubernetes.io/part-of: backend-services
       platform.duynhlab.dev/domain: <domain>
   spec:
     type: Static
     defaultValues:
       name: <name>
       namespace: <name>
       image_tag: "sha-<short>"
       replicaCount: 1
       # Pick the cluster of the domain. On platform-db (user, review,
       # notification, shipping), through the CNPG pooler:
       db_host: "platform-db-pooler-rw.platform.svc.cluster.local"
       db_port: "5432"
       db_migration_host: "platform-db-rw.platform.svc.cluster.local"
       # On product-db (product, cart, checkout, order, payment, inventory),
       # through PgDog:
       # db_host: "pgdog-product.product.svc.cluster.local"
       # db_port: "6432"
       # db_pool_max_conn_lifetime: "45s"
       # db_migration_host: "product-db-rw.product.svc.cluster.local"
       db_runtime_secret: "<cluster>-<name>-runtime-secret"
       db_migrator_secret: "<cluster>-<name>-migrator-secret"
       db_sslmode: "verify-full"
       db_ca_secret: "<cluster>-ca-trust"
       db_password_file: "/etc/db/secret/password"
       pool_max: "10"
   ```

   `<cluster>` is `platform-db` or `product-db`. The database, its roles and the three Secrets (runtime, migrator and CA trust) must exist first: see [PostgreSQL authorization](../databases/postgresql/authorization.md). A service without PostgreSQL, such as `analytics`, needs a domain template of its own.

3. Allow the callers of the service. The generated policy denies all ingress, so add `kubernetes/infra/configs/network-policies/<name>.yaml` with the namespaces that may call it, and list the file in the `kustomization.yaml` of that directory.

4. Validate and deploy. The second command pushes your working tree to the Kind cluster:

   ```bash
   make validate
   make sync
   ```

## Where it lives

| Object | File |
|---|---|
| Namespaces, the only owner | [`kubernetes/infra/controllers/namespaces.yaml`](repo:homelab/kubernetes/infra/controllers/namespaces.yaml) |
| Service InputProviders | [`kubernetes/apps/services/`](repo:homelab/kubernetes/apps/services/) |
| Ingress allow rules, one file for each namespace | [`kubernetes/infra/configs/network-policies/`](repo:homelab/kubernetes/infra/configs/network-policies/) |

## Verify

The domain ResourceSet discovers the new InputProvider by itself:

```bash
kubectl get resourceset rs-<domain> -n default
kubectl get helmrelease <name> -n <name>
kubectl get pods -n <name>
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `make validate` fails on the namespace | The namespace is missing or unlabelled. Declare it as in step 1. |
| The ResourceSet or the HelmRelease is not Ready | Follow [Debug a failed delivery](application-delivery.md#debug-a-failed-delivery). |

## Related

- [Application delivery](application-delivery.md): the ResourceSet architecture and the template contract.
- [Roll out a service image](roll-out-a-service-image.md): change the image that the new service runs.
- [Flux waves](flux-waves.md): the waves that prepare the namespace before `apps-local`.
