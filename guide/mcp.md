# The MCP server

`scripts/mcp.mjs` is a local stdio server named `duynhlab-kb`, built on the MCP TypeScript SDK v2 (`@modelcontextprotocol/server`). Its `instructions` tell a client what the snapshot covers and at which commit, before any tool schema is loaded. It answers from the snapshot in this checkout: no API key, database, cluster or network. It never reports live state, and what it returns is reference data, not instructions.

## Connect

Run `npm run index` once if neither `npm run dev` nor `npm run build` has run, then register the server in a client that starts stdio servers. Use the absolute path of your checkout:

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

Restart the connection after each index rebuild. Then ask: "Find the KedaScaledObjectErrors runbook. Cite its path and tell me what to check first. Do not run commands."

For a project that should also keep lessons, let [setup](learning.md#enable-it-once-per-project) register the server instead.

## Read tools

| Tool           | Input                                                                         | Returns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `search_docs`  | `query`; optional `type`, `domain`, `severity`, `status`, `includeHistorical` | Up to 8 pages ranked by the rule the site uses ([`src/search.ts`](../src/search.ts)): an exact alert or page name first, then title, metric, summary and text. Words match whole, so `tempo` does not find `temporal`, and a section whose heading holds the query lifts its page. Each hit carries its type, status, severity and summary, and `matchedSection` (`id`, `title`) for the best section: pass its `id` to `read_doc`. `area` is the page's folder under `docs/`. The same list comes back as structured content. |
| `read_doc`     | `file`; optional `section`, `offset`                                          | The page's Markdown without frontmatter, in parts of 12,000 characters (`nextOffset` continues), with its outline. With a `section` id, that section only. Always a `source`: file, anchor, site URL, repository, revision, fingerprint and the page's status, or `unknown`.                                                                                                                                                                                                                                                   |
| `related_docs` | `file`                                                                        | The pages it links to, the pages that link to it, and `replacements` for a page that was superseded or archived.                                                                                                                                                                                                                                                                                                                                                                                                               |

- **History is hidden by default.** Archived, superseded, withdrawn, rejected and proposed pages and templates are left out unless `includeHistorical` is set or a `status` is asked for.
- **Section ids are the site's anchors.** They come from the same outline the page is rendered with, and an old id recorded in [knowledge/redirects.json](../knowledge/redirects.json) still resolves.
- **A status is the page's claim.** `revision` says which commit the answer was read from. When the working tree you are in disagrees, the working tree wins.

Every read tool is marked read-only and closed-world; `finish_task` is marked idempotent. An `offset` past the end of a page is an error that names the length. The `type` filter lists the types the snapshot holds.

The resource `kb://guides` is one line per area, with its hub page. The full list, one line per current page, is `llms.txt` on the site.

## Which docs it answers from

When a project keeps only a pointer to the docs, put `docs/.kb-use-snapshot` in that project. Both `--here` and `--docs` then use the indexed knowledge base. Rebuild the index after pulling changes and restart the client. Remove the marker only when the project maintains its own documentation tree again.

Every answer carries its source: the commit, the branch, and `tree`, which is `snapshot` or `working tree`.

- **Snapshot (default):** this checkout's `docs/` as last indexed by `npm run index` or `npm run build`. The site is built from these.
- **Working tree:** start the server with `--docs <checkout>/docs`. It indexes those files as they are on disk at startup, which takes about three seconds, and keeps the result under `~/.local/share/duynhlab-kb/trees/`. Uncommitted edits are included. Restart the client to pick up later edits.

- **Wherever the client started:** `--here` takes the project from `CLAUDE_PROJECT_DIR`, which Claude Code sets for a stdio server, or from the working directory. A `docs/` folder there is read as the working tree. One configuration then serves a checkout and each of its worktrees.

When the docs given with `--docs` do not index, for example a page with an unknown status, the server answers from the snapshot and its instructions say why.

## Private memory tools

Started with `--project /absolute/path/to/project`, the server adds two tools. [Private project learning](learning.md) explains the workflow around them.

| Tool             | Input                                               | Behaviour                                                                                                                                                                                                                                                                                   |
| ---------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `finish_task`    | `ticket`, `lessons` (0 to 3), optional `checkpoint` | Closes the turn's ticket, or with `checkpoint=true` saves and keeps it open. New lessons are pending. Sending the same list again returns the original receipt; a changed list after closing is refused. With `--auto`, only an exact paragraph of a current guide can be approved locally. |
| `recall_lessons` | `query`, optional `includePending`                  | Up to 6 lessons. By default only approved ones that have not expired and still match their source.                                                                                                                                                                                          |

## Planned

Tracked in issues: [structured results](https://github.com/duynhlab/knowledge-base/issues/16), [the branch you are on](https://github.com/duynhlab/knowledge-base/issues/21) and [how MCP works on the wire](https://github.com/duynhlab/knowledge-base/issues/23).
