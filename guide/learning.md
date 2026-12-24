# Private project learning

Optional. With hooks enabled for one project, the agent closes each turn with zero to three lessons, and a later session recalls the ones that still match their sources. Notes stay on your machine: they never enter `docs/`, the static site, search data or Git. The read-only tools work without any of this: see [the MCP server](mcp.md).

Keep secrets, real logs, company data and customer data out of notes. An AI client may send tool results to its model provider, so use this only where that is allowed.

## Enable it once per project

Open a second terminal in the knowledge-base directory. The example assumes the two repositories sit side by side. Replace `../homelab` with the project root where you usually start your AI client. Use `.` to try this repository itself.

```bash
npm run setup -- ../homelab codex
npm run doctor
```

- Replace `codex` with `claude` for Claude Code or `both` for both clients. Setup supports macOS and Linux. It builds the index if the catalog is missing and enables `--auto` for MCP. See the [automatic approval rules](#knowledge-across-sessions).
- Setup writes hooks and MCP settings to the selected project. Codex uses `.codex/hooks.json` and `.codex/config.toml`. Claude Code uses `.claude/settings.local.json` for the hooks, and its **local scope** for the server: setup runs `claude mcp add --scope local`, so nothing with a machine path lands in the project's shared `.mcp.json`. An entry an older setup wrote there is removed. A checkout with a `docs/` folder is registered with `--docs`, so it answers from its own docs ([details](mcp.md#which-docs-it-answers-from)). **Where the project enables the duynhlab plugin**, the plugin carries the server: setup registers nothing, removes an entry it registered before, and writes the hooks only. Setup preserves unrelated settings but may reformat JSON. The `.codex` files hold machine paths: keep them out of commits; `npm run doctor` warns when the repository does not ignore them. Resolve any conflicting KB entries before installation.
- Restart the client in the selected directory. In Codex, check project trust, open `/hooks` to inspect and trust the two hooks if appropriate, then check `/mcp` for duynhlab-kb. In Claude Code, check `/hooks`, approve the project's MCP server and check `/mcp`. The client controls tool permissions.
- Doctor checks the most recently registered project, its configuration, the private store, 5 MCP tools over stdio and the Ollama model if enabled. It cannot confirm that the client trusts the hooks or that the model will call tools. You need no separate worker to save each turn. Web chats and other clients lack this integration.
- Select a project at the top of Knowledge or Timeline. The page defaults to the most recently configured project and remembers your selection in that tab. Switching projects on the site leaves the agent's working directory unchanged. The system separates data by the real paths of the KB and project. Linked git worktrees share the memory of their main checkout. See the [upgrade instructions](../CHANGELOGS.md) if you installed v0.4.0.

### Git worktrees

A linked worktree uses the same memory and tickets as its main checkout. Client configuration is per directory, so each worktree needs the two local files. Run setup with the worktree path and the same client:

```bash
npm run setup -- ../homelab.my-branch claude
```

Setup writes the main checkout's hooks into the worktree and keeps one registration. Claude Code keeps one local-scope entry for a repository and its linked worktrees, so a setup run in a worktree replaces the main checkout's entry and its `--docs` path: the last run wins for all of them. A project that enables the duynhlab plugin has no such entry, and every worktree answers from its own docs. A worktree on a branch from before the plugin was enabled has no server until it is rebased: setup says so and registers nothing. For Codex, copying the `.codex` files from the main checkout has the same effect. `npm run disconnect -- ../homelab.my-branch` removes the entries from that worktree only. Watched manifests in `knowledge/sources.json` are read from the main checkout.

### Try it over two turns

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
- Keep secrets, real logs, company data and customer data out of notes. AI clients may send tool results to model providers. Use this only in an appropriate environment.

## How a turn flows

### Each turn

```mermaid
flowchart TD
  A["UserPromptSubmit"] --> B{"Session present and project matches?"}
  B -->|No| C["Skip"]
  B -->|Yes| D["Issue a ticket for the turn"]
  D --> Q{"Opt-out requested?"}
  Q -->|Yes| R["Close the ticket empty"]
  Q -->|No| E["Match keywords against valid notes"]
  E --> F["Agent calls recall_lessons and checks sources"]
  F --> G["Agent does the work"]
  G --> H{"New knowledge?"}
  H -->|No| I["Empty list"]
  I --> K
  H -->|Yes| J["Distill up to three lessons"]
  J --> K["MCP finish_task"]
  K --> L{"Ticket, schema and source valid?"}
  L -->|No| M["Reject the whole batch"]
  L -->|Yes| N["Write to SQLite and drop duplicates"]
  N --> O["Update private Markdown"]
  N --> P["Knowledge and Timeline"]
```

UserPromptSubmit compares keywords in the prompt with each note's topic, target and finding. The hook suggests only the label and status of up to three notes, and topics can repeat. See the [recall rules](mcp.md#private-memory-tools). With `[no-kb]`, the hook creates the ticket, closes it with an empty list and returns no instructions.

A ticket lives for at most 24 hours. Within a session, a new prompt replaces the previous turn. A checkpoint saves work in progress. Sending the same result again after the turn is closed returns the original receipt. SQLite writes run in transactions. If the Markdown export is interrupted, run the worker to rebuild it from the store. New notes never edit shared runbooks.

### When the agent forgets to finish

```mermaid
flowchart TD
  A["Stop"] --> B{"Open ticket?"}
  B -->|No| C["End"]
  B -->|Yes| D{"Ollama enabled and data valid?"}
  D -->|Yes| E["Extract JSON from the final reply"]
  E --> F{"Checks pass and lessons found?"}
  F -->|Yes| G["Save as pending, then close"]
  F -->|No| H{"Already reminded or continuing?"}
  D -->|No| H
  H -->|Yes| C
  H -->|No| R{"--remind enabled?"}
  R -->|No| C
  R -->|Yes| I["Remind once"]
  I --> J["Agent calls finish_task if permitted"]
  J --> A
```

A turn can miss its notes when the client closes abruptly, the hook is disabled, the tool is denied or the agent does not comply. The system does not collect the conversation to recover them. Saved checkpoints remain. Ollama runs only when chosen explicitly at setup. Sensitive patterns are checked on input and output, but the check cannot recognize every kind of data.

### Knowledge across sessions

```mermaid
flowchart TD
  A["Private data in SQLite"] --> B["Check age and source content fingerprint"]
  B --> C{"Expired or source changed?"}
  C -->|Yes| D["Mark for verification, exclude from recall"]
  C -->|No| E{"Auto enabled and excerpt eligible?"}
  E -->|Yes| F["Approve the local reference"]
  E -->|No| G["Keep the current status"]
  F --> H["Group by topic"]
  G --> H
  H --> I["Generate MEMORY.md and a note per topic"]
  H --> J{"Ollama enabled and changes present?"}
  J -->|Yes| K["Summarize the most recent notes"]
  J -->|No| L["Keep separate notes"]
  K --> M["Show the unverified digest"]
  H --> N["Suggest from SQLite on the next turn"]
```

Setup enables `--auto` for MCP and `--remind` for the hook. MCP considers automatic approval only when a turn is closed; a checkpoint saves notes as pending. The dev server also considers pending notes during its review. The worker CLI needs `--auto` to approve automatically.

Automatic approval applies only to a verbatim plain-text paragraph of 45–450 characters that matches a Guide after whitespace is normalized. It must pass the [autoAccept](../scripts/learning/store.mjs) filter, use a topic that starts with `reference-`, give `source-paragraph` as evidence and have no newer competing note that also qualifies. Every new claim needs its own evidence. The digest grants no approval and never enters the next prompt as a fact.

### Data boundaries

| Component              | How it works                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Graph                  | Data as of indexing time. Edges are Markdown links. Coordinates are precomputed with d3-force-3d.                                                                                                      |
| Private notes panel    | Shown on the dev server when the selected node has notes. Notes are not embedded in the static graph data.                                                                                             |
| Knowledge and Timeline | Read through an internal dev endpoint that checks the loopback address, Origin, method and headers. No multi-user authentication.                                                                      |
| SQLite                 | One store per real path of the project and the KB. A linked git worktree uses the store of its main checkout. Protected by the personal account's filesystem permissions, with no separate encryption. |
| Auto digest            | Only with Ollama enabled. The result is shown if the fingerprint of the source list still matches.                                                                                                     |
| Git                    | No process commits, pushes or deploys automatically.                                                                                                                                                   |

## Review the queue

[DREAM.md](../DREAM.md) is the procedure an agent follows to review pending notes. It never approves, publishes or commits.

## References

- [Codex hooks](https://developers.openai.com/codex/hooks/)
- [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Ollama generate](https://docs.ollama.com/api/generate)
