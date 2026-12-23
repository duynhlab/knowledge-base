# duynhlab · Knowledge base

**v0.5.0 · [Changelogs](CHANGELOGS.md) · [Bắt đầu tại đây](START-HERE.md) · [Roadmap 02–03](ROADMAP.md) · [MCP](roadmap/MCP.md)**

[Graph, hooks and local memory](roadmap/automation.md) · [Vietnamese quick start](START-HERE.md)

**Quick start** with Node 24 and npm

```bash
npm ci
npm run dev
```

Use the mini graph below the table of contents or open Local graph on mobile. Mark chapters as read to track your progress on this browser. Open /graph/ and choose Display to adjust the 2D or 3D map.

The dev server supports a project selector in Knowledge and Timeline. See [upgrade notes](CHANGELOGS.md) before replacing a previous installation. For local learning run the following once in a second terminal from this folder on macOS or Linux. Replace ../homelab with your work directory. Use claude or both in place of codex if appropriate.

```bash
npm run setup -- ../homelab codex
npm run doctor
```

Restart your client in the chosen directory, inspect the project MCP configuration and trust the hooks in the client. Setup writes project config with absolute paths. Keep it out of Git. Your coding agent distills up to three lessons per turn. Markdown notes, the SQLite journal and the optional local Ollama digest stay outside the repository. The dev server displays project notes under /knowledge/ and /timeline/. Only verified source excerpts can be auto-approved. New hypotheses appear as pending. Use [no-kb] in a prompt to skip capture. Use npm run disconnect -- ../homelab to remove matching entries for the active project.

The module sidebar is configured in knowledge/modules.json. The local worker, checkpoints and source checks are optional. The default MCP process exposes read tools only. For opt-in project memory follow START-HERE.md. The older [v0.2 study](AI-learning.md) documents the original design.

A standalone TanStack Start site with a local MCP server. Source is a byte-preserving snapshot of the [homelab docs](https://github.com/duynhlab/homelab/tree/3e98eeb73a1ed783062342031a7867dc932d8527/docs) on 22 December 2026. No repository history is included. Nothing here writes to the original repository.

## Run locally

Use Node.js 24 and npm. From the extracted folder run the following commands.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Use Cmd/Ctrl + K for search. Try “Envoy Gateway” or “KedaScaledObjectErrors”. Open Reference to filter paths across the catalog. The first search loads a text index of about 7 MiB. Restart the dev command after editing Markdown to regenerate the content.

## Verify and preview the static site

```sh
npm run build
npm test
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist/client
```

Open http://127.0.0.1:4173/. The workflow runs the build and tests only. To serve this site, use dist/client at a domain root with directory indexes enabled. Paths assume the site lives at / and will need adjustment on a project subpath. Set SITE_URL to your origin before building if you want absolute links in llms.txt.

**Publication boundary.** The build includes every file under docs/, including historical material, raw downloads, demo configuration and search data. Review it before hosting. Search filters are not access controls. Keep company data in an independently secured repository and build. No remote MCP endpoint or deployment is configured.

## Connect an AI assistant locally

1. Run `npm run index` once if the dev or build command has not run.
2. Run `pwd` in the project root and use its absolute path in place of the example path below. Register a local stdio server in a client that supports this format.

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

| Interface | Purpose |
| --- | --- |
| search_docs | Search by English phrase, resource or alert name. Skips templates and, by default, identified archived, proposed or disabled pages. Pass includeHistorical to include historical material. |
| read_doc | Fetch a known file in 12,000-character chunks. Use nextOffset for the next request. |
| related_docs | Find linked documents, backlinks and known replacements. |
| kb://guides | Read the generated discovery index. |
| /llms.txt, /catalog.json, /raw/docs/README.md | Discovery and original Markdown over HTTP. |

For agents working directly in the checkout, see [AGENTS.md](AGENTS.md) and [MEMORY.md](MEMORY.md). Maintain the existing contract and runbook files. No bulk frontmatter or MDX rewrite is needed. The full guide index and portable one-topic references are inspired by [Duyet's KB](https://kb.duyet.net/k/about-this-kb/) and [agent knowledge repo](https://github.com/duyet/kb). This project uses its own content, site and MCP implementation.

## How it works

```mermaid
flowchart TD
    A[docs/] --> B[TanStack Markdown parser]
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

- scripts/index.mjs parses Markdown, assigns heading IDs, builds links and extracts page summaries. Directory README files map to directory URLs. Mermaid runs locally in the browser. Parse failures leave the source block visible. CI badges render as text links. Raw HTML and uncommon Markdown constructs may render differently than GitHub.
- The site transforms links to files outside docs/ into links pinned to the source commit. Relative links in original Markdown remain unchanged, so a standalone GitHub or offline Markdown reader cannot follow cross-repo links automatically. Directory references without a README open a path filter. Template placeholders are ignored. The path report does not validate every fragment or external URL.
- State labels come from known replacements and text patterns. Check adoption, supersession and the actual manifests. “Guide” is a content category. It does not assert current deployment.
- src/routes/ contains the home page, shell, search and guide layout. The home page intro is draft copy. Set the profile and links there. The React site uses plain CSS and Fuse.js. No live chatbot is bundled.

## Switching ownership later

1. Keep homelab unchanged while reviewing this snapshot. Compare docs/ against the current main branch for changes after the pinned commit. Decide whether to retain Git history before the initial commit.
2. If this repository becomes canonical, update references in homelab/AGENTS.md, README, .agents/skills, docs-check.sh, Makefile and CI. Keep local-stack/docs/ in the original repo. Move or adapt the existing docs checks, including secret checks. The new tests cover static pages and MCP, not all authoring rules.
3. Keep a link from homelab to the separate repository. For changes spanning code and docs, cross-link both pull requests and record the implementation revision. Avoid maintaining two editable copies. Only remove the old directory after a separate reviewed cutover.
