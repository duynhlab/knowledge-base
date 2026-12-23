# Implementation roadmap for phases 02 and 03

**[Beta](README.md#beta-exit-and-cutover)** · [Quick start](START-HERE.md) · [v0.5 workflow](roadmap/automation.md) · [9 Mermaid diagrams](roadmap/flows.md) · [MCP](roadmap/MCP.md) · [Sidebar](roadmap/modules.md) · [CSV checklist](roadmap/backlog.csv)

The goal is to capture useful lessons automatically after each turn, use only conclusions that still have supporting evidence and keep private information out of the static build. The local version uses Node 24, TanStack Start, TanStack Markdown, React and SQLite. All items below form the product plan. The “Local version” column shows what works today.

## Implementation order

1. Run the site and test navigation with real data. Preserve URLs and paths in `docs/`.
2. Enable hooks for exactly one test project. Observe two sessions, including one that produces no lessons.
3. Run the worker without `--auto` to see the report and regenerate private Markdown. To test automatic approval through the CLI alone, stop the dev server and use a test project.
4. Test source changes and resolve conflicts before adding more repositories. Measure errors and duplicate rates before considering automated PR proposals.

## Phase 02 · Agent Memory

| ID | Priority | Item | Local version | Next steps and acceptance criteria |
|---|---|---|---|---|
| 02.1 | P0 | Module sidebar | Includes 11 modules, Reference, breadcrumbs, Previous/Next, chapter progress and a mobile drawer. | Add content for modules 12–14 when ready. Check that each link uses the canonical URL and that 04 → 05 works on desktop and mobile. |
| 02.2 | P0 | Project context and classification | SQLite separates data by project and KB paths. Select a project and filter by status, domain and tag. | Add lesson type, version and environment. Ask the same question in two projects and check that each returns only its own data. |
| 02.3 | P0 | Lifecycle hooks | Setup, doctor and disconnect support Codex and Claude Code. Stop can use Ollama if the agent misses a turn. Tests simulate events. | Test both real clients before wider rollout. Send at most one reminder per ticket. Skip events outside the selected cwd. |
| 02.4 | P0 | Capture and checkpoints | finish_task accepts 0–3 lessons. checkpoint=true saves a checkpoint and keeps the turn open. | Add PreCompact, SessionEnd and a recovery queue for interruptions. Replays must avoid duplicates. Markers must survive restarts. |
| 02.5 | P0 | Automatic verification | --auto accepts only references that match a full paragraph in a current guide. New claims need review. | Add independent checks for test artifacts, version and scope. Do not rely on AI self-assessment. Never approve production commands automatically. |
| 02.6 | P0 | Cross-session recall | The hook suggests up to 3 notes. Topics may repeat. recall_lessons returns up to 6 results and excludes stale sources. | Add context limits and rank by task type. Evaluate the top 3 with a fixed question set across at least 2 projects. |

## Phase 03 · Knowledge Consolidation

| ID | Priority | Item | Local version | Next steps and acceptance criteria |
|---|---|---|---|---|
| 03.1 | P0 | Background worker | The system exports Markdown after saving. The dev server reviews notes every 5 minutes and can use Ollama for summaries. The CLI worker runs separately. | Add a queue, bounded retries and an opt-in scheduler. Unchanged batches must create no revisions. |
| 03.2 | P0 | Deduplication and consolidation | A content key removes duplicates. Keyword comparisons suggest similar pairs with the same target. | Compare meaning and conditions. Keep notes for different versions separate. Preserve sources and allow users to undo merges. |
| 03.3 | P0 | Stale knowledge | The system tracks Markdown content hashes, configured additional sources and a 30-day expiry period. | Configure TTL by information type. When a source changes, suspend recall until verification succeeds again. |
| 03.4 | P1 | Conflicts and history | From Knowledge, open Timeline by topic, filter by date and view the ID of the superseded record. | Add a view to compare evidence and reasons, with an audit trail for rollbacks. Test two reviewers replacing the same record. |
| 03.5 | P1 | Git changes | An example in knowledge/sources.json tracks the contents of 2 KEDA manifests in the working tree. | Add a Git diff from the base commit to HEAD. Handle renames, deletions and PR merges. Flag only affected documents. |
| 03.6 | P1 | Proposed documentation changes | DREAM.md describes the review process. The system does not generate diffs or PRs automatically. | Create a local patch in the canonical repository, scan for sensitive data, test links and run the build. Submit only with permission. |
| 03.7 | P1 | Quality evaluation | 17 automated tests cover the site, hooks, memory, project switching and MCP. | Evaluate multiple scenarios. Check for missed findings, false approvals, cost and processing time. |
| 03.8 | P2 | Knowledge graph | Articles include a mini graph. Graph supports 2D and 3D views, display settings, one-hop and two-hop filters and local notes. | Measure performance with 10,000 pages and add a document status filter. |

## Conditions for automation

| Situation | Action |
|---|---|
| No new information | Close with an empty list. Never create notes to meet a quota. |
| An excerpt matches the documentation | With --auto, mark only the supported excerpt. Make no claims about runtime state. |
| The model wrote the report | Keep it pending until a person or a suitable independent verifier checks it. |
| A source changes or a conflicting conclusion emerges | Stop using the stale conclusion. Check the evidence before replacing it. |
| The content belongs to another project or contains prohibited material | Keep it out of the shared store. Never save logs, transcripts or customer data. |
| You want to publish | Review Markdown changes in the relevant repository. Private memory approval publishes nothing. |

## Checks before long-term use

- [ ] Open the PostgreSQL page, select chapter 04 and check the next chapter.
- [ ] Find KedaScaledObjectErrors in Reference. Compare it with KedaScalerErrors.
- [ ] Close a turn with an empty lessons list and check that the queue has no new items.
- [ ] Save a checkpoint and close the session. Check it again in a new session.
- [ ] Use the same ticket twice. Inspect the receipt and check for duplicates.
- [ ] Change a source paragraph in a fixture. Check that the old note disappears from results.
- [ ] Review history after a replacement. Confirm that a second project cannot retrieve the first project's data.
- [ ] Inspect `dist/client` before deployment, especially raw files, the catalog and the search index.

## Roll back and disable the feature

Stop the worker with Ctrl+C. [Disconnect the project](START-HERE.md#try-the-two-turn-workflow) and restart the client. If you still need search, register [read-only MCP](README.md#connect-an-ai-assistant-locally). Keep SQLite out of Git.
