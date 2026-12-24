# duynhlab · Knowledge base

A reading site, a search index and a local MCP server over the documentation of [duynhlab/homelab](https://github.com/duynhlab/homelab). **Beta:** `homelab/docs` stays the source. `docs/` here is a copy made by `npm run sync`, and [knowledge/source.json](knowledge/source.json) records the commit it came from.

| I want to                                    | Go to                                                                                     |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Read the docs in a browser                   | [Run locally](#run-locally), or the [beta site](https://knowledge-base.duyne.workers.dev) |
| Let an AI assistant search and cite the docs | [The MCP server](guide/mcp.md)                                                            |
| Keep lessons between agent sessions          | [Private project learning](guide/learning.md)                                             |
| Change a docs page                           | [Update the docs](#update-the-docs)                                                       |
| See what is planned                          | [Roadmap](ROADMAP.md)                                                                     |
| See what changed                             | [Changelog](CHANGELOGS.md)                                                                |
| Work on this repository as an agent          | [AGENTS.md](AGENTS.md)                                                                    |

## Run locally

Use Node.js 26 and npm (`nvm install` reads `.nvmrc`). No Docker, cluster or API key is needed.

```sh
git clone https://github.com/duynhlab/knowledge-base.git
cd knowledge-base
npm ci
npm run dev
```

Open the URL Vite prints. Run the site on your own machine only.

- **Search:** press Cmd/Ctrl + K. Move with Up and Down, open with Enter, and narrow by type, area, severity or status. Tick History to include archived and superseded pages. Opening search loads about 4 MiB: the words of each section of each page.
- **Modules:** the sidebar groups chapters in the order [knowledge/modules.json](knowledge/modules.json) gives. Mark a chapter as read to track progress in this browser.
- **Graph:** each page shows its neighbours; `/graph/` shows the whole map in 2D or 3D, one or two hops from a page, with the most linked hubs skipped on request. Only resolved Markdown links make edges.
- **Knowledge and Timeline** appear on the dev server only. They show private notes once [project learning](guide/learning.md) is enabled.

## Update the docs

During the beta, never edit `docs/` here. Change the page in a homelab checkout, then copy it:

```sh
npm run sync -- ../homelab
```

Sync replaces `docs/` with the files of that checkout and writes the commit, branch and a content fingerprint to `knowledge/source.json`. When homelab renames a heading or moves a page, record old to new in [knowledge/redirects.json](knowledge/redirects.json) so old links keep working.

## Build, test and deploy

```sh
npm run build
npm test
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist/client
```

[CI](.github/workflows/check.yml) runs `npm ci`, the build and the tests on every push and pull request. The first prerender request of a build can fail with a connection error: run the build again.

The beta site is an assets-only Cloudflare Worker at the address in [knowledge/site.json](knowledge/site.json). Every response carries `X-Robots-Tag: noindex`. Knowledge, Timeline and MCP stay local. [cloudflare.config.ts](cloudflare.config.ts) names the Worker and makes an unknown path answer with the build's `404.html`. To publish a build:

```sh
npm run build && npm test
cf deploy dist/client
```

**Publication boundary.** The build ships every file under `docs/`: history, raw Markdown, templates and the search index. Review `dist/client` before hosting it elsewhere. Search filters are not access controls. Keep company data in a separately secured repository and build.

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

- `scripts/index.mjs` parses Markdown, assigns heading IDs, builds links and reads each page's frontmatter: `summary`, `type`, `status` and the other keys become tags and a Page details block, and the search and MCP results. A page without a summary gets its first sentence; a runbook gets the first sentence of Meaning. Directory README files map to directory URLs. The build draws Mermaid diagrams as SVG, so pages ship no diagram runtime. A diagram that fails to parse keeps its source block. Badge images matching `/badge.svg` become text. Raw HTML is shown as text, so pages embed images with Markdown. Diagram sources (`.drawio`, `.ir.yaml`) and PNG copies of an SVG are not served: their links go to GitHub.
- The site transforms relative links to files outside docs/ into links pinned to the source commit. Relative links in original Markdown remain unchanged, so a standalone GitHub or offline Markdown reader cannot follow cross-repo links automatically. Directory references without a README open a path filter. Template placeholders are ignored. The path report does not validate every fragment or external URL.
- `status` is one value from the set of the page's `type`, the sets homelab's `scripts/docs-statuscheck.py` enforces; the index stops on any other value. A page without one is unknown, not active. Archived, superseded, withdrawn and rejected pages are history and link what replaced them through `superseded_by`. A status is the page's own claim: check adoption and the manifests.
- [Module configuration](knowledge/modules.json) controls chapter order. Restart dev and reconnect MCP after rebuilding the index.

## Beta exit and cutover

The order of work is in [issue 20](https://github.com/duynhlab/knowledge-base/issues/20). The beta ends when its phases 0 to 3 are closed, the search eval passes, and the owner signs off moving docs ownership here.

Before asking for sign-off:

- [ ] `npm run build` and `npm test` pass locally and in CI; `.generated/link-report.json` has no unresolved path.
- [ ] Search, diagrams, mobile navigation and the graph work in the static preview.
- [ ] Read-only MCP and the opt-in hooks work with both clients: project isolation, opt-out, recall and disconnect. `dist/client` holds no private data.
- [ ] The snapshot is compared with homelab `main`, and the owner's approval is recorded.

After sign-off:

1. Sync from homelab `main` in a reviewed cutover pull request and move the documentation checks here, secret scanning included.
2. Update homelab's README, AGENTS.md, `.agents/skills`, `docs-check.sh`, Makefile and CI in a cross-linked pull request. `local-stack/docs/` stays in homelab.
3. Make this repository the only place docs are edited. Remove the old copy after a separate review.

## Known gaps (fix in homelab)

The `docs/` snapshot still contains Vietnamese text in the locations below. Make corrections in `homelab/docs`. They will arrive here with the next snapshot. Paths are relative to `docs/`.

| Path                                                                 | Text to translate                                              |
| -------------------------------------------------------------------- | -------------------------------------------------------------- |
| `observability/runbooks/postgresql/plan-regression-investigation.md` | A quoted phrase in the Entry points row and in a Mermaid label |
| `observability/runbooks/clickhouse/slow-query-flame-graph.md`        | A phrase in the Entry points row (line 6)                      |
| `proposals/adr/ADR-063-temporal-otel-v2/README.md`                   | The owner review page title in 2 places                        |
| `proposals/adr/ADR-064-all-workers-under-controller/README.md`       | The owner review page title in 2 places                        |
| `proposals/rfc/RFC-0009/README.md`                                   | 2 quoted phrases                                               |
| `proposals/rfc/RFC-0026/research.md`                                 | 1 quoted phrase                                                |
| `proposals/rfc/RFC-0028/README.md`                                   | 1 quoted phrase                                                |
| `proposals/rfc/RFC-0028/research.md`                                 | The title of a comparison page                                 |
