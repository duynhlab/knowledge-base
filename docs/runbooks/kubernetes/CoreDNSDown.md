---
type: runbook
severity: critical
category: availability
source: "`.../prometheusrules/kubernetes/controlplane-alerts.yaml`"
metrics: "`absent(up{job=\"kube-dns\"} == 1)` — 2 targets on this cluster"
status: active
verified: "2026-12-30 homelab@d83c9651"
dashboard: "Kubernetes → Kubernetes Cluster Overview (no CoreDNS panel)"
local_stack: "not present — no Kubernetes in the compose stack"
---

# CoreDNSDown

## Meaning

No CoreDNS instance is answering its scrape. The expression uses `absent()`, so
it also fires if the **scrape target disappears** — a deleted ServiceMonitor
produces the same alert as a dead CoreDNS. Confirm with `kubectl` before
concluding DNS is down.

## Impact

Cluster DNS is the substrate everything else assumes. Without it, every
service-to-service call by name fails: the Go services cannot reach each
other, Flux cannot resolve the registry, the OTel Collector cannot reach its
backends, and the services cannot resolve the database poolers.

Already-established connections survive; anything that needs a fresh lookup does
not. So the failure spreads gradually, which makes the wave of downstream alerts
arrive minutes after the cause.

## Diagnosis

```bash
kubectl get pods -n kube-system -l k8s-app=kube-dns -o wide
kubectl logs -n kube-system -l k8s-app=kube-dns --tail=50
kubectl get servicemonitor -n monitoring kube-dns

# Does resolution actually work, independent of the scrape.
# Creates a temporary Pod. Keep the namespace: Kyverno denies Pods in `default`.
kubectl run "dnstest-$RANDOM" -n kube-system --rm -i --restart=Never --image=busybox:1.36 -- \
  nslookup kubernetes.default.svc.cluster.local
```

That last check is the one that separates "DNS is down" from "the scrape is
down". They need very different responses and this alert cannot tell them apart.

### PromQL

```promql
absent(up{job="kube-dns"} == 1)
count(up{job="kube-dns"} == 1)     # 2 when healthy
sum(rate(coredns_dns_requests_total[5m]))
```

## Mitigation

1. **Pods gone** → the Deployment should recreate them; if it does not, the
   control plane is the problem, not DNS.
2. **Pods up, resolution works** → this is a monitoring failure. Fix the scrape,
   do not touch CoreDNS.
3. **Pods up, resolution fails** → read the logs; a bad Corefile or an upstream
   resolver failure will show there. Flux owns the Corefile
   (`kubernetes/infra/configs/envoy-gateway/coredns.yaml`, Kustomization
   `envoy-gateway-config-local`). Fix it in git: Flux reverts a manual edit.
4. On Kind, both replicas often run on the control-plane node, where kubeadm
   first scheduled them. Read the `NODE` column. Pressure on that node affects
   both.

## Escalation

Critical. Expect co-firing alerts across the platform that are all downstream of
this one; fix here first and do not chase them.

## Related

- [KubeletDown](KubeletDown.md), [KubeAPIServerDown](KubeAPIServerDown.md) — the
  other control-plane absences.
- [CoreDNSHighErrorRate](CoreDNSHighErrorRate.md) — degraded rather than absent.
