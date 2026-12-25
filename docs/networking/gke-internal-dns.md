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

**`cluster.local`** is Kubernetes' default domain for in-cluster Service discovery. It requires no registrar registration and applies only inside the cluster, including on nodes that resolve names through CoreDNS/kube-dns. A Service FQDN has this form:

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
| DNS server | On modern GKE, Pods use **CoreDNS**, usually in `kube-system`, through the `kube-dns` Service `ClusterIP`. |
| Pod resolver | The Pod's `/etc/resolv.conf` points to that address. Its search domains typically include `namespace.svc.cluster.local`, `svc.cluster.local` and `cluster.local`, so short names resolve in the appropriate namespace. |
| Service discovery | The CoreDNS `kubernetes` plugin answers queries for `*.svc.cluster.local` using Services and Endpoints from the API Server. Kubernetes and CoreDNS manage these names without Cloud DNS. |
| External queries | CoreDNS usually forwards queries for internet names such as `google.com` to the node or VPC upstream resolver, depending on the `forward` or `proxy` configuration in the `Corefile`. |

## Private zones

| Setting | Value or effect |
|---|---|
| Visibility | A **Cloud DNS private zone** is a managed zone with `visibility=private`. Examples include `gke.internal.` and `svc.gke.prod.`. |
| Network scope | Attach one or more VPC networks through the private visibility configuration. Only resources in those VPCs or correctly peered networks can resolve the zone. The public internet cannot resolve it. |
| Records | Add records such as A or CNAME records for internal endpoints such as a ClusterIP, ILB or VM. |
| Clients | VMs can resolve names such as `notification.prod.gke.internal`. Pods can resolve them if Pod DNS forwards to the VPC resolver or CoreDNS has a stub or forward configuration for the zone. |

Pods that need only `svc.cluster.local` names require no Cloud DNS zone. Private zones support stable names per environment, organization-wide naming standards and names for endpoints outside the cluster abstraction, such as ILB or PSC endpoints.

GKE DNS options include kube-dns, CoreDNS and Cloud DNS integration. Cloud DNS for GKE may combine managed zones scoped to a cluster or VPC. Availability varies by time and region.

### Creating a zone and record with gcloud

An operator uses `gcloud` to create a private zone attached to a VPC.

```bash
# Replace PROJECT_ID, VPC_NAME, ZONE_NAME as needed
gcloud dns managed-zones create "${ZONE_NAME}" \
  --project="${PROJECT_ID}" \
  --description="Private DNS for GKE internal services" \
  --dns-name="gke.internal." \
  --visibility=private \
  --networks="https://www.googleapis.com/compute/v1/projects/${PROJECT_ID}/global/networks/${VPC_NAME}"
```

Add an A record for an internal load balancer or static IP. Replace the example IP with the ILB or endpoint IP in your VPC.

```bash
gcloud dns record-sets create notification.prod.gke.internal. \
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

### Forwarding a private suffix with CoreDNS

When Pods need to resolve `*.gke.internal` through VPC Cloud DNS, configure the `coredns` ConfigMap in `kube-system`. Add a stub or forward for the `gke.internal` suffix to the appropriate VPC internal resolver endpoint. Consult Google's GKE documentation for resolver addresses and version constraints.

**Note:** A CoreDNS configuration error can break DNS for the entire cluster. Test the change on a dev cluster and keep a backup of the `Corefile`.

## Environment naming

| Approach | Configuration | Effect |
|---|---|---|
| Separate clusters | One GKE cluster or project per environment | Each has separate `cluster.local` namespaces and clearer security boundaries. |
| Separate namespaces | One cluster with `dev`, `uat` and `prod` namespaces | FQDNs differ by namespace, as in `svc.dev.svc.cluster.local` and `svc.prod.svc.cluster.local`. |
| Private DNS per environment | Cloud DNS names such as `*.dev.gke.internal` and `*.prod.gke.internal` | Records point to the corresponding ILB or ClusterIP. Clients may need full FQDNs or CoreDNS forwarding. |

| Optional naming pattern | Example |
|---|---|
| Suffix | `api.notification.dev.internal` and `api.notification.prod.internal`. Possible private zones include `internal` and `gke.company.com`. |
| Subdomain | A private subdomain such as `dev.gke.company.local`. Keep its meaning distinct from `cluster.local` in runbooks. |

Use one naming standard for application base URLs and one source of truth in Helm values or a ConfigMap. Separate environments through IAM and NetworkPolicy.

## Related

- [API hostnames](../services/communication.md#hostnames) lists the platform's in-cluster naming examples.
- [Understanding DNS options for GKE](https://cloud.google.com/blog/products/networking/understanding-dns-options-for-gke) describes GKE resolver options.
- [Troubleshoot Cloud DNS in GKE](https://cloud.google.com/kubernetes-engine/docs/troubleshooting/cloud-dns) covers Cloud DNS integration.
- [Cloud DNS private zones](https://cloud.google.com/dns/docs/zones#create-private-zones) covers zone creation.
- [Scopes and hierarchies](https://cloud.google.com/dns/docs/scopes) describes Cloud DNS scopes.
- [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/) describes Kubernetes DNS names.
