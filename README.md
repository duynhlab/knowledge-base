# duynhlab · Knowledge base

A reading site, a search index and a local MCP server over the documentation of [duynhlab/homelab](https://github.com/duynhlab/homelab). The pages live here, under `docs/`, and are edited here; homelab keeps the manifests they describe. A page's revision is this repository's commit.

| I want to                                    | Go to                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| Use it day to day                            | [Usage](#usage)                                                                      |
| Read the docs in a browser                   | [Run locally](#run-locally), or the [site](https://knowledge-base.duyne.workers.dev) |
| Let an AI assistant search and cite the docs | [The MCP server](guide/mcp.md)                                                       |
| Keep lessons between agent sessions          | [Private project learning](guide/learning.md)                                        |
| Change a docs page                           | [Update the docs](#update-the-docs)                                                  |
| See what is planned                          | [Roadmap](ROADMAP.md)                                                                |
| See what changed                             | [Changelog](CHANGELOGS.md)                                                           |
| Work on this repository as an agent          | [AGENTS.md](AGENTS.md)                                                               |

## Usage

Three things to use, from least to most setup. Each needs the one before it only where it says so.

### 1. Read the site

Open the [site](https://knowledge-base.duyne.workers.dev), or run it on your machine with [Run locally](#run-locally).

- Press Cmd/Ctrl + K and type an alert name, a metric, a component or a decision number. An exact alert or page name comes first.
- The footer shows the knowledge-base commit used to build the site; `/version.json` has the full commit and the build.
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

Every answer names the commit, the branch and whether it came from this checkout's last index or from the project's own `docs/`. A connected checkout that has a `docs/` folder without a `.kb-use-snapshot` marker is read as it is on disk when the client starts, uncommitted edits included, so restart the client after you switch branch or edit a page. Tools, filters and the fallback rules are in [The MCP server](guide/mcp.md).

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

- **After a page changes here:** `npm run index` refreshes what the MCP server answers for a project without its own docs or with a `docs/.kb-use-snapshot` marker, such as homelab; see [Update the docs](#update-the-docs). The site shows the change after the next build and deploy.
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
- **Shelves:** Guides, Runbooks and Decisions each have their own sidebar, built from the folders under `docs/`. A guide that sits directly under `docs/`, such as the conventions page, is not in the menu; the start page links it. [knowledge/shelves.json](knowledge/shelves.json) names the topics and their order. Mark a chapter as read to track progress in this browser.
- **Graph:** each page shows its neighbours; `/graph/` shows the whole map in 2D or 3D, one or two hops from a page, with the most linked hubs skipped on request. Only resolved Markdown links make edges.
- **Knowledge and Timeline** appear on the dev server only. They show private notes once [project learning](guide/learning.md) is enabled.

## Update the docs

Edit the page under `docs/` in a branch of this repository, with the `homelab-docs` skill, and open a pull request. Before pushing:

```sh
npm run docs:check
npm run build && npm test
```

`docs:check` reads the Markdown changed against `origin/main`: links, anchors, fences, Mermaid, frontmatter and inbound links. A page links to a file of another repository with `repo:<name>/<path>` as the link target, where `<name>` is an entry of [knowledge/repos.json](knowledge/repos.json): `repo:homelab/kubernetes/infra/x.yaml`, with `#L10-L20` for lines. A path that ends in `/` or has no file extension is a folder. The site turns the link into the repository's address at its `ref`; the link check reads the path in the repository's `checkout`, a local copy beside this one, and passes it unchecked when there is no copy. An unknown name fails both. An older relative link that leaves `docs/` still goes to the `default` repository, whose local copy the directory `HOMELAB` can name instead. When a heading is renamed or a page moves, record old to new in [knowledge/redirects.json](knowledge/redirects.json) so old links keep working.

A rewritten page carries `verified` in its frontmatter: `verified: ""` until someone has checked it against the platform, then `verified: "YYYY-MM-DD <repo>@<commit>"` with a repository of `knowledge/repos.json`, which `docs:status` checks. The page says which of the two it is above its title, `npm run index` counts the unchecked ones as `unverified`, and `/docs/?verified=no` lists them (`yes` lists the checked ones). The MCP tools `search_docs` and `list_docs` take the same `verified` filter. A page without the key is not marked. An edit makes the value stale: `docs:check` reports a page whose body changed against the merge base while its `verified` value stayed, until the page is checked again or the value is emptied.

## Build, test and deploy

```sh
npm run build
npm test
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist/client
```

[CI](.github/workflows/check.yml) runs `npm ci`, the build and the tests on every push and pull request. The first prerender request of a build can fail with a connection error: run the build again.

The site is an assets-only Cloudflare Worker at the address in [knowledge/site.json](knowledge/site.json). Every response carries `X-Robots-Tag: noindex`. Knowledge, Timeline and MCP stay local. [cloudflare.config.ts](cloudflare.config.ts) names the Worker and makes an unknown path answer with the build's `404.html`. To publish a build:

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
- [Shelf configuration](knowledge/shelves.json) names the topics, their order and the pages a topic starts with. A topic is a domain; one with several technologies lists each under `parts` and keeps a folder for each (`docs/databases/postgresql/`). A new folder under `docs/`, or under a domain with parts, must be added there, or the build stops. Restart dev and reconnect MCP after rebuilding the index.

## Beta exit and cutover

Docs ownership moved here on 2026-12-24 (owner decision, one step, no period with two editable copies). The order of work is in [issue 20](https://github.com/duynhlab/knowledge-base/issues/20) and the cutover itself in [issue 56](https://github.com/duynhlab/knowledge-base/issues/56).

- Here: the documentation checks and their CI jobs, and the end of the sync from homelab. The docs skills come from the duynhlab plugin.
- In homelab (pull request 1736): `docs/` is deleted, the links into it point at the site, and the checks that moved are removed. `CHANGELOG.md` keeps its old lines and `local-stack/docs/` stays. The tree before the deletion is the branch `backup/docs-before-cutover`; a rollback is a revert of that pull request.
- The beta ended with `v0.5.0`.
- Codex is not a condition: its gaps are debt in [issue 53](https://github.com/duynhlab/knowledge-base/issues/53).

## Known gaps

`docs/` still contains Vietnamese text in the locations below. Paths are relative to `docs/`.

| Path                                                                 | Text to translate                                              |
| -------------------------------------------------------------------- | -------------------------------------------------------------- |
| `runbooks/postgresql/plan-regression-investigation.md` | A quoted phrase in the Entry points row and in a Mermaid label |
| `runbooks/clickhouse/slow-query-flame-graph.md`        | A phrase in the Entry points row (line 6)                      |
| `decisions/adr/ADR-063-temporal-otel-v2/README.md`                   | The owner review page title in 2 places                        |
| `decisions/adr/ADR-064-all-workers-under-controller/README.md`       | The owner review page title in 2 places                        |
| `decisions/rfc/RFC-0009/README.md`                                   | 2 quoted phrases                                               |
| `decisions/rfc/RFC-0026/research.md`                                 | 1 quoted phrase                                                |
| `decisions/rfc/RFC-0028/README.md`                                   | 1 quoted phrase                                                |
| `decisions/rfc/RFC-0028/research.md`                                 | The title of a comparison page                                 |
