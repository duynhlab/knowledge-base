# duynhlab · Knowledge base

**v0.5.0-beta.1 is under test.** [homelab/docs](https://github.com/duynhlab/homelab/tree/main/docs) remains canonical. During beta, do not edit `docs/` here: change the page in a homelab checkout, then run `npm run sync -- <path to that checkout>`. The command replaces `docs/` with the files tracked there and records the commit in [knowledge/source.json](knowledge/source.json). Ownership changes only after the owner signs off.

This TanStack Start site includes a local MCP server and optional project learning hooks.

[Quick start](START-HERE.md) · [Changelog](CHANGELOGS.md) · [Roadmap](ROADMAP.md)

## Run locally

Use Node.js 26 and npm.

```sh
git clone https://github.com/duynhlab/knowledge-base.git
cd knowledge-base
npm ci
npm run dev
```

Open the URL printed by Vite. Press Cmd/Ctrl + K to search for “Envoy Gateway”. Move through results with Up and Down, open with Enter, and narrow by type, area, severity or status; tick History to include archived and superseded pages. Opening search loads about 3 MiB, the distinct words of each page. Use Reference to filter by title or path. Mark chapters as read to track progress in this browser. Open Local graph for nearby pages or `/graph/` for the full map.

## Verify and preview the static site

```sh
npm run build
npm test
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist/client
```

Open http://127.0.0.1:4173/. [CI](.github/workflows/check.yml) runs `npm ci`, the build and tests on pushes and pull requests. To serve this site, use dist/client at a domain root with directory indexes enabled. Paths assume the site lives at / and will need adjustment on a project subpath. Set SITE_URL to your origin before building if you want absolute links in llms.txt.

**Publication boundary.** The build includes every file under docs/, including historical material, raw downloads, demo configuration and search data. Review it before hosting. Search filters are not access controls. Keep company data in an independently secured repository and build. No remote MCP endpoint is configured.

**Beta site.** The static build is hosted at https://knowledge-base.duyne.workers.dev as an assets-only Cloudflare Worker. During beta every response carries `X-Robots-Tag: noindex`; remove the `_headers` line in [scripts/index.mjs](scripts/index.mjs) at public launch. Knowledge, Timeline and MCP stay local. To publish a new build, run:

```sh
npm run build && npm test
cf deploy dist/client
```

## Connect an AI assistant locally

1. Run `npm run index` once if the dev or build command has not run.
2. Run `pwd` in the knowledge-base checkout and use its absolute path in place of the example path below. Register a local stdio server in a client that supports this format.

```json
{
  "mcpServers": {
    "duynhlab-kb": {
      "command": "node",
      "args": ["/absolute/path/knowledge-base/scripts/mcp.mjs"]
    }
  }
}
```

3. Restart the connection after each index rebuild. The process reads the local snapshot and needs no API key, database, Kubernetes context or network connection. Your AI client may send returned content to its model provider.
4. Ask “Find the KedaScaledObjectErrors runbook. Cite its path and tell me what to check first. Do not execute commands.”

See the [MCP reference](roadmap/MCP.md) for the three read tools and `kb://guides`. The static site also serves `/llms.txt`, `/catalog.json` and raw files such as `/raw/docs/README.md`.

### Optional project learning

On macOS or Linux, run these commands from the checkout in a second terminal. Replace `../homelab` with the project root and choose `codex`, `claude` or `both`.

```sh
npm run setup -- ../homelab codex
npm run doctor
```

Setup writes absolute paths into project configuration. Keep them out of Git. Restart the client in that project and review hook and MCP permissions. Setup enables automatic approval of [eligible source excerpts](roadmap/automation.md). New hypotheses stay pending. Use `[no-kb]` to skip capture for a prompt.

View private notes on the dev server at `/knowledge/` and `/timeline/`. To remove matching entries for a registered project, run `npm run disconnect -- ../homelab` and restart the client. Local notes remain. See [AGENTS.md](AGENTS.md) for agent guidance and [DREAM.md](DREAM.md) for review. The [v0.2 study](AI-learning.md) includes a simulated two-turn exercise.

## How it works

```mermaid
flowchart TD
    A["docs/"] --> B[TanStack Markdown parser]
    B --> C[HTML and backlinks]
    B --> D[Search and metadata]
    C --> E[TanStack Start]
    D --> E
    E --> F[Static website]
    D --> G[Local MCP]
    A --> H[Raw Markdown]
    H --> G
    H --> F
```

- scripts/index.mjs parses Markdown, assigns heading IDs, builds links and reads each page's frontmatter: `summary`, `type`, `status` and the other keys become tags and a Page details block, and the search and MCP results. A page without a summary gets its first sentence; a runbook gets the first sentence of Meaning. Directory README files map to directory URLs. The build draws Mermaid diagrams as SVG, so pages ship no diagram runtime. A diagram that fails to parse keeps its source block. Badge images matching `/badge.svg` become text. Raw HTML is shown as text, so pages embed images with Markdown. Diagram sources (`.drawio`, `.ir.yaml`) and PNG copies of an SVG are not served: their links go to GitHub.
- The site transforms relative links to files outside docs/ into links pinned to the source commit. Relative links in original Markdown remain unchanged, so a standalone GitHub or offline Markdown reader cannot follow cross-repo links automatically. Directory references without a README open a path filter. Template placeholders are ignored. The path report does not validate every fragment or external URL.
- State labels come from known replacements and text patterns. Check adoption, supersession and the actual manifests. “Guide” is a content category. It does not assert current deployment.
- [Module configuration](knowledge/modules.json) controls chapter order. Restart dev and reconnect MCP after rebuilding the index.

## Beta exit and cutover

Before requesting sign-off

- [ ] Pass `npm run build` and `npm test` locally and in CI. Check `.generated/link-report.json` for unresolved paths and review links outside the snapshot.
- [ ] Complete the [beta checks](ROADMAP.md#checks-before-long-term-use). Test search, diagrams, mobile navigation and the graph in the static preview.
- [ ] Test read-only MCP and the opt-in hooks with both clients. Verify project isolation, opt-out, recall and disconnect. Inspect `dist/client` for private data.
- [ ] Compare the pin with homelab main. List changes to carry forward and agree on history retention. Record the owner's explicit approval before changing ownership.

After sign-off

1. Reconcile the final upstream changes in a reviewed cutover PR. Record the source revision, update pinned links and migrate the documentation checks, including secret scanning. Repeat the checks above.
2. Cross-link the cutover PRs. Update homelab’s README, AGENTS.md, `.agents/skills`, `docs-check.sh`, Makefile and CI as applicable. Leave `local-stack/docs/` in homelab.
3. Make this repository the sole editing location and link to it from homelab. Remove the old copy only after separate review. For future code and documentation changes, cross-link both PRs and record the implementation revision.

### Known debt (fix in homelab)

The frozen `docs/` snapshot still contains Vietnamese text in the locations below. Make corrections in `homelab/docs`. They will arrive here with the next snapshot. Paths are relative to `docs/`.

| Path | Text to translate |
|---|---|
| `observability/runbooks/postgresql/plan-regression-investigation.md` | A quoted phrase in the Entry points row and in a Mermaid label |
| `observability/runbooks/clickhouse/slow-query-flame-graph.md` | A phrase in the Entry points row (line 6) |
| `proposals/adr/ADR-063-temporal-otel-v2/README.md` | The owner review page title in 2 places |
| `proposals/adr/ADR-064-all-workers-under-controller/README.md` | The owner review page title in 2 places |
| `proposals/rfc/RFC-0009/README.md` | 2 quoted phrases |
| `proposals/rfc/RFC-0026/research.md` | 1 quoted phrase |
| `proposals/rfc/RFC-0028/README.md` | 1 quoted phrase |
| `proposals/rfc/RFC-0028/research.md` | The title of a comparison page |
