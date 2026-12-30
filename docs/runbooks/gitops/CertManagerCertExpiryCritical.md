---
type: runbook
severity: critical
category: gitops
source: "`.../prometheusrules/gitops/cert-manager-alerts.yaml`"
metrics: "`certmanager_certificate_expiration_timestamp_seconds`"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Platform → cert-manager"
local_stack: "not present — the compose stack runs no cert-manager"
---

# CertManagerCertExpiryCritical

## Meaning

A certificate expires within **24 hours** and has not renewed. Almost every
certificate here lives 90 days and sets `renewBefore: 360h`, so renewal starts 15
days before expiry. Reaching 24 hours means renewal has
been failing for two weeks — this is the end of a slow failure, not a sudden
one. [CertManagerCertExpiringSoon](CertManagerCertExpiringSoon.md) should have
fired six days earlier.

The scrape renames the certificate's own namespace to `exported_namespace`. The
`namespace` label, and the namespace in the alert text, say `cert-manager` for
every certificate. Read `name` and `exported_namespace`.

## Impact

Depends on which certificate, and on this platform they are not equivalent:

- **Edge certificate** (`platform-edge-tls` in `envoy-gateway`) — one certificate
  covers `duynh.me` and `*.duynh.me`. HTTPS fails for everything behind Envoy
  Gateway: the SPA, the API, Keycloak and Grafana.
- **Database certificates** (`product-db-server-tls`, `pgdog-product-tls`,
  `platform-db-server-tls`, `platform-db-pooler-tls`, …) — the services connect
  with `verify-full`, so new database connections fail.
- **Webhook certificate** (`temporal-worker-controller-serving-cert` in
  `temporal`) — changes to a `WorkerResourceTemplate` are refused.

Kyverno, KEDA and the Envoy Gateway control plane make their own certificates.
This alert does not cover them.

## Diagnosis

```bash
# Soonest expiry first
kubectl get certificate -A --sort-by=.status.notAfter \
  -o custom-columns='NS:.metadata.namespace,NAME:.metadata.name,NOTAFTER:.status.notAfter,RENEWAL:.status.renewalTime,FAILED:.status.failedIssuanceAttempts'

kubectl describe certificate -n <ns> <name> | tail -30
kubectl get certificaterequest -n <ns>
kubectl describe clusterissuer homelab-ca
kubectl logs -n cert-manager deploy/cert-manager --tail=200 | grep -i error
```

The `CertificateRequest` is where renewal actually
fails; the `Certificate` object only reports the outcome. A certificate from an
ACME issuer also has an `Order` and a `Challenge`. The local cluster uses no ACME
issuer.

### PromQL

```promql
certmanager_certificate_expiration_timestamp_seconds - time() < 24 * 3600
(certmanager_certificate_expiration_timestamp_seconds - time()) / 3600     # hours left
certmanager_certificate_ready_status{condition="False"} == 1
```

## Mitigation

1. Read why renewal fails — issuer unreachable, a challenge that cannot be
   solved, or a misconfigured issuer.
2. Force a renewal once the cause is fixed:
   ```bash
   cmctl renew -n <ns> <name>     # the cert-manager CLI; changes the certificate
   ```
   After a failure cert-manager waits before it tries again: 1 hour first, then
   longer after each failure. `cmctl renew` skips that wait. Deleting a
   `CertificateRequest` does not start a renewal.
3. Do not hand-craft a Secret to buy time. cert-manager owns it and will
   overwrite, and you will have hidden the failure.
4. This platform issues from the ClusterIssuer `homelab-ca`, so an expiring cert is usually a
   cert-manager or issuer problem rather than an external ACME failure.

## Escalation

Critical, with a hard deadline. Escalate immediately — unlike most alerts, the
consequence lands at a known time whether or not anyone is looking.

## Related

- [CertManagerCertExpiringSoon](CertManagerCertExpiringSoon.md) — the 7-day
  warning that preceded this.
- [CertManagerCertNotReady](CertManagerCertNotReady.md) — the issuance failure
  underneath.
- [FluxHelmReleaseNotReady](FluxHelmReleaseNotReady.md) — cert-manager runs as a
  HelmRelease.
