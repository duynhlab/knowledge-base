---
type: reference
summary: "Look up GKE Service names, Cloud DNS private zone settings and naming patterns for each environment."
verified: ""
---

# GKE internal DNS on GCP

Use this reference when choosing a hostname for a GKE workload. For the deployed Kind platform, see [in-cluster hostnames](../services/communication.md#hostnames).

## Service names

| Service | Namespace | Fully qualified domain name (FQDN) |
|---|---|---|
| `notification` | `notification` | `notification.notification.svc.cluster.local` |
| `product` | `product` | `product.product.svc.cluster.local` |

**`cluster.local`** is Kubernetes' default domain for in-cluster Service discovery. It requires no registrar registration and, by default, resolves only inside the cluster. A Service FQDN has this form:

```text
<service-name>.<namespace>.svc.cluster.local
```

| Caller in the same cluster | Address |
|---|---|
| Same namespace | The Service name alone suffices, as in `http://notification:8080`. |
| Different namespace | Use `http://notification.notification.svc` or the full `...svc.cluster.local` name. |

### Calling the notification service

A caller can send this request using default Kubernetes DNS alone.

```http
POST http://notification.notification.svc.cluster.local:8080/notification/v1/internal/notifications/email
```

## Pod DNS resolution

| Component | Role |
|---|---|
| DNS server | A Standard cluster uses **kube-dns** by default, which Pods reach through the `kube-dns` Service in `kube-system`. From kube-dns 1.36 it runs on CoreDNS. A new Autopilot cluster uses **Cloud DNS for GKE**, and that provider cannot be changed. |
| Pod resolver | The Pod's `/etc/resolv.conf` points to the `kube-dns` Service address with kube-dns, to `169.254.169.254` with Cloud DNS, or to `169.254.20.10` with Cloud DNS and NodeLocal DNSCache. Its search domains typically include `namespace.svc.cluster.local`, `svc.cluster.local` and `cluster.local`, so short names resolve in the appropriate namespace. |
| Service discovery | The provider answers queries for `*.svc.cluster.local`. With kube-dns, no Cloud DNS zone is involved. With Cloud DNS for GKE, Cloud DNS manages the records of the Services. |
| External queries | kube-dns acts as a recursive resolver: it forwards other names to its upstream servers. The `upstreamNameservers` and `stubDomains` keys of the `kube-dns` ConfigMap override them. |

## Private zones

| Setting | Value or effect |
|---|---|
| Visibility | A **Cloud DNS private zone** is a managed zone with `visibility=private`. Examples include `gke.internal.` and `svc.gke.prod.`. |
| Network scope | Attach one or more VPC networks through the private visibility configuration. Only the networks you select may query the zone. VPC Network Peering does not share it: authorize the peered network too, or create a DNS peering zone. The public internet cannot resolve it. |
| Records | Add records such as A or CNAME records for internal endpoints such as an internal load balancer (ILB) or a VM. A ClusterIP is reachable only from inside its cluster, so it is a poor target. |
| Clients | VMs can resolve names such as `notification.prod.gke.internal`. Pods can resolve them if the cluster DNS provider sends the query to the VPC resolver. |

Pods that need only `svc.cluster.local` names require no Cloud DNS zone. Private zones support stable names per environment, organization-wide naming standards and names for endpoints outside the cluster abstraction, such as ILB or PSC endpoints.

GKE offers two DNS providers: kube-dns and Cloud DNS for GKE. Cloud DNS for GKE has three scopes: cluster scope, additive VPC scope on top of it, and VPC scope. VPC scope makes the Service names resolvable in the whole VPC, and Autopilot does not support it.

### Creating a zone and record with gcloud

An operator uses `gcloud` to create a private zone attached to a VPC.

```bash
# Replace PROJECT_ID, VPC_NAME, ZONE_NAME as needed
gcloud dns managed-zones create "${ZONE_NAME}" \
  --project="${PROJECT_ID}" \
  --description="Private DNS for GKE internal services" \
  --dns-name="gke.internal." \
  --visibility=private \
  --networks="${VPC_NAME}"
```

Add an A record for an internal load balancer or static IP. Replace the example IP with the ILB or endpoint IP in your VPC.

```bash
gcloud dns record-sets create notification.prod.gke.internal. \
  --project="${PROJECT_ID}" \
  --zone="${ZONE_NAME}" \
  --type=A \
  --ttl=300 \
  --rrdatas="10.0.0.50"
```

### Defining the zone and record with Terraform

An operator can declare the private zone and its notification record together.

```hcl
resource "google_dns_managed_zone" "gke_private" {
  name        = "gke-internal"
  dns_name    = "gke.internal."
  visibility  = "private"
  description = "Private DNS for GKE workloads"

  private_visibility_config {
    networks {
      network_url = var.vpc_id
    }
  }
}

resource "google_dns_record_set" "notification_prod" {
  name         = "notification.prod.gke.internal."
  type         = "A"
  ttl          = 300
  managed_zone = google_dns_managed_zone.gke_private.name
  rrdatas      = [var.notification_ilb_ip]
}
```

### Forwarding a private suffix with kube-dns

On a Standard cluster, custom upstream servers can hide a private zone from Pods. To send one suffix to a chosen resolver, add it to `stubDomains` in the `kube-dns` ConfigMap in `kube-system`. The address `169.254.169.254` is the metadata server, the resolver that VMs of the VPC use:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: kube-dns
  namespace: kube-system
data:
  stubDomains: |
    {
      "gke.internal": ["169.254.169.254"]
    }
```

Cloud DNS for GKE reads the same ConfigMap on Standard clusters and turns each entry into a forwarding zone. The method does not apply to Autopilot.

**Note:** A wrong entry can break DNS for the entire cluster. Test the change on a dev cluster and keep a backup of the ConfigMap.

## Environment naming

| Approach | Configuration | Effect |
|---|---|---|
| Separate clusters | One GKE cluster or project per environment | Each has separate `cluster.local` namespaces and clearer security boundaries. |
| Separate namespaces | One cluster with `dev`, `uat` and `prod` namespaces | FQDNs differ by namespace, as in `notification.dev.svc.cluster.local` and `notification.prod.svc.cluster.local`. |
| Private DNS per environment | Cloud DNS names such as `*.dev.gke.internal` and `*.prod.gke.internal` | Records point to the ILB of the environment. Clients use the full name. |

| Optional naming pattern | Example |
|---|---|
| Suffix | `api.notification.dev.gke.internal` and `api.notification.prod.gke.internal`, both in the private zone `gke.internal`. |
| Subdomain | A private subdomain such as `dev.gke.example.com`. Keep its meaning distinct from `cluster.local` in runbooks. |

Use one naming standard for application base URLs and one source of truth in Helm values or a ConfigMap. Separate environments through IAM and NetworkPolicy.

## Related

- [API hostnames](../services/communication.md#hostnames) lists the platform's in-cluster naming examples.
- [Understanding DNS options for GKE](https://cloud.google.com/blog/products/networking/understanding-dns-options-for-gke) describes GKE resolver options.
- [About kube-dns for GKE](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/kube-dns) covers the default provider, `stubDomains` and `upstreamNameservers`.
- [About Cloud DNS for GKE](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/about-cloud-dns) covers the scopes and the ConfigMap support.
- [Troubleshoot Cloud DNS in GKE](https://cloud.google.com/kubernetes-engine/docs/troubleshooting/cloud-dns) covers Cloud DNS integration.
- [Cloud DNS private zones](https://cloud.google.com/dns/docs/zones#create-private-zones) covers zone creation.
- [Scopes and hierarchies](https://cloud.google.com/dns/docs/scopes) describes Cloud DNS scopes.
- [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/) describes Kubernetes DNS names.
