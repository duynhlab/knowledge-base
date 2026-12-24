# Knowledge Base v0.5.0-beta.1

**Beta testing is underway.** `homelab/docs` remains the canonical source. Do not edit `docs/` here during beta: edit in a homelab checkout and run `npm run sync -- <path>`. The copy contains 700 files. [Transfer ownership](README.md#beta-exit-and-cutover) only after the repository owner approves. See the [source revision](README.md).

[Release history and upgrade instructions](CHANGELOGS.md)

## Run locally

Use Node.js 26 and npm. If you use nvm, run `nvm install` after entering the project directory. You can read the documentation without Docker, a cluster or an API key.

```bash
git clone https://github.com/duynhlab/knowledge-base.git
cd knowledge-base
npm ci
npm run dev
```

Open the [home page](http://localhost:5173/). If the port is busy, use the URL Vite prints. The links below use port 5173. Run the site only on your own machine. Avoid exposing it through a proxy or over a LAN.

| Task | Where to go |
|---|---|
| Read through 11 modules | [PostgreSQL 18, chapter 04](http://localhost:5173/guides/databases/fundamentals/04-wal-and-checkpoints/) |
| Check long sidebar titles and try Zoom diagram | [Envoy Gateway](http://localhost:5173/guides/platform/envoy-gateway/) |
| Explore all 615 pages and 4,545 directed links | [Graph](http://localhost:5173/graph/) |
| Find pages related to an alert | [KEDA, 1 hop](http://localhost:5173/graph/?file=docs%2Fobservability%2Frunbooks%2Fkeda%2FKedaScaledObjectErrors.md) |
| Read notes the AI saved | [Knowledge](http://localhost:5173/knowledge/) |
| Review status changes by day | [Timeline](http://localhost:5173/timeline/) |

Select a graph node or search by name in the right panel. Press Enter to open the first result. Select 1 hop or 2 hops to narrow the view in both directions. Incoming links point to the page. Outgoing links lead from it. Node size reflects the total link count. Select a color below the graph to filter by group. In 3D, drag to rotate and Shift + drag to pan. Fit graph resets the view. Open Display to adjust edge opacity, node size and spacing. Only resolved Markdown links create edges.

## Read and search

- The graph sits below the table of contents on the right. On small screens, use Local graph. Green shows incoming links, blue shows outgoing links and purple shows both directions. Select Incoming or Outgoing to filter. Select it again to clear the filter. The preview shows up to 14 pages. Click Explore for the full graph.
- Use Mark as read on each chapter to update progress in Modules. Each browser stores progress in localStorage for that site address.
- On the dev server, open Knowledge to view notes and filter by tag, domain or status. Open Details for evidence and the next check. Select Topic history to view past changes. Timeline shows events in local time and lets you choose a date. Tags come from the topic and source path. Timeline reasons reflect processing rules rather than reviewer comments.
- Knowledge and Timeline show data once you register a project and save a lesson.

## Enable AI once per project

Open a second terminal in the knowledge-base directory. The example assumes the two repositories sit side by side. Replace `../homelab` with the project root where you usually start your AI client. Use `.` to try this repository itself.

```bash
npm run setup -- ../homelab codex
npm run doctor
```

- Replace `codex` with `claude` for Claude Code or `both` for both clients. Setup supports macOS and Linux. It builds the index if the catalog is missing and enables `--auto` for MCP. See the [automatic approval rules](roadmap/automation.md).
- Setup writes hooks and MCP settings to the selected project. Codex uses `.codex/hooks.json` and `.codex/config.toml`. Claude Code uses `.claude/settings.local.json` and `.mcp.json`. Setup preserves unrelated settings but may reformat JSON. Keep machine-specific paths out of commits. Resolve any conflicting KB entries before installation.
- Restart the client in the selected directory. In Codex, check project trust, open `/hooks` to inspect and trust the two hooks if appropriate, then check `/mcp` for duynhlab-kb. In Claude Code, check `/hooks`, approve the project's MCP server and check `/mcp`. The client controls tool permissions.
- Doctor checks the most recently registered project, its configuration, the private store, 5 MCP tools over stdio and the Ollama model if enabled. It cannot confirm that the client trusts the hooks or that the model will call tools. You need no separate worker to save each turn. Web chats and other clients lack this integration.
- Select a project at the top of Knowledge or Timeline. The page defaults to the most recently configured project and remembers your selection in that tab. Switching projects on the site leaves the agent's working directory unchanged. The system separates data by the real paths of the KB and project. Linked git worktrees share the memory of their main checkout. See the [upgrade instructions](CHANGELOGS.md) if you installed v0.4.0.

### Git worktrees

A linked worktree uses the same memory and tickets as its main checkout. Client configuration is per directory, so each worktree needs the two local files. Run setup with the worktree path and the same client:

```bash
npm run setup -- ../homelab.my-branch claude
```

Setup writes the main checkout's configuration into the worktree and keeps one registration. Copying `.mcp.json` and `.claude/settings.local.json` (or the `.codex` files) from the main checkout has the same effect. `npm run disconnect -- ../homelab.my-branch` removes the entries from that worktree only. Watched manifests in `knowledge/sources.json` are read from the main checkout.

### Try the two-turn workflow

1. Ask the agent to read the KedaScaledObjectErrors runbook, compare it with KedaScalerErrors and identify one difference with supporting evidence. Do not ask it to run infrastructure commands.
2. If the agent finds a new lesson, open Knowledge and Timeline. The page checks for updates every 7 seconds while the tab is visible. Open Local graph from a note with a source to see Private notes in the page panel.
3. Start a new session in the same project. Ask about KEDA and check whether the agent calls `recall_lessons`. Treat pending notes as leads that need verification. Close with an empty list if the task reveals nothing new.
4. To skip capture for one turn, include `[no-kb]` in your initial prompt. To disconnect, run `npm run disconnect -- ../homelab` with the path of the project to remove. Restart the client. The command removes only matching configuration entries and keeps private data. Check any entries you edited manually.

### Optional local model

By default, the coding agent distills lessons itself. If you already have Ollama and a local model that supports JSON Schema, choose this mode during setup. Replace `qwen3:4b` with your installed model. If you already ran setup, disconnect before switching modes.

```bash
npm run setup -- ../homelab codex --ollama qwen3:4b
npm run doctor
```

- If the agent misses `finish_task`, Stop can send an eligible final response to Ollama at `127.0.0.1:11434`. Responses must contain 45–6,000 characters. The model check times out after 4 seconds and the generation request after 40 seconds. Stop never reads the transcript. Filters may miss sensitive data. Enable this only when you have permission to send the content to this model.
- At startup and every 5 minutes, the dev server checks sources, automatically approves eligible excerpts and updates private Markdown. With Ollama enabled, it summarizes up to 12 of the most recent valid notes when they change. Knowledge shows the summary with source IDs. You still need to verify it. SQLite retains saved data if Ollama fails. The default mode works without Ollama.

## Monitor and review

```bash
PROJECT="$(cd ../homelab && pwd -P)"
npm run review -- "$PROJECT" path
npm run review -- "$PROJECT" list
npm run review -- "$PROJECT" history
npm run worker -- "$PROJECT"
```

Each project has a private notes directory under `~/.local/share/duynhlab-kb/`. Close all clients before backing it up if needed. SQLite stores history. The `generated-notes` directory beside the SQLite database contains `MEMORY.md` and one Markdown file per topic. Automatic regeneration can overwrite manual edits. Notes never appear automatically in `docs/`, public search data or Git.

- After verification, run `npm run review -- "$PROJECT" approve NEW_ID`. To replace an approved version, append `OLD_ID` after `NEW_ID`. Use `npm run review -- "$PROJECT" reject ID` to remove a record from the active list. SQLite keeps its history.
- Recall skips notes when a source changes or more than 30 days pass since the last approval (or creation for unapproved notes). Manifest tracking covers only mappings in `knowledge/sources.json`. Notes with target `project` have no Markdown source to check. Never infer cluster state from approved status.
- Hooks and MCP still work when the site is offline if the client stays open and the index exists. Run `npm run worker -- "$PROJECT" --watch --auto` to review excerpts and similar notes. The CLI worker never calls Ollama.
- Read the [workflow](roadmap/automation.md), [roadmap](ROADMAP.md) and [MCP protocol](roadmap/MCP.md). Keep secrets, real logs, company data and customer data out of notes. AI clients may send tool results to model providers. Use this only in an appropriate environment.

## Build and test

```bash
npm run build
npm test
```

The static site in `dist/client` includes all of `docs/`, including raw files, templates, historical material and the search index. Review it before sharing. On the static site, Knowledge and Timeline only show instructions for running locally. After changing module configuration, rerun dev and restart MCP to load the new index.
