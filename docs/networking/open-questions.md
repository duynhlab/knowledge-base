---
type: audit
summary: "The open questions about the networking guides: what the repositories cannot settle, and what would settle it."
verified: ""
---

# Open questions about the networking guides

The guides were checked against the platform repository on 2026-12-29. These are the statements that check could not settle. Each one names the test that would settle it. The dated audits and the diagrams were not part of the check.

## GKE internal DNS on GCP

Page: [gke-internal-dns.md](gke-internal-dns.md).

| Statement on the page | Doubt |
|---|---|
| Pods resolve a Cloud DNS private zone when the cluster DNS provider sends the query to the VPC resolver, and custom upstream servers can hide the zone. | The Google pages read on 2026-12-29 describe `stubDomains`, `upstreamNameservers` and `169.254.169.254`, but none states the default path from kube-dns to a private zone. To settle it: on a GKE Standard cluster, run `nslookup` for a private-zone name from a Pod, with and without `upstreamNameservers`. |
