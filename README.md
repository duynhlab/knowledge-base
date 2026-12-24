# duynhlab · Knowledge base

A reading site, a search index and a local MCP server over the documentation of [duynhlab/homelab](https://github.com/duynhlab/homelab). **Beta:** `homelab/docs` stays the source. `docs/` here is a copy made by `npm run sync`, and [knowledge/source.json](knowledge/source.json) records the commit it came from.

| I want to                                    | Go to                                                                                     |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Use it day to day                            | [Usage](#usage)                                                                           |
| Read the docs in a browser                   | [Run locally](#run-locally), or the [beta site](https://knowledge-base.duyne.workers.dev) |
| Let an AI assistant search and cite the docs | [The MCP server](guide/mcp.md)                                                            |
| Keep lessons between agent sessions          | [Private project learning](guide/learning.md)                                             |
| Change a docs page                           | [Update the docs](#update-the-docs)                                                       |
| See what is planned                          | [Roadmap](ROADMAP.md)                                                                     |
| See what changed                             | [Changelog](CHANGELOGS.md)                                                                |
| Work on this repository as an agent          | [AGENTS.md](AGENTS.md)                                                                    |

## Usage

Three things to use, from least to most setup. Each needs the one before it only where it says so.

### 1. Read the site

Open the [beta site](https://knowledge-base.duyne.workers.dev), or run it on your machine with [Run locally](#run-locally).

- Press Cmd/Ctrl + K and type an alert name, a metric, a component or a decision number. An exact alert or page name comes first.
- The footer shows the homelab commit the pages were copied from; `/version.json` has the full commit and the build.
- A page is what was written at that commit, not the state of a cluster.

### 2. Ask an agent

Connect a project once. Run this in the knowledge-base directory, with the path of the checkout you start your client in:

```sh
npm run setup -- ../homelab claude   # or codex, or both
npm run doctor
```

Restart the client in that checkout, then check that `/mcp` lists `duynhlab-kb` and `/hooks` lists the two hooks. Each git worktree needs its own setup run for the hooks. In a project that enables the duynhlab plugin the server comes with the plugin, in every worktree; elsewhere setup registers it. Then ask in plain words; the agent searches, reads the section it needs and cites the file:

- "What does the KedaScaledObjectErrors runbook tell me to check first?"
- "Why did we pick Envoy Gateway? Cite the ADR."
- "Before I change the wave order, which pages describe it?"

Every answer names the commit, the branch and whether it came from the synced snapshot or from the checkout's own `docs/`. A connected checkout that has a `docs/` folder is read as it is on disk when the client starts, uncommitted edits included, so restart the client after you switch branch or edit a page. Tools, filters and the fallback rules are in [The MCP server](guide/mcp.md).

### 3. Keep lessons between sessions

Setup also turns on project learning: at the end of a turn the agent may save a short lesson, and a later session recalls it. Notes stay on your machine, outside `docs/`, the site and Git.

| I want to                          | Do this                                                               |
| ---------------------------------- | --------------------------------------------------------------------- |
| See what was saved                 | `npm run dev`, then open Knowledge or Timeline                        |
| Approve or reject a note           | `npm run review -- "$PROJECT" list`, then `approve ID` or `reject ID` |
| Skip saving for one turn           | Put `[no-kb]` in the prompt                                           |
| Check the connection and the count | `npm run doctor`                                                      |
| Disconnect a checkout              | `npm run disconnect -- ../homelab`, then restart the client           |

`$PROJECT` is the checkout's real path: `PROJECT="$(cd ../homelab && pwd -P)"`. Treat a recalled note as a lead to verify, not as a fact. The full flow is in [Private project learning](guide/learning.md).

### Keep it current

- **After homelab docs change:** `npm run sync -- ../homelab` copies them here; see [Update the docs](#update-the-docs). The site shows them after the next build and deploy.
- **After pulling this repository:** `npm ci`, then restart the client so it starts the new server.
- **When an answer looks wrong:** run `npm run doctor`, then check the commit and `tree` the answer names against the checkout you are in. The working tree wins when they disagree.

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
- [ ] Read-only MCP and the opt-in hooks work in Claude Code: project isolation, opt-out, recall and disconnect. `dist/client` holds no private data. Codex is not a condition: its gaps are debt in [issue 53](https://github.com/duynhlab/knowledge-base/issues/53).
- [ ] The snapshot is compared with homelab `main`, and the owner's approval is recorded.

After sign-off, in one step, with no period where both copies exist (owner decision, 2026-12-24):

1. Sync from homelab `main` in a reviewed cutover pull request and move the documentation checks here, secret scanning included. Build, test and deploy it.
2. One homelab pull request, cross-linked to the first, deletes `docs/` and everything that needs it there:
   - the links into `docs/` from manifests, skills, scripts, README and AGENTS.md point at the site instead;
   - `docs-check.sh`, the Markdown link and diagram jobs, the alert-catalog count and the event-catalog generator and check move here or are removed;
   - `CHANGELOG.md` keeps its old lines, and the link check stops reading them.
     `local-stack/docs/` stays in homelab.
3. This repository is then the only place docs are edited. Before the homelab pull request merges, the commit it starts from is pushed as the branch `backup/docs-before-cutover`, so the deleted tree keeps a name. A rollback is a revert of the homelab pull request.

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
