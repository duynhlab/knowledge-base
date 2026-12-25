---
type: audit
summary: "The open questions about the platform guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the platform guides

These are doubts raised while the pages were restructured. Nobody has checked them against the platform yet. No page was changed on their account.

## Platform delivery

Page: [platform/README.md](README.md).

| Statement on the page | Doubt |
|---|---|
| "[Quick start](setup.md) in 3 commands (5 minutes)" | The setup page says the Flux bootstrap alone takes 5-10 minutes. |
| `make flux-sync` reconciles only a **subset** of Kustomizations. | The Flux waves page says it reconciles the three OCI sources and then every Kustomization that is not suspended. |

## Platform setup

Page: [setup.md](setup.md).

| Statement on the page | Doubt |
|---|---|
| Before you start: "One host-side prerequisite must be in place" | The earlier page then numbered two (the hosts entries, and Podman on macOS), with the ZFS item outside the list. How many are there? |
| Service addresses: "17 hostnames, one per HTTPRoute" | `scripts/setup-hosts.sh` has 18 lines that mention `duynh.me`, and `kubernetes/infra/configs/envoy-gateway/routes/` holds 8 entries, so there is not one file per host. The count of 17 was not checked. |
| Verify: the list of namespaces. | It may be behind `kubernetes/infra/controllers/namespaces.yaml`. For example, it names no analytics namespace and no ClickHouse namespace. |
| Bootstrap the Flux Operator: an estimated duration of 5-10 minutes. | The platform hub says the quick start takes 5 minutes. |

## Flux waves

Page: [flux-waves.md](flux-waves.md).

| Statement on the page | Doubt |
|---|---|
| Reconcile the waves: "29 Kustomizations", measured 2026-10-01. | The repository layout on the same page says 32 are declared and 31 are applied. The first count is a dated measurement. |
| Waves: the Order labels. | They are not the dependency order. `keycloak-local` (3a) depends on `databases-local` (12) and `monitoring-local` (6). `databases-cnpg-dr-local` (13) is "the last wave" but is listed before 13b to 16. There is no 13a. |
| controllers-local does not install the edge or Tempo/Pyroscope. | The `tracing-local` note says RFC-0027 retired Tempo. |
| 5 domain ResourceSets, 10 services, 7 ResourceSet checks. | The platform repository also has `kubernetes/apps/domains/analytics-rs.yaml` and `kubernetes/apps/services/analytics.yaml`, which the page does not list. |

## Seed data and demo accounts

Page: [seed-data.md](seed-data.md).

| Statement on the page | Doubt |
|---|---|
| How the seed runs: "Eight one-shot `seed` services" on local-stack. | The seeded data table lists rows for 7 services plus the realm import. Which service seeds without a row in the table? |
| Login binds `username`, not `email`. | The demo users table gives names and e-mail addresses, never the usernames. The command uses `alice`. |

## Application delivery

Page: [application-delivery.md](application-delivery.md).

| Statement on the page | Doubt |
|---|---|
| The diagram labels the generated resources "NS + HR". | The text says the template renders no Namespace since 2026-09-29. |
| 5 domain ResourceSets and 10 services in the diagram, the domain table, the file tree and the blast radius percentages. | The platform repository also has `analytics-rs.yaml` and `analytics.yaml`, which the page does not list. |
| Why it exists: one shared `resourcesTemplate` replaces 8-10 near-identical HelmRelease files. | The same page says the template is duplicated across 5 files. Is it "one place" or one place for each domain? |

## Roll out a service image

Page: [roll-out-a-service-image.md](roll-out-a-service-image.md).

| Statement on the page | Doubt |
|---|---|
| `checkout-worker` is **not** versioned. "It is an ordinary `HelmRelease`" | The application delivery page and the setup page call `checkout-worker` a standalone `WorkerDeployment` (`checkout-abandon`, ADR-064) with a KEDA scaler for each version, and `kubernetes/apps/checkout-worker.yaml` is `kind: WorkerDeployment`. The sentence looks stale. |
| Verify: the pod runs the exact `X.Y.Z` image. | The procedure pins a `sha-<short>` tag from `dev`, so the tag to confirm is probably the pinned one. |
| Steps: the audits are step 3, before validate, reconcile and confirm (steps 4 to 6). | Steps 4 and 5 repeat what step 2 runs. Are steps 4 to 6 a detail of step 2, with the audits last, or a second pass? |

## MCP servers for AI-assisted observability and GitOps

Page: [mcp-servers.md](mcp-servers.md).

| Statement on the page | Doubt |
|---|---|
| History: shipped 2026-04-15 (v0.84.0), all three HelmReleases together. | Nothing on the page confirms the date or the version, and every other event on the page is dated 2026-07 or 2026-08. |
| Flux Operator MCP server: `rbac.create: true` gives cluster-admin for the MCP ServiceAccount. | The next paragraph says the HelmRelease reconciles as ServiceAccount `flux-operator`. The page does not say which ServiceAccount the pod runs as. |
| Delivery mechanism: not an edit to `controllers/kustomization.yaml`. | The path was expanded to `kubernetes/infra/controllers/kustomization.yaml`, inferred from `path: ./controllers/mcp`. Is that the file meant? |
| Status note: three lines are commented out, two of them in "the Grafana configs kustomization" and "the Envoy Gateway configs kustomization". | The page names no file for either kustomization, and nobody checked that the lines are still commented out. |

## Connect an AI client to the MCP servers

Page: [mcp-servers-connect.md](mcp-servers-connect.md).

| Statement on the page | Doubt |
|---|---|
| Every client URL is `http://...`, and clients follow the 301 of the `https-redirect` route. | Nothing on the page shows that an MCP Streamable HTTP client follows a 301 on a POST. |
| Claude Desktop: the path `~/.config/claude/claude_desktop_config.json` and the `"type": "http"` entries. | The page gives no evidence that this client was tested. |

## Track platform work

Page: [work-tracking.md](work-tracking.md).

| Statement on the page | Doubt |
|---|---|
| Before you start: "The Project and issue inventory was inspected on 2026-11-01" | It reads as a verification date, but nobody has checked the page since its rewrite. Should the sentence go? |
| Review the queue: issue forms select `duynhlab/1` for authors with Project write access, and no repository auto-add job is configured. | Neither was checked against the issue forms or the workflows. |
| Verify holds "Review the queue" only. | No command on the page proves the task. Does another check belong here? |

## Docs conventions

Page: [conventions.md](../conventions.md).

| Statement on the page | Doubt |
|---|---|
| The glossary names Platform setup as the owner of **local-stack**. | The setup page never defines local-stack. Which page owns the term? |
