# Knowledge Base release history

Releases appear newest first. See [START-HERE.md](START-HERE.md) to run locally and [ROADMAP.md](ROADMAP.md) to distinguish current features from plans.

## Unreleased

By [@duynhne](https://github.com/duynhne).

- Pages carry YAML frontmatter. The site shows type, status and severity as tags and the remaining keys in a Page details block; `search_docs` returns them and can filter by `type`.
- `read_doc` lists the outline of a page and reads one section by its heading id, so a long page no longer takes a dozen calls. `search_docs` names the best matching section of each hit.
- `npm run sync -- <homelab checkout>` replaces `docs/` and records the source commit; the commit is no longer hardcoded.
- Architecture diagrams render: pages embed the SVG with Markdown. Diagram sources and duplicate PNGs are no longer served.
- The search index of the site keeps each word of a page once: 3 MiB instead of 7 MiB.
- Hosted the static site on Cloudflare at https://knowledge-base.duyne.workers.dev, marked noindex during beta.
- Linked git worktrees now share the memory, tickets and hooks of their main checkout. Run setup with a worktree path to connect it.
- The build draws Mermaid diagrams as SVG. Pages no longer download a 2.6 MB diagram runtime.
- A page that fails to prerender fails the build. The retry option was removed: it dropped the failed page and let the build pass without it.
- Moved to Node.js 26 LTS and pinned every dependency to an exact version. Upgraded Mermaid to 13, TypeScript to 7 and the GitHub Actions to their latest releases.

## v0.5.0-beta.1

By [@duynhne](https://github.com/duynhne).

Moved to the [knowledge-base Git repository](https://github.com/duynhlab/knowledge-base) and started beta testing. During beta, `homelab/docs` remains the canonical source. Ownership changes only after the repository owner approves.

## v0.5.0 · Reading documentation and searching AI memory

By [@duynhne](https://github.com/duynhne).

### Reading pages and Knowledge Graph

- Added **Local graph** below the table of contents on the right. On small screens, use the button of the same name above the article. Hover or use Tab to see page titles. Select a node to read the related article.
- The graph shows up to 14 directly related pages and favors pages with more incoming links. Both Incoming and Outgoing include two-way links. The total counts each page once. Select Explore to open the full graph at the current article.
- The table of contents highlights the current section. **Mark as read** updates module progress and the sidebar check mark. Click again to clear the mark.
- The 2D and 3D graphs highlight links on hover. Open **Display** to adjust node size, edge opacity and spacing. The browser saves your settings and reading progress.

### Knowledge and Timeline

- Switch between registered projects in Knowledge and Timeline. The selection applies only to the current tab. MCP continues to use the project directory.
- **Knowledge** lets you search notes, evidence and sources, filter by status, domain and tag, and sort or group by domain. Open Details for the next verification step and Topic history for the topic's history.
- **Timeline** groups events by local date and shows the time, status, source and reason for each event type. Filter by date or project. Replacement approvals include the previous record's ID. Timeline hides the content and evidence of rejected notes.
- The dev server reviews each registered project. The disconnect command removes only the specified project. The static build excludes SQLite and personal notes.

### Upgrade from v0.4.0

1. Stop the dev server and AI client. Back up your current directory, custom changes and the memory directory at `~/.local/share/duynhlab-kb/`.
2. Put the new source at the original KB path and keep the project path unchanged to reuse the SQLite store. Compare any local changes in docs before switching versions.
3. With Node.js 24, run `npm ci`, then `npm run dev`. Check the existing project with `npm run doctor`.
4. The new version still reads single-project configurations from v0.4.0. If you previously configured multiple projects, rerun setup with the same client and options for each missing project. Restart the client and check hook and MCP permissions.

## v0.4.0 · Knowledge Graph and local automation

By [@duynhne](https://github.com/duynhne).

- Added 2D and 3D Knowledge Graph views, page search, group filters, one-hop and two-hop link views and access to private notes from nodes.
- Added Knowledge and Timeline to the dev server to show project memory and status changes.
- Added setup, doctor and disconnect commands for Codex and Claude Code. Added private Markdown exports and periodic reviews while the dev server runs.
- Added optional Ollama support to recover some missed turns and summarize notes. Fixed long sidebar titles and added zoom for Mermaid diagrams.

## v0.3.0 · Modules and source verification

By [@duynhne](https://github.com/duynhne).

- Organized the sidebar into 11 modules and a Reference section. Added breadcrumbs, previous and next chapter navigation and lists of incoming and outgoing links.
- Added checkpoints, a review worker and automatic approval for excerpts that match a valid source verbatim. Added change tracking for configured sources.
- Included the phase 02 and 03 roadmap with 14 items, workflow diagrams and an implementation checklist.

## v0.2.0 · Project-specific AI memory

By [@duynhne](https://github.com/duynhne).

- Added SQLite for private memory, per-turn hooks, sample client configurations and a note review tool.
- Added two MCP tools, `finish_task` and `recall_lessons`, to save results and retrieve lessons across sessions.
- Added AI-learning.md and DREAM.md to guide knowledge capture, verification and approval.

## v0.1.0 · First documentation site

By [@duynhne](https://github.com/duynhne).

- Created a standalone site from a copy of homelab docs using TanStack Start, Router and Markdown. Preserved the original Markdown structure.
- Added search, light and dark themes, Mermaid, links to original Markdown and llms.txt.
- Provided read-only MCP with three tools, `search_docs`, `read_doc` and `related_docs`. The first package was named knowledge-base.zip.
