---
type: audit
summary: "The open questions about the platform guides: what the repositories cannot settle, and what would settle it."
verified: ""
---

# Open questions about the platform guides

The guides were checked against the platform repository on 2026-12-29. These are the statements that check could not settle. Each one names the test that would settle it. The dated audits and the diagrams were not part of the check.

## Connect an AI client to the MCP servers

Page: [mcp-servers-connect.md](mcp-servers-connect.md).

| Statement on the page | Doubt |
|---|---|
| The client configurations for Crush, VS Code, Cursor and Claude Desktop (`mcp-remote`). | They follow the upstream documentation of 2026-12-29, but nobody has connected a client to these servers with them. Turn the MCP servers on in Kind, connect each client over `https://` with `homelab-ca` trusted, and list the tools. |
| Troubleshooting: `kubectl exec <mcp-pod> -- wget` tests the path from the VictoriaMetrics MCP pod. | The image may hold no `wget`. Run the command once on Kind. |

## MCP servers for AI-assisted observability and GitOps

Page: [mcp-servers.md](mcp-servers.md).

| Statement on the page | Doubt |
|---|---|
| Every other workload secret comes from OpenBAO through External Secrets, and the Grafana MCP serves 59 tools. | The design was last run on 2026-08-20. On the next Kind run with the servers on, count the tools and compare the operator-made Secrets with the list. |
