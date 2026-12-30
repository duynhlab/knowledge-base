# Knowledge Base release history

Releases appear newest first. See the [README](README.md) to run locally and the [roadmap](ROADMAP.md) to tell current features from plans.

## Unreleased

- The 78 runbooks of critical alerts are checked against homelab `d83c9651`, the service sources and the upstream versions that the platform pins: 75 carry that `verified` value. The largest corrections: `DROP TABLE` in `otel` deletes the table on every replica, `VACUUM FREEZE` is wrong near transaction ID wraparound, a fenced instance is down and not only read-only, cancelling a stuck order again does nothing, and the vmagent queue is lost with its pod. No step was rehearsed on a cluster.
- Old `/guides/` addresses reach their page through the general rule, so `_redirects` holds a third fewer rules. The build stops when the file passes the 2,000 static rules that Cloudflare reads.
- The seven new Security and AI pages are checked against the platform and their sources.
- The site holds the techniques only. Audits, the Kind gate, the k6 commands, the telemetry checklist, work tracking and the open questions moved to homelab (`docs/operations/`, `docs/audits/`). Their old addresses redirect there, and the page type `audit` is gone.
- The menu has no "For contributors" block. The writing conventions and the templates are linked from the start page of the docs.
- The Security module has two new chapters, OAuth 2.0 and OIDC, and TLS and certificates. Its chapters are named after the technology.
- A new module, AI for SRE & DevOps, covers assistant fundamentals, safe access, incident investigation and asking the docs. The two MCP pages moved into it from `docs/platform/`.
- Reliability is part of the Observability module. The SLO pages are in `docs/observability/slo/`, with chapters before Alerting, and Profiles is a chapter. The menu labels name the task or the technology. The k6 page explains the release gates, so it moved to CI/CD. Old addresses redirect.
- A module can link a page that another module owns with `links` in `knowledge/shelves.json`.
- The MCP pages drop Crush, which the platform no longer uses. VS Code, Cursor and Claude Desktop stay.
- Nine module overviews now teach through a concrete question and link to chapters, references and available labs. The PostgreSQL overview incorporates the reading path. Detailed inventories, release notes for operators and service contracts have dedicated reference pages. Earlier heading links still resolve through the module overview.
- The reader groups reference pages by task, separates chapter and lab progress, shows key neighbors on the local graph and keeps chapter metadata on one line where space permits. Seed fixtures belong in the homelab E2E documentation.
- The guides of services, workflows, CI/CD, platform, security, networking and reliability are checked against the platform at homelab `3bf76ae5`, and so are the rewritten hubs and extracted references of databases and observability: 94 guide pages carry that `verified` value. The largest corrections: the OpenBAO recovery key neither unseals the cluster nor opens an admin path by itself, the Kyverno pages follow the CEL policies and metric names of 1.20, payment reconciliation heals a missed capture on the platform, and `InventoryReserveHighLatency` and `KyvernoPolicyRuleErrors` cannot fire today.
- Runbooks for secrets, Kyverno, KEDA and Temporal, and ADR-024, ADR-025, ADR-064 and RFC-0008, are corrected where they repeated those errors. They were not checked line by line.
- The open questions pages list only what the repositories cannot settle: four domains keep rows, five have none. Each row names the test that would settle it.

- The guides of `docs/observability/` are checked against the platform at homelab `958176b6`: 43 pages, of which 27 carry a `verified` value. The largest corrections: the `slo` chart and `slo-alerts.yaml` emit the burn-rate alerts and Sloth only the recording rules, there are 24 SLOs with 48 alerts, a 6× burn pages, metrics are kept for 7 days so a 30-day budget covers 7 at most, streaming aggregation is not deployed, and the alert and metrics catalogs match the rules and the instruments. `open-questions` keeps the statements that need a live cluster, a source or a decision. The renamed anchors are in `knowledge/redirects.json`.
- The guides of `docs/databases/` are checked against the platform at homelab `958176b6`: 42 pages, of which 25 carry a `verified` value. The largest corrections: PostgreSQL role separation is deployed and not planned, the ClickHouse error-rate query matches the stored status, products are mutable and every protected write clears the cache, and Valkey sets no `maxmemory`, so it never evicts and its memory alerts cannot fire. `open-questions` keeps the statements that need a live cluster or a decision. The internals chapters were not part of the check.

## v0.6.0 · One standard for every page

By [@duynhne](https://github.com/duynhne).

Every page under `docs/` has a type and a fixed order of sections, and the address of a page is its file path. The release changes structure, not facts: a page with an empty `verified` has not been checked against the platform, and the doubts are listed in the `open-questions` page of each domain.

- The pages of `docs/observability/` follow the page standard. 4 pages are split out of them: `instrumentation/logging-pipeline`, `instrumentation/metrics-pipeline`, `metrics/victoriametrics-checks` and `profiling/investigate-profiles`. The domain gains an `open-questions` page with the doubts raised during the rewrite. No fact was checked: every rewritten page has `verified: ""`.
- Every page under `docs/` now follows the standard, so `knowledge/shape-baseline.json` is gone and `npm run docs:shape` tolerates nothing. `scripts/docs-shapecheck.py` loses `--update-baseline` and `--allow-growth`; `--baseline FILE` stays for a rule that is new.
- Links under `docs/` follow the moved observability headings, and the CDC rows of the alert catalog lead to the procedures in `cdc/operations`. The renamed anchors are in `knowledge/redirects.json`.

- The pages of `docs/databases/` follow the page standard: 42 pages leave `knowledge/shape-baseline.json`. 5 pages are split out of them: ClickHouse `grafana`, `playground` and `profiling-flame-graphs`; PostgreSQL `authorization-evidence` and `cdc/operations`. The domain gains an `open-questions` page with the doubts raised during the rewrite. No fact was checked: every rewritten page has `verified: ""`.
- Links under `docs/` follow the moved database headings, and links about a CDC procedure lead to `cdc/operations`. The renamed anchors are in `knowledge/redirects.json`. The PostgreSQL hub lists its monitoring and diagram pages. The test for a README without a type uses a constructed page, since `docs/databases/README.md` is now a hub.

- The 39 guide pages of seven domains follow the page standard and leave `knowledge/shape-baseline.json`. 12 pages are split out of them: networking `cert-manager-setup`, `envoy-gateway-operations` and `tls-hops`; platform `flux-waves`, `seed-data`, `add-a-service`, `roll-out-a-service-image` and `mcp-servers-connect`; reliability `slo/service-slos`; security `openbao-deployment`; services `pkg-releases`; workflows `worker-autoscaling-operations`. Each domain (networking, workflows, platform, security, CI/CD, reliability, services) gains an `open-questions` page with the doubts raised during the rewrite. No fact was checked: every page has `verified: ""`.
- Links under `docs/` follow the moved headings, and the glossary names Flux waves as the owner of **wave**. The renamed anchors are in `knowledge/redirects.json`. The map holds anchors of one page only, so a heading that moved to another page leads to the section of the old page that links the new one. The domain hubs list every page of their folder, and the sidebar order names the new pages.

- Runbooks and design records pass the shape check with no baseline entry: 88 pages leave `knowledge/shape-baseline.json`. The edits are mechanical: a `type` on 45 pages, 87 headings without a number, an emoji, a dash clause or Title Case, 19 hand-written tables of contents removed, 9 metadata tables moved to the frontmatter or kept as plain tables, and 8 HTML comments removed or said in prose. No step of a runbook and no sentence of a record is reworded.
- A new page type, `annex`, is a page beside one RFC that records its work (tracking list, delivery plan, rollback record, drill record). It carries `owning_rfc`. The types `adr` and `rfc` are normative: a design record may use `MUST`, `SHOULD` and `MAY`.
- 14 one-off frontmatter keys on runbooks and records are now a sentence in the page, and `related_adrs` on ADR-025 is the declared `related_adr`. The 85 anchors that changed with a heading are in `knowledge/redirects.json`, and 33 links under `docs/` point at the new anchors.
- Search adds its runbook weight only to an alert runbook, a page named for its alert. A procedure on the runbook shelf now carries `type: runbook` and ranks as a guide does, as it did before it had a type.

- Frontmatter keys are declared: `knowledge/page-types.json` lists the keys of every page and the extra keys of each type, and the shape check has a `key` rule. The guide types carry no chapter keys and no `page_type`; the two chapter templates lose `page_type`. Pages that still carry an undeclared key are in the baseline.
- "Where it lives" is an optional fixed section of `how-to`, `reference` and `tutorial`, and "Why it exists" of `explanation`. Links to files sit only in "On this platform" or "Where it lives"; a path may still be plain code in a step.
- A `reference` page may opt in to `MUST`, `SHOULD` and `MAY` with `normative: true` in its frontmatter (`"normative": "page"` on the type). The CI/CD standard does, and leaves the baseline for that rule.
- Links to official product documentation go in "Related" under an H3 "External references".
- `npm run docs:check` has a `verified` rule: a page whose body changed against the merge base while its non-empty `verified` value stayed is reported.
- A command that changes state is announced in the sentence before its fence. The `example-policy` HTML comment is gone from the template index.
- The conventions page is in the Guides sidebar, above the domains, and its breadcrumb reads Guides / Docs conventions. Any guide directly under `docs/` is listed the same way.

- Service contracts and internals chapters follow the page standard: 12 contracts and 26 chapters share one section list each in `knowledge/page-types.json` ("Known gaps" is Limits, "Code map" is Where it lives, "How homelab uses it" is On this platform, "Related documentation" and "References" are one Related section). Every contract ends with a Revision history.
- Every link from a page into the platform repository is written `repo:homelab/<path>` (461 links in 193 pages).

- A page standard: every page has a `type`, and each type has a fixed order of sections, in `knowledge/page-types.json`. `docs/conventions.md` is the written standard, with the writing rules and a glossary of the platform's terms. The four generic templates in `docs/_templates/` are rewritten to the new sections and lose the frontmatter keys that nothing read.
- A page links a file in another repository with a `repo:<name>/<path>` link target. `knowledge/repos.json` lists the repositories, and the site turns the link into the repository's address. A relative link that leaves `docs/` is no longer the way.
- The `verified` frontmatter key records the date and the commit at which a page was checked against the platform. It is empty after a rewrite, and the site shows which pages are not yet checked.
- `npm run docs:check` runs a shape check, `scripts/docs-shapecheck.py`, against `knowledge/page-types.json`. Pages written before the standard are listed in `knowledge/shape-baseline.json`, which only shrinks.

- RFC-0035 research: an application event bus on Apache Kafka, with RabbitMQ compared throughout (`docs/decisions/rfc/RFC-0035/research.md`). Status `researching`; nothing is deployed. Five Draw.io views sit beside it in `RFC-0035/diagrams/` until the RFC is accepted. Moved from the platform repository's pull request 1708, where the six review rounds remain.
- `docs/services/api/notification.md` records the delivery key that order's workflows send, the replay on a repeated key, and the refund notice.

- **Breaking:** a guide topic is a domain, and a domain with more than one technology holds one folder each. `databases/` holds `postgresql/`, `clickhouse/` and `valkey/` (was `postgresql/`, `clickhouse/`, `caching/`). `networking/` is new and holds Envoy Gateway, NetworkPolicies, cert-manager and GKE DNS with their diagrams. Kyverno and Keycloak moved from `platform/` to `security/`. Every earlier address, under `/guides/` or `/docs/`, redirects straight to the page.
- A new technology is a folder under its domain and one line in `knowledge/shelves.json` (`parts`). A folder under a domain that the file does not name stops the build.
- The sidebar opens a domain to its technologies; the breadcrumb reads Guides / Databases / PostgreSQL / Internals. Docs server: `search_docs` takes `part` (`postgresql`) beside `topic` (`databases`).

- **Breaking:** the docs are filed by reader, not by history. Ten topic folders hold the guides (`platform`, `ci-cd`, `services`, `workflows`, `postgresql`, `clickhouse`, `caching`, `observability`, `reliability`, `security`), `runbooks/<component>/` holds every alert runbook and procedure, and `decisions/adr|rfc/` holds the records. 557 pages changed path.
- **Breaking:** a page's address is its file path: `/docs/<path>/` replaces `/guides/<path>/`. Every old address redirects, from `knowledge/redirects.json`.
- The sidebar shows the shelf in view as one tree; the Modules and Reference tabs are gone. `knowledge/shelves.json` replaces `knowledge/modules.json`, and `scripts/lib/place.mjs` is the one place that says where a page belongs. A folder without a topic stops the build.
- Docs server: `read_doc` and `related_docs` open a page by alert name, record number (`ADR-089`), path, site address or old path. `search_docs` filters by `shelf` and `topic` (`domain` is removed). `list_docs` lists a folder.
- Removed: the Kong gateway page, the five Zalando operator pages, the legacy dashboard reference, and the archived Jaeger, Tempo and auth-service API pages. Decision records keep the history. New landing pages: `workflows/` and `reliability/`.

## v0.5.0 · Final: the docs live here

By [@duynhne](https://github.com/duynhne).

The beta ends. Homelab deleted its `docs/` on 2026-12-24; pages are edited in this repository and read on the site. The sections below, down to the first v0.5.0 heading, are the same release in the order it was built.

- The docs skills and the research agent left this repository for the duynhlab plugin; `.claude/settings.json` enables it here. The `diagrams` job checks the plugin repository out. `npm run docs:events:refresh` replaces homelab's `make semconv-catalog-refresh`. Homelab deleted its `docs/` (homelab 1736), so links from pages to the skills point at the plugin repository.
- Docs are edited here. `npm run sync` and `knowledge/source.json` are gone: the build reads the docs revision from this repository's own commit, and `/version.json`, the footer and every MCP answer name it. Links that leave `docs/` go to the repository in `knowledge/platform.json` (homelab, `main`). `npm run doctor` says whether the index matches the checkout.
- The docs authoring tools moved here from homelab for the cutover: the `homelab-docs`, `homelab-proposals` and `homelab-drawio` skills and the `proposals-researcher` agent (under `.claude/`), and the checks (`docs-check`, link, status, alert expression, event catalog, alert-catalog count, and their fixtures). CI runs them in two new jobs, `docs` and `diagrams`. The checks read manifests and alert rules from a homelab checkout beside this one, or from `HOMELAB`.
- The docs snapshot is now taken from homelab `main` (`9d3398c5`), after the frontmatter work merged there. The files are the same as before, by fingerprint; only the recorded commit and branch change.
- Codex is no longer a condition of the beta exit; its gaps are recorded as debt in issue 53.
- The cutover plan keeps a `backup/docs-before-cutover` branch in homelab at the commit before `docs/` is deleted.
- The cutover plan is one step: the homelab pull request that repoints the links also deletes `docs/` there, so the two copies never exist side by side.
- Setup registers nothing for a worktree whose branch does not enable the plugin yet when its main checkout does: the two share one local entry, so the worktree's registration gave the main checkout a second server.
- Where a project enables the duynhlab plugin, the plugin carries the MCP server and setup registers nothing for Claude Code: it removes the entry it registered before and writes the hooks. `npm run doctor` checks the plugin's server there. Before, one local-scope entry served a repository and all its worktrees, so the last worktree set up decided which docs every one of them read.
- `--here` makes the MCP server take its project and its docs from the directory the client started in (`CLAUDE_PROJECT_DIR`), so one configuration serves a checkout and every worktree of it.
- A working-tree index no longer needs the pages the site's chapter order names. Three of four connected checkouts were on branches without one of them, so `--docs` fell back to the snapshot there.
- The README has a Usage section: reading the site, asking an agent, keeping lessons between sessions, and keeping the copy current.

## v0.5.0-beta.2

By [@duynhne](https://github.com/duynhne).

- A guide page ships its article once. The article is no longer repeated inside the data the page hydrates from: the setup guide went from 174 KB to 98 KB, and inline script from 46% of the page to 5%. The browser reads the article back from the page it loaded.
- The site publishes `/version.json` with the docs commit and branch and the knowledge-base commit it was built from, and shows the docs commit in the footer.
- The entry chunk every page downloads no longer carries page summaries and metric names: 794 KB (184 KB gzip), down from 870 KB (208 KB gzip). Search and the graph panel load them on first use. A test holds the gzip size under 195 KB.
- The learning store counts tickets per day by how they ended: opened, closed empty, closed with lessons, reminded. It keeps numbers only. `npm run doctor` prints the last seven days, which is the data for deciding when the hook should ask.
- `npm run setup` registers the server for Claude Code with `claude mcp add --scope local` and `node` from `PATH`. It no longer writes machine paths into the project's shared `.mcp.json`, and removes the entry an older setup left there. A checkout with `docs/` is registered with `--docs`. `npm run disconnect` removes the registration; `npm run doctor` checks it and warns when `.codex/` is not ignored.
- Every MCP answer names where it was read from: the commit, its branch, and whether that was the synced snapshot or a working tree. The server's instructions say the same.
- `--docs <path>` makes the MCP server index a checkout's `docs/` as they are on disk, so a session answers from the branch it works on. The index lives in the user's data folder, never in this repository; when those docs do not index, the snapshot answers and the instructions say why. `npm run doctor` warns when the snapshot is not an ancestor of the project's HEAD.
- Dependabot proposes npm and GitHub Actions updates weekly. Minor and patch updates are grouped (TanStack, MCP, React, build tools); a major version gets its own pull request.
- `search_docs` and `related_docs` declare an output schema and return structured content beside the JSON text. A hit's `section` field, which held the page's area, is now `area`; `matchedSection` is unchanged.
- A GitHub alert (`> [!WARNING]`) renders as a callout instead of a quote that shows its marker. A test now holds every section id that `read_doc` accepts to an anchor on the page (8,135 sections).
- The MCP server speaks the 2026-07-28 protocol as well as the 2025 handshake. It is served through `serveStdio`, which picks the protocol from the client's opening message; a `server/discover` request used to answer "Method not found".
- Diagrams follow the site's theme toggle instead of the operating system's. Mermaid is rendered with its `auto` theme and the dark palette is keyed to `:root[data-dark='true']`; Draw.io images get their `color-scheme` from the site. The build stops if Mermaid changes how it writes that palette.
- A Draw.io image is a diagram figure with the same "Zoom diagram" dialog as Mermaid. It opens at the image's own size, so labels are legible, and "Open SVG" keeps the raw file one click away.
- An unknown path on the hosted site shows a "Page not found" page with links to the guides and home. It used to answer 404 with an empty body, so the browser showed its own error. The build now emits `404.html`, and `cloudflare.config.ts` sets `notFoundHandling: '404-page'` for the deploy; `cf` 1.4.0 is a dev dependency so the configuration loads.
- The MCP server runs on the TypeScript SDK v2 (`@modelcontextprotocol/server` and `/client` 2.6.0, moved with the official codemod); nothing imports `@modelcontextprotocol/sdk`. It sends `instructions` naming what the snapshot covers and its commit, every tool has a title and annotations (read tools read-only and closed-world, `finish_task` idempotent), the `type` filter lists the types the snapshot holds, an `offset` past the end is an error with the page length, and `kb://guides` is one line per area instead of every page. Restart the client after pulling.
- Search scores sections and matches whole words. A query word in a heading outranks one in body text, a page takes its best section, and a hub's description of a page it links can lift that page but never supply a missing word. `tempo` no longer finds `temporal`. A fixed eval of 13 task queries (`scripts/search.test.mjs`) asserts the expected page in the top 3 through MCP and through the site's index: 13 of 13, from 9. The search index loaded on first use grows from 3.0 to 4.3 MB because it keeps words per section with counts.
- `search_docs` names the best section as `matchedSection` (`id`, `title`), which `read_doc` accepts; `section` is always the page's area, never both.
- The repository's own pages are rewritten around what a reader wants to do: `README.md` routes, `guide/mcp.md` states the tools as they are today, and `guide/learning.md` holds the hooks, setup and flows that `START-HERE.md` and `roadmap/automation.md` each told in part. Removed: `START-HERE.md`, `AI-learning.md` (the v0.2 study), `roadmap/MCP.md`, `roadmap/modules.md`, `roadmap/backlog.csv`, two mockup images and the unused `scripts/config-example.mjs`. The beta plan lives in issue 20, not in a second list here.
- One reading of a page feeds the site, search, the graph, llms.txt and MCP (`scripts/meta.mjs`). Type, status and severity are kept as written and apart from the labels derived from them. A status is one value from the set of its type, the sets homelab's `scripts/docs-statuscheck.py` enforces, so `inactive` is never `active` and a page without one is unknown, not active. The index stops on a status outside the set.
- A superseded, withdrawn or archived page links what replaced it: `superseded_by` is read as Markdown links, several when the content was split, and `related_docs` returns them as `replacements`. `replaced_by` is no longer read.
- Search is ranked by one rule on the site and in MCP (`src/search.ts`): an exact alert or page name first, then title, metric, summary and text, ranked before the list is cut. Archived, superseded and withdrawn pages and templates are left out unless History is ticked or a status is asked for.
- The search box is driven by the keyboard: Up, Down, Enter and Esc, with the highlighted row announced to assistive technology and Enter ignored while an input method is composing. Results show type, severity and status, mark the matched words, and filter by type, area, severity and status.
- A runbook that covers a warning and a critical rule is found under either severity; a runbook without a severity gets none.
- `read_doc` cites its source: file, anchor, page status, the homelab revision and a fingerprint of the synced content. `search_docs` filters by `domain`, `severity` and `status`.
- A summary falls back from `summary` to the first sentence of Meaning, the older `meaning` key, "Meaning and impact", then the first paragraph, skipping code and tables. The generated event catalog has a title and a label of its own.
- The graph keeps its view in the address: page, 2D or 3D, hops, area and the hub filter survive a reload, Back and Forward. At two hops, Skip hubs stops walking through the most linked catalogs and audits and says how many pages it left out. A link to a page that is not in the index says so.
- `knowledge/redirects.json` records headings that were renamed and pages that moved: the site and `read_doc` still answer to the old anchor, and a moved page gets a redirect rule.
- `npm run sync` copies the checkout as it is on disk, new files included, and records a fingerprint of the content and whether the commit is uncommitted or not yet on a remote.
- llms.txt links are absolute to the origin in `knowledge/site.json` (or `SITE_URL`) and list no empty group. The published `_headers` sets UTF-8 for llms.txt and for Markdown under `/raw/`, leaving images there with their own type.
- Knowledge and Timeline are linked only by the local dev server, where their data lives. The home page links to Browse guides.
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
