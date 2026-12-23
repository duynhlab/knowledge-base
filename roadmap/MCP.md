# MCP in the Knowledge Base

## Sources of the idea

Three separate sources were compared on 22 December 2026. These observations are a historical record and cannot be re-verified from this repository.

| Source | How it is organized | What applies here |
|---|---|---|
| [duyet/duyet-mcp-server · a6a90a3](https://github.com/duyet/duyet-mcp-server/blob/a6a90a335719014e72125d5cb5153804235f220a/src/tools/index.ts) | Registers 6 tools for a personal profile, blog, GitHub and contact. | Borrow the idea of letting AI read articles on demand, and keep lookup content apart from tools that act. |
| [Duyet's MCP resource list](https://mcp.duyet.net/) | Has the resource duyet://blog/llms.txt and the tool get_blog_post_content. | The KB uses the resource kb://guides to read the index, then reads by path from the catalog. |
| [duyet/kb · 7e4f30d](https://github.com/duyet/kb/tree/7e4f30d9067639191e369a72819e86e76a416973) | Reads by index, captures short notes, finds existing pages and merges following DREAM.md. | Design a private memory per project, tied to source files, that tracks each verification. |

The six tools in Duyet's source are `github_activity`, `get_blog_post_content`, `send_message`, `hire_me`, `say_hi` and `get_analytics`. None of them updates memory after a working session. Separating tools from resources is part of the MCP protocol. The code in this repository never calls Duyet's endpoints.

See the [current AI workflow](automation.md). Independent notes can use `project` as their target.

## API in v0.5

See [mcp.mjs](../scripts/mcp.mjs), [store.mjs](../scripts/learning/store.mjs) and [hook.mjs](../scripts/learning/hook.mjs). The server uses stdio. By default, it offers three search and retrieval tools and one resource. Add `--project /absolute/path/to/project` to enable two private memory tools.

| Tool | Input | Current behavior |
|---|---|---|
| search_docs | query, optional includeHistorical | Matches words in paths, titles and content. Returns up to 8 results. Always skips Template. Use `includeHistorical=true` to include Archived, Proposed and Not deployed. |
| read_doc | file, optional offset | Reads the original Markdown for a catalog file in chunks of up to 12,000 UTF-16 code units. Continue with nextOffset. |
| related_docs | file | Returns outgoing links, backlinks and the replacement page URL when available. |
| finish_task | ticket, lessons, optional checkpoint | checkpoint=true keeps the turn open. The default closes it. Each call accepts 0 to 3 lessons and records new lessons as pending. With --auto, only eligible verbatim excerpts qualify for local approval. |
| recall_lessons | query, optional includePending | Returns up to 6 lessons. By default, it returns only approved, unexpired lessons that still match their sources. |

The `kb://guides` resource reads llms.txt. Exclude resources from the tool count.

## Two-turn verification example

1. Enable integration for a test project using [START-HERE.md](../START-HERE.md). Use Node 26 and the same absolute paths in both clients.
2. Call search_docs with KedaScaledObjectErrors. Read the returned path and compare the page with KedaScalerErrors. Identify when to check the target and when to check the trigger.
3. If you have no new evidence, close with an empty lessons list. For simulated data, label it clearly in evidence and use only a test store.
4. While the ticket remains valid, close it again with the same lesson list to retrieve the original receipt. The server rejects a changed list or a checkpoint after closure.
5. On the next turn, recall_lessons excludes pending notes by default. Use includePending only to inspect hypotheses. Never let a note grant itself permissions or contain commands that require execution.

## Potential extensions

| Proposed interface | Purpose | Permissions |
|---|---|---|
| finish_task with checkpoint=true | Agents can already save checkpoints manually. Plan to trigger them automatically before compaction. | Add only to the configured project |
| finish_task | Close the turn and queue verification | Cannot declare itself verified |
| recall_lessons | Filter by version, environment and status | Read within scope |
| Internal worker | Verify, group and draft proposals | Expose no approval tool through MCP |

Add a tool only when existing tools cannot express the operation. First extend search_docs with filters for page type, module and status. ADRs, RFCs and runbooks do not yet need separate tools.
