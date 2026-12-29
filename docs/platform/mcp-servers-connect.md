---
type: how-to
summary: "Connect an AI client to the four MCP servers, confirm that it works and diagnose a failed connection."
verified: ""
status: not deployed
status_note: "The MCP servers have been switched off since 2026-08-21. The steps apply once they are re-enabled."
---

# Connect an AI client to the MCP servers

Point Crush, VS Code, Cursor or Claude Desktop at the four MCP servers through
the gateway hostnames, then check the path end to end. This page is for someone
who wants an AI assistant to query the cluster. It leaves out what each server
does and why it is configured as it is: see [MCP servers](mcp-servers.md).

## Before you start

- The MCP servers are deployed. They have not been since 2026-08-21:
  [MCP servers](mcp-servers.md) lists the four edits that turn them on again.
- Your client trusts the `homelab-ca` certificate, which signs the edge
  certificate on local Kind.
- Your client address is inside the allowed CIDRs of the admin CIDR fence. Any
  other address gets 403.

## Steps

1. Provision the hostnames. This command writes the managed `/etc/hosts` block
   on your own machine. The script leaves the four MCP hostnames out while the
   servers are off, so add them to its `HOSTS` list first.

   ```bash
   sudo scripts/setup-hosts.sh
   ```

2. Add the four servers to your client. Use the section for your client:
   [Crush](#crush), [VS Code or Cursor](#vs-code-or-cursor) or
   [Claude Desktop](#claude-desktop). The configurations use `https://` URLs.
   The gateway answers plain `http://` with a 301, and a client may replay the
   redirected POST as a GET, which is not a valid MCP request.

3. Confirm that the client lists the servers. In Crush, run `/info`. All four
   servers should show `connected (N tools, 0 resources)`.

## Crush

Crush is a CLI agent and the primary client. The `.crush.json` file at the root
of the platform repository is committed and points at the gateway hostnames.
Crush picks it up automatically in that project. The committed URLs start with
`http://`: change them to `https://`, as here, before you use the file:

```json
{
  "$schema": "https://charm.land/crush.json",
  "mcp": {
    "victoria-metrics": {
      "type": "http",
      "url": "https://vm-mcp.duynh.me/mcp",
      "timeout": 30
    },
    "victoria-logs": {
      "type": "http",
      "url": "https://vl-mcp.duynh.me/mcp",
      "timeout": 30
    },
    "flux-operator": {
      "type": "http",
      "url": "https://flux-mcp.duynh.me/mcp",
      "timeout": 30
    },
    "grafana": {
      "type": "http",
      "url": "https://grafana-mcp.duynh.me/mcp",
      "timeout": 30
    }
  }
}
```

Crush merges the project file with the global configuration in
`~/.config/crush/`, so globally configured MCPs remain available. The JSON
format still works, but upstream has deprecated it in favour of `crushrc`.

Usage examples:

```bash
# Metrics
> "Show me top 10 metrics by cardinality"
> "List all active alerts and their severity"
> "Explain this query: rate(http_server_request_duration_seconds_count[5m])"

# Logs
> "Show me error logs from the checkout namespace in the last hour"
> "Search logs for 'connection refused' across all namespaces"

# Flux
> "Show me all failed HelmReleases"
> "Reconcile the controllers-local Kustomization"
```

## VS Code or Cursor

For VS Code, add this to `.mcp.json` at the workspace root:

```json
{
  "mcpServers": {
    "victoria-metrics": { "type": "http", "url": "https://vm-mcp.duynh.me/mcp" },
    "victoria-logs": { "type": "http", "url": "https://vl-mcp.duynh.me/mcp" },
    "flux-operator": { "type": "http", "url": "https://flux-mcp.duynh.me/mcp" },
    "grafana": { "type": "http", "url": "https://grafana-mcp.duynh.me/mcp" }
  }
}
```

Then use **Agent mode** in GitHub Copilot Chat to access the MCP tools.

For Cursor, add this to `.cursor/mcp.json` in the project, or to
`~/.cursor/mcp.json` for every project:

```json
{
  "mcpServers": {
    "victoria-metrics": { "url": "https://vm-mcp.duynh.me/mcp" },
    "victoria-logs": { "url": "https://vl-mcp.duynh.me/mcp" },
    "flux-operator": { "url": "https://flux-mcp.duynh.me/mcp" },
    "grafana": { "url": "https://grafana-mcp.duynh.me/mcp" }
  }
}
```

## Claude Desktop

`claude_desktop_config.json` starts local servers only. A remote connector does
not help here: it connects from Anthropic's cloud, which cannot reach a
`*.duynh.me` name that resolves to your own machine. Run the `mcp-remote` bridge
as a local server instead. It needs Node.js, and `NODE_EXTRA_CA_CERTS` points at
your copy of the CA certificate. The file is
`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS and
`~/.config/Claude/claude_desktop_config.json` on Linux:

```json
{
  "mcpServers": {
    "victoria-metrics": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://vm-mcp.duynh.me/mcp"],
      "env": { "NODE_EXTRA_CA_CERTS": "/path/to/homelab-ca.crt" }
    },
    "victoria-logs": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://vl-mcp.duynh.me/mcp"],
      "env": { "NODE_EXTRA_CA_CERTS": "/path/to/homelab-ca.crt" }
    },
    "flux-operator": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://flux-mcp.duynh.me/mcp"],
      "env": { "NODE_EXTRA_CA_CERTS": "/path/to/homelab-ca.crt" }
    },
    "grafana": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://grafana-mcp.duynh.me/mcp"],
      "env": { "NODE_EXTRA_CA_CERTS": "/path/to/homelab-ca.crt" }
    }
  }
}
```

## Port-forward when the gateway is down

When the gateway is down, or you are debugging it, port-forward the Services
directly. These commands open local ports on your machine and change nothing in
the cluster:

```bash
kubectl port-forward -n monitoring svc/victoria-metrics-mcp-vmm 18080:8080 &
kubectl port-forward -n monitoring svc/victoria-logs-mcp-vlm 18081:8080 &
kubectl port-forward -n flux-system svc/flux-operator-mcp 19090:9090 &
kubectl port-forward -n monitoring svc/grafana-mcp 18000:8000 &
```

Then point clients at `http://localhost:18080/mcp` and so on. The flux MCP
NetworkPolicy only allows ingress from the `envoy-gateway` and `flux-system`
namespaces.
`kubectl port-forward` still works because it tunnels through the kubelet, not
pod-network ingress.

**Note:** The Grafana MCP port-forward needs a Host header. `--allowed-hosts`
replaces the built-in localhost default and does not extend it, so a
`localhost:18000` request is not on the list and mcp-grafana answers **403**.
Send one of the allowed names instead:
`curl -H 'Host: grafana-mcp:8000' http://localhost:18000/mcp`. The other three
servers do no Host validation and need no such trick.

## Where it lives

| Object | File |
|---|---|
| Crush configuration | [`.crush.json`](repo:homelab/.crush.json) |
| Script that provisions the hostnames | [`scripts/setup-hosts.sh`](repo:homelab/scripts/setup-hosts.sh) |

## Verify

### Gateway path smoke test

Run this from a machine with the `setup-hosts.sh` entries and a client address
inside the allowed CIDRs:

```bash
curl -sk -o /dev/null -w '%{http_code}\n' https://vm-mcp.duynh.me/health/readiness   # 200
curl -sk -o /dev/null -w '%{http_code}\n' https://vl-mcp.duynh.me/health/readiness   # 200
curl -sk -o /dev/null -w '%{http_code}\n' https://flux-mcp.duynh.me/mcp              # non-403 = fence passed
curl -sk -o /dev/null -w '%{http_code}\n' https://grafana-mcp.duynh.me/healthz      # 200
```

A 403 on the Grafana one is ambiguous. It is either the CIDR fence or
mcp-grafana's own Host check, and the status code is the same. Read
`kubectl logs -n monitoring deploy/grafana-mcp` to tell them apart: the server
logs a rejected Host, whereas a fence denial never reaches the pod.

A client outside the allow-listed CIDRs gets **403** from the
`admin-cidr-internal` SecurityPolicy. Hammering past 600 req/min per proxy
replica returns **429** with `X-RateLimit-*` headers.

### Prompt-level checks

| Server | Prompt |
|---|---|
| VictoriaMetrics MCP | "Show me the top 10 metrics by cardinality" |
| VictoriaMetrics MCP | "List all active alerts" |
| VictoriaMetrics MCP | "Explain this query: `rate(http_server_request_duration_seconds_count[5m])`" |
| VictoriaLogs MCP | "Show me recent error logs from the checkout namespace" |
| VictoriaLogs MCP | "What log streams are available?" |
| Flux Operator MCP | "What version of Flux is running?" |
| Flux Operator MCP | "Are there any failed Kustomizations?" |
| Flux Operator MCP | "Reconcile the controllers-local Kustomization" |
| Grafana MCP | "List the provisioned datasources" |
| Grafana MCP | "Which dashboard panel shows checkout error rate, and what query does it use?" |
| Grafana MCP | "Try to create a dashboard" |

The last prompt must be **refused** (`--disable-write` + Viewer). A success
here means the read-only posture is not holding.

## Troubleshooting

| Symptom | Fix |
|---|---|
| An MCP server does not connect | Walk the delivery chain: see [MCP server not connecting](#mcp-server-not-connecting). |
| Crush shows "disconnected" | Check the hostname, then the fence: see [Crush shows "disconnected"](#crush-shows-disconnected). |
| The VM MCP cannot query metrics | Check the entrypoint and the connectivity: see [VM MCP can't query metrics](#vm-mcp-cant-query-metrics). |
| The Grafana MCP answers 403, or its pod does not start | Check the token Secret, the Host header, then the Grafana leg: see [Grafana MCP 403s, or the pod will not start](#grafana-mcp-403s-or-the-pod-will-not-start). |
| The Flux MCP reports permission or network errors | Check RBAC and the NetworkPolicy: see [Flux MCP permission or network errors](#flux-mcp-permission-or-network-errors). |

### MCP server not connecting

```bash
# Flux delivery chain
flux get kustomization mcp-local -n flux-system
kubectl get helmrelease -n monitoring victoria-metrics-mcp victoria-logs-mcp grafana-mcp
kubectl get helmrelease -n flux-system flux-operator-mcp

# Pods
kubectl get pods -n monitoring -l app.kubernetes.io/name=vmm
kubectl get pods -n monitoring -l app.kubernetes.io/name=vlm
kubectl get pods -n monitoring -l app.kubernetes.io/name=grafana-mcp
kubectl get pods -n flux-system -l app.kubernetes.io/name=flux-operator-mcp

# Gateway routes accepted?
kubectl get httproute -n monitoring victoria-metrics-mcp victoria-logs-mcp grafana-mcp
kubectl get httproute -n flux-system flux-operator-mcp
```

### Crush shows "disconnected"

1. Hostname resolves? `getent hosts vm-mcp.duynh.me` (or `dscacheutil -q host -a name vm-mcp.duynh.me` on macOS). Re-run `sudo scripts/setup-hosts.sh` if missing.
2. Fence passing? `curl -sk -o /dev/null -w '%{http_code}\n' https://vm-mcp.duynh.me/mcp`. A 403 means your client address is outside the allowed CIDRs.
3. Restart Crush and check `/info` output for MCP section errors.

### VM MCP can't query metrics

- Verify `vm.entrypoint` matches the VMSingle service: `kubectl get svc -n monitoring | grep vmsingle`
- Check connectivity from the MCP pod: `kubectl exec -n monitoring <mcp-pod> -- wget -qO- http://vmsingle-victoria-metrics.monitoring.svc:8428/health`

### Grafana MCP 403s, or the pod will not start

Three distinct failures, in the order they are worth checking:

```bash
# 1. Does the token Secret exist at all? (owned by the operator, via the CR)
kubectl get grafanaserviceaccount -n monitoring grafana-mcp
kubectl get secret -n monitoring grafana-mcp-token
```

- **Pod in `CreateContainerConfigError`.** The Secret is missing, so the
  `secretKeyRef` cannot resolve. On a cold bring-up this is the ordering race
  described under [Delivery mechanism](mcp-servers.md#delivery-mechanism), and
  it clears itself. If it persists, the operator is older than v5.20.0 (the CRD
  is absent: check
  `kubectl get crd grafanaserviceaccounts.grafana.integreatly.org`) or the
  `instanceName` does not match a Grafana CR in `monitoring`.
- **403 on every request.** Host header. Compare `--allowed-hosts` in the
  HelmRelease against the HTTPRoute hostname. They must agree. Also see the
  caveat in
  [Port-forward when the gateway is down](#port-forward-when-the-gateway-is-down):
  `localhost` is *not* on the list.
- **Tool calls fail while `/healthz` is fine.** The `tcpSocket` probes cannot
  see Grafana-side problems by design, so a Ready pod proves nothing about the
  Grafana leg. Read `kubectl logs -n monitoring deploy/grafana-mcp` for 401/403
  responses from `grafana-service` (revoked or wrong token) and confirm Grafana
  itself is healthy from a pod that has a shell.

Do not repair the Secret by hand. The operator prunes and recreates it. Fix the
CR, or delete the CR and let it be recreated.

### Flux MCP permission or network errors

- RBAC: `kubectl get clusterrolebinding | grep flux-operator-mcp`
- NetworkPolicy: pod-network ingress is limited to the `envoy-gateway` and
  `flux-system` namespaces. Test through the hostname or a port-forward, not from an arbitrary
  pod.

## Related

### On this site

- [MCP servers](mcp-servers.md): what each server does, the access model and the reasons behind the deployed values.

### External references

- [Crush MCP configuration](https://crush.charm.land/integrations/mcps)
- [VS Code MCP configuration](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration)
- [Claude Desktop local MCP servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers)
