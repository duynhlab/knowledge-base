# Execution flows in v0.5.0

## 1. Each turn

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

UserPromptSubmit compares keywords in the prompt with each note's topic, target and finding. The hook suggests only the label and status of up to three notes, and topics can repeat. See the [recall rules](MCP.md). With `[no-kb]`, the hook creates the ticket, closes it with an empty list and returns no instructions.

A ticket lives for at most 24 hours. Within a session, a new prompt replaces the previous turn. A checkpoint saves work in progress. Sending the same result again after the turn is closed returns the original receipt. SQLite writes run in transactions. If the Markdown export is interrupted, run the worker to rebuild it from the store. New notes never edit shared runbooks.

## 2. When the agent forgets to finish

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

## 3. Knowledge across sessions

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

## 4. Data boundaries

| Component | How it works |
|---|---|
| Graph | Data as of indexing time. Edges are Markdown links. Coordinates are precomputed with d3-force-3d. |
| Private notes panel | Shown on the dev server when the selected node has notes. Notes are not embedded in the static graph data. |
| Knowledge and Timeline | Read through an internal dev endpoint that checks the loopback address, Origin, method and headers. No multi-user authentication. |
| SQLite | One store per real path of the project and the KB. A linked git worktree uses the store of its main checkout. Protected by the personal account's filesystem permissions, with no separate encryption. |
| Auto digest | Only with Ollama enabled. The result is shown if the fingerprint of the source list still matches. |
| Git | No process commits, pushes or deploys automatically. |

## Integration references

- [Codex hooks](https://developers.openai.com/codex/hooks/)
- [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Ollama generate](https://docs.ollama.com/api/generate)
- [Duyet's KB](https://kb.duyet.net/) and [duyet/kb](https://github.com/duyet/kb)
