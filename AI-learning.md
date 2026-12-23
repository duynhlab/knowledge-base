> Original research for v0.2, kept as a historical record. The observations about [duyet/kb](https://github.com/duyet/kb/tree/7e4f30d9067639191e369a72819e86e76a416973) were made on 22 December 2026 and cannot be re-verified from this repository. For current behavior, see [START-HERE.md](START-HERE.md), [ROADMAP.md](ROADMAP.md) and the [current workflow](roadmap/automation.md).

# How AI updates knowledge after a task

**For duynhlab/knowledge-base · Trial version 0.2 · 22 December 2026**

The goal is to investigate the same problem fewer times. A turn can end with 0 lessons. A lesson is useful when it helps a later session choose the right diagnostic step, avoid repeating a failed approach or know when an earlier conclusion no longer holds.

## 1. How far does the reviewed automation go?

I examined [duyet/kb at commit 7e4f30d](https://github.com/duyet/kb/tree/7e4f30d9067639191e369a72819e86e76a416973). Every blob in the download matched the Git tree. This is an observation about public code. The schedule and configuration on Duyet's own machine may differ.

| Component examined | Behavior | How it applies here |
|---|---|---|
| [wire.sh](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/wire.sh#L25-L33) | Inserts a marked block of instructions into the agent configuration. The agent must call the command itself when needed. | Enable per project only. A shared agent configuration can carry company context into homelab. |
| [MEMORY.md](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/MEMORY.md) | One reminder line per note. | Keep this repository's MEMORY.md short and organized by question, then query MCP. Avoid loading all 615 pages. |
| [Write while working](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/memory/feedback/feedback-docs-write-on-exit.md#L14-L16) | Write as soon as evidence exists. Check existing notes first. | Split long work at the points where the fault is reproduced, the cause is confirmed and the fix is tested. Version 0.2 collects the result in one close per turn. |
| [bin/kb](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/bin/kb#L23-L58) | capture appends a line per day. dream prints instructions. gen runs the index generator. The optional autosync runs a Git sync every 15 minutes. | Separate capture, evaluation, review and publication. A Git cron only syncs data that already exists. |
| [DREAM.md](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/DREAM.md) | The agent merges and splits notes, checks stale sources, fixes links, clears the inbox and records each pass. | Put only changed, conflicting and due groups into a review pass. Keep the ADR and RFC history. |
| [okf_gen.py](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/okf_gen.py#L242-L259) | Generates an index per directory and a graph from the notes. | Reuse the existing Markdown links and backlinks. There is no need yet to convert every document to a note format. |
| [lint.sh](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/lint.sh) and [CI](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/.github/workflows/lint.yml) | Checks metadata, links, index coverage and sensitive strings. CI also runs Gitleaks. | Add an independent secret check before publishing. The CI in version 0.2 only builds and tests. |
| [sync.sh](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/scripts/sync.sh#L12-L22) | Ignores pull errors, stages every change, commits and pushes the checked-out branch. | Do not copy this into a repository that holds web code and operational documents. Put only a selected diff into a PR. |

### What I ran

- The original has 204 notes: 87 topic notes, 58 about projects, 27 about the user, 24 feedback notes and 8 references. The repository's lint passes. The snapshot still holds 53 inbox files. One file can contain several tasks, so the number of unprocessed sessions cannot be derived from the file count.
- On an isolated copy, calling capture twice with the same sentence creates two lines. Running dream only prints instructions. Running gen produces 17 indexes and a graph of 204 nodes and 652 edges. MEMORY.md and memory/log.md stay unchanged. Turning an observation into a lesson needs an agent or a person to handle the meaning.
- In the snapshot, the README describes two skills under skills/ but the file tree has no such directory. Instructions for Hermes exist at agents/hermes/kb/SKILL.md. Do not assume that installing the repository gives every client a skill.
- The [public state file](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/.agent/state.json) marks sources by path and date. If a document changes at the same path, the content must be compared. The trial version stores a version mark based on the Markdown content.
- The [note template](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/memory/_TEMPLATE.md) separates description, source and relations. The [conventions](https://github.com/duyet/kb/blob/7e4f30d9067639191e369a72819e86e76a416973/AGENTS.md) allow links to future notes, but the actual lint blocks such a link. Test both the writer and the reader on the same fixture.

## 2. The flow implemented in version 0.2

```mermaid
flowchart TD
  A[UserPromptSubmit] --> B[Create a code for the turn]
  B --> C[Look up approved lessons and documents]
  C --> D[Do the work and verify]
  D --> E{New lesson?}
  E -->|No| F[Close with an empty list]
  E -->|Yes| G[finish_task]
  G --> H[Check and save as pending]
  H --> I[Review by topic]
  I -->|Approve| J[Later sessions recall it]
  I -->|Wrong| K[Remove from search]
  I -->|Source changed| L[Verify again]
  J --> C
```

| When | Mechanism and limits |
|---|---|
| Turn start | The UserPromptSubmit hook issues a ticket for the current project and adds instructions for the model. The hook receives JSON from the client but ignores the prompt content and the transcript path. |
| Investigation | The agent uses search_docs, read_doc, related_docs and recall_lessons. An approved lesson still needs a check against the current state. Drafts are queried only with includePending. |
| Near the end | The agent calls finish_task once with 0–3 lessons. Each lesson has topic, target, finding, evidence and nextCheck. If no target document exists, do not write to an arbitrary one; propose a new document separately. |
| Agent forgets | With --remind, Stop asks for only one more turn for an open ticket. It checks stop_hook_active. This can add model cost. If the client is closed, the tool permission is denied or the agent ignores the request, nothing may be saved. |
| Successful write | The write and read-back run in one SQLite transaction. Calling again with the same ticket and content returns the original receipt. A different ticket with the same source data is recognized as a duplicate. The same topic with different evidence is kept separately. |
| Review | dream groups by topic. The reviewer can keep, reject, explicitly replace by old ID or ask for another check. This version has no background AI that processes the queue. |
| Source changed | A lesson leaves recall when its Markdown page changes or 30 days pass after approval. A lesson whose source changed needs a new record. A lesson that only expired can be approved again after verification. |
| To the website | Create a separate diff for the file under docs/ if the content is fit to publish. Local approval does not edit Markdown, commit, push or deploy. |

**Two separate kinds of status.** Archived, Proposed and Not deployed are labels of a document. Pending, approved, rejected and superseded are states of a lesson. An approved note can still become stale. A page's status comes from conventions and text recognition and does not confirm the state of Kubernetes.

## 3. Try it with one project

Requires Node.js 24 on macOS or Linux. Run from the knowledge-base checkout. Replace the PROJECT value with the real path. Keep both directories where they are, because the memory is keyed by the location of both.

```bash
npm ci
npm run build
npm test
PROJECT="$HOME/src/homelab"
node scripts/config-example.mjs "$PROJECT" hooks --remind
```

The last command only prints configuration based on the current Node, KB and project paths. Drop --remind to add only the reminder at the start of a turn. MCP works without the web dev server.

`npm run setup` now writes this configuration for you; see [START-HERE.md](START-HERE.md). The manual steps below remain for reference.

### Codex CLI

1. Run `node scripts/config-example.mjs "$PROJECT" codex`. Merge the result into .codex/config.toml of the trusted project. If an entry with the same name exists, replace it.
2. Merge the hooks part of the hooks command above into .codex/hooks.json in the project. Keep existing hooks. Do not register the same hook twice.
3. Open a session in the PROJECT directory itself. Use /hooks to view and confirm the configuration, and check that MCP is connected. Allow writes to the local store if the client restricts the filesystem. Access to the whole machine is not needed.

See [Codex hooks](https://developers.openai.com/codex/hooks) and [MCP](https://developers.openai.com/codex/mcp/).

### Claude Code

1. Run `node scripts/config-example.mjs "$PROJECT" claude`. Merge the mcpServers part into .mcp.json of the project. Keep configuration with personal machine paths local.
2. Merge the hooks part into .claude/settings.local.json. Restart in PROJECT and check /hooks and /mcp. Use one configuration per event.
3. If you use both clients, point both at the same KB directory and project, under the same operating-system account.

See [Claude Code hooks](https://code.claude.com/docs/en/hooks) and [MCP](https://code.claude.com/docs/en/mcp).

Do not put a company project into the configuration used for homelab. The hook checks the exact cwd, so a session opened from a subdirectory gets no ticket. MCP still points at the fixed configured project. Do not register a write-capable MCP globally. Keep configuration files with local paths out of commits.

## 4. A two-turn example

**An illustration, not a result from your cluster.** The two existing runbooks already distinguish a ScaledObject reconcile error from a trigger error. If the agent only reads this information again, it should send an empty list. Enter the simulation below only in a separate test project when you need to check the flow.

Turn 1 — “This is a simulated exercise. Two workers share a logical name but run different versions. The old version lacks its target Deployment and the new version's trigger remains healthy. Compare the two KEDA runbooks, suggest an order for the checks and save exactly one test note marked simulated.”

```json
{
  "ticket": "<ticket from the hook>",
  "lessons": [{
    "topic": "keda-worker-version-triage",
    "target": "docs/observability/runbooks/keda/KedaScaledObjectErrors.md",
    "finding": "An old worker version can have a missing target even when the new version has a healthy trigger.",
    "evidence": "Simulated exercise only. Old target missing and new trigger healthy in the provided scenario.",
    "nextCheck": "Match the alert object and target to the same worker version before checking trigger health."
  }]
}
```

Run the following from the KB directory. Approve only verified facts. For the simulated example, use reject after the test.

```bash
node scripts/review.mjs "$PROJECT" path
node scripts/review.mjs "$PROJECT" dream
node scripts/review.mjs "$PROJECT" list
```

| Action | Command |
|---|---|
| Approve locally | `node scripts/review.mjs "$PROJECT" approve NEW_ID` |
| Replace an old record | `node scripts/review.mjs "$PROJECT" approve NEW_ID OLD_ID` |
| Reject or withdraw | `node scripts/review.mjs "$PROJECT" reject ID` |

Turn 2 — “Use recall_lessons with query keda and includePending=true. Report the status, compare KedaScaledObjectErrors with KedaScalerErrors and give the first check. Do not run commands on the cluster.”

Before approval, expect the test note to appear only in queries that include pending notes. After rejection, it disappears from search results. Local approval needs no rebuild of the website. When docs/ changes, run npm run index and restart MCP. Build and test again before publishing the website.

## 5. Data, cost and limits

- The SQLite built into Node 24 manages transactions, tickets and replacements. The website still uses Markdown as its source. No database service, embedding or second LLM API is needed.
- Local files live under ~/.local/share/duynhlab-kb/, one store per pair of paths. On POSIX the directory uses mode 0700 and files 0600. Files have no separate encryption. An agent with shell access under the same account can read or change them. Approval through the CLI is a working procedure, not an independent permission boundary.
- SQLite does not store whole chats, logs or prompts. The string-pattern filter only reduces mistakes. The MCP client and the model can see tool data. Do not put internal data, personal information or secrets into the input. The trial version does not scan or classify every kind of confidential data.
- A ticket expires after 24 hours and is cleaned up when a new turn opens. A new turn in the same session replaces the previous ticket. Rejected and superseded notes stay in SQLite for comparison. To delete data, find the file with the path command, stop MCP and manage the file under your own retention policy. Turn the feature off by removing the two added hooks and dropping --project and its path from the MCP entry.
- Version 0.2 detects exact duplicates after limited normalization and groups by the topic the agent chose. Two different topics can still mean the same thing. A change in a manifest, a branch or the cluster that is not yet in Markdown is not detected. Each checkout or worktree has its own store.
- Tested with simulated hook JSON and real MCP over stdio. No real model session has run on the user's machine. There is no background schedule, multi-machine sync, automatic approval, PR creation or publication of lessons to the website.

## 6. Proposed upgrades after the trial

1. **Measure before expanding.** Track turns with useful evidence, the number of duplicates, time awaiting approval and instances of useful reuse. Do not make the number of notes created a goal.
2. **Narrow the review loop.** Each week, or once 5 new notes exist, give the dream output and [DREAM.md](DREAM.md) to an agent that may read local data. Ask it to propose merge, keep, verify or remove, with a diff. This is a suggested cadence. No job runs in the background.
3. **Tie it to deployment changes.** Store permitted references: commit, version and manifest path. When a diff touches a related file, mark only that group for review. Distinguish desired state from actual observation.
4. **When sharing is needed.** Use a proposal with private details removed to open a PR limited by path. Run the secret check, link check, build and review by the owner of the area. Separate the right to write proposals from the right to publish. Keep GitOps and cluster access out of the lookup MCP.
