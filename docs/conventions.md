---
type: reference
summary: "The conventions page states the shape, the wording and the terms that every documentation page follows."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Docs conventions

This page is the written standard for every page under `docs/`: its type, its sections, its wording and its terms. It is for anyone who writes or reviews a page. It does not teach a topic, and it does not repeat the steps of the writing skills.

## Page types

Every page serves one reader question ([ADR-083](decisions/adr/ADR-083-documentation-steward/README.md)). The `type` in the frontmatter names that question and fixes the sections. The shapes are data in `knowledge/page-types.json`. This table describes that file.

Sections in parentheses are optional. "Free" is the one place where a page adds sections of its own.

| Type | Reader's question | Sections in order | Template |
|---|---|---|---|
| `explanation` | Why does it work this way? | (Why it exists), How it works, (free), On this platform, (Limits), (Alternatives), Related | [explanation.md](_templates/explanation.md) |
| `how-to` | How do I do this task? | (Before you start), Steps, (free), (Where it lives), Verify, (Roll back), (Troubleshooting), Related | [how-to.md](_templates/how-to.md) |
| `reference` | What is the exact value or contract? | (Conventions), free, (Where it lives), (Limits), Related | [reference.md](_templates/reference.md) |
| `tutorial` | Can you walk me to a first success? | Before you start, Steps, (free), (Where it lives), Check your work, (Clean up), Next steps | [tutorial.md](_templates/tutorial.md) |

What belongs in each section:

| Type | Fixed sections | Free slot |
|---|---|---|
| `explanation` | "Why it exists" states the problem that the mechanism solves. "How it works" gives the mechanism in causal order and stays true if a repository is reorganised. "On this platform" lists the deployed objects and their files. "Limits" is a two-column table. "Alternatives" names what was not chosen and links the record. "Related" links the pages to read next. | Sections named for parts of the mechanism, such as failure behaviour or trade-offs. |
| `how-to` | "Before you start" lists access, tools and state, each line checkable. "Steps" is a numbered list with one action per step. "Where it lives" lists the objects and their files. "Verify" proves the goal with a command and its output. "Roll back" returns to the starting state. "Troubleshooting" is a table of symptom and fix. | Variants of the task, each under a heading that names the scenario. |
| `reference` | "Conventions" explains the columns, the units and the status words used on this page. "Where it lives" lists the objects and their files. "Limits" is a two-column table. | Required. One section for each group of rows, with the same columns in every row. |
| `tutorial` | "Before you start" lists what must be in place. "Steps" walks to one result, with the output to expect after each step. "Where it lives" lists the objects and their files. "Check your work" shows the result from a second angle. "Clean up" undoes the changes. "Next steps" links one or two pages. | Short background that a step needs, under a heading that names it. |

The other types keep the shape that their own template or skill defines:

| Type | Shape |
|---|---|
| `service-api` | Why it exists, Architecture, topic sections, HTTP API, gRPC API, Data model, Temporal participation, Business rules, Callers and dependencies, Operations, Where it lives, Limits, Related, Revision history. Related and Revision history are required. Template: [service-api.md](_templates/service-api.md). |
| `chapter` | Questions this chapter answers, Mental model, How it works, On this platform, Observe it, Failure modes and trade-offs, Misconceptions and challenge questions, Teach-back checklist, Related. Templates: [postgresql-chapter.md](_templates/postgresql-chapter.md), [clickhouse-chapter.md](_templates/clickhouse-chapter.md). |
| `runbook` | The sections in [runbook.md](_templates/runbook.md). |
| `adr`, `rfc`, `research` | The record templates under [decisions](decisions/README.md), written with the `homelab-proposals` skill. |
| `annex` | A page that sits beside one RFC and records its work: a tracking list, a delivery plan, a rollback record or a drill record. It has no fixed sections, and `owning_rfc` links the RFC. |
| `hub` | A folder `README.md`: one line for each page it lists. |
| `diagrams` | The diagram index that the `homelab-drawio` skill writes. |
| `audit` | The row tables of the audit runbook that it executes. |

## Start of a page

A page opens with these three things, in this order. A type that sets `lead: false` in `knowledge/page-types.json`, such as `runbook` or `adr`, opens the way its own template does.

| Part | Rule |
|---|---|
| Frontmatter | `type` and `summary`, then the keys that the type declares. `summary` is one sentence that says what the page lets the reader do. One `key: value` on each line. |
| H1 | One title in sentence case. No dash clause. |
| Lead | One to three sentences with no heading. They say what the page is, who it is for and what it leaves out. |

Do not write a metadata table in the body. Do not write a table of contents. The site builds one from the headings.

## Frontmatter keys

A page carries only the keys that `knowledge/page-types.json` declares: the keys of every page, and the keys of its type.

| Pages | Keys |
|---|---|
| Every page | `type`, `summary`, `verified`, `status`, `status_note`, `superseded_by` |
| `chapter` | `audience`, `audience_note`, `prerequisites`, `deployment_status`, `deployment_status_note`, `platform_scope`, `evidence_context`, `this_page_owns`, `not_this_page` |
| `reference` | `normative` |
| `runbook`, `adr`, `rfc`, `research` | The keys that the template of the type carries. The file holds the full list. |
| `annex` | `owning_rfc` |
| `explanation`, `how-to`, `tutorial`, `service-api`, `hub`, `diagrams`, `audit` | None |
| `template` | Any key that a type declares |

A fact that has no key goes in the lead or in a section.

## Writing rules

| Subject | Rule |
|---|---|
| Headings | Sentence case. No number, no emoji, no dash clause. |
| Sentences | Plain and declarative. One idea in each sentence. |
| Terms | Define a term once, in bold at its definition. Use it unchanged after that. The [glossary](#glossary) owns the terms that many pages share. |
| Lookup data | A table, with the same columns in every row. |
| Limits | A two-column table: Item and Limit. |
| Advice | Prose, not a table and not a list of fragments. |
| Notes | One form only: a paragraph that starts with `**Note:**`. |
| HTML | None. |
| Images | Markdown only: the image linked to itself, then a `Source:` line. |
| Code | Every fence has a language tag. A reader can paste every command. |
| Examples | Under a heading that names the scenario. The first sentence says who does what. |
| Commands that change state | The sentence before the fence says what the command changes and where it is safe to run. |
| External links | Official product documentation goes in "Related", under an H3 "External references". The links to pages then sit above it, under an H3 "On this site". |

**Note:** A template may hold HTML comments for the author. A published page holds none.

The image form, as the diagram pages use it:

```markdown
[![What the diagram shows](diagrams/request-path.svg)](diagrams/request-path.svg)
Source: [`request-path.drawio`](diagrams/request-path.drawio)
```

## Platform independence

A page describes the platform, not the layout of a repository.

| Subject | Rule |
|---|---|
| Naming | Write "the platform". Name a repository only when the sentence is about that repository. |
| Links to files | Only in one section: "On this platform" on an `explanation` or a `chapter`, "Where it lives" on the other types. The section is a table with the columns Object and File. |
| Link form | A `repo:` link. The site turns it into the address of the repository. A relative link that leaves `docs/` is not used. |
| Paths in text | A path may appear as plain inline code in a step or a command. The rule confines links, not text. |
| "How it works" | It must stay true if the repository is reorganised. |
| Work items | Issue links and work items do not go in the body. |

A `repo:` link names a repository from `knowledge/repos.json` and a path inside it:

```markdown
| Object | File |
|---|---|
| Cart service inputs | [`cart.yaml`](repo:homelab/kubernetes/apps/services/cart.yaml) |
```

## Verified marker

The `verified` key in the frontmatter records the last check of a page against the platform.

| Value | Meaning |
|---|---|
| `""` | Nobody has checked the page since it was rewritten. |
| `"YYYY-MM-DD <repo>@<short sha>"` | Someone checked every claim against that commit on that date. |

The site shows which pages are not yet checked.

An edit makes the value stale. When the body of a page changes, check the page again and write the new value, or set `verified: ""`. `npm run docs:check` reports a changed page that keeps its old value.

## Normative words and revision history

The words `MUST`, `SHOULD` and `MAY` appear only where `knowledge/page-types.json` allows them.

| `normative` of the type | Pages that use the words |
|---|---|
| `true` | Every page of the type. Today: `service-api`, `adr` and `rfc`. A design record states requirements in these words. |
| `"page"` | A page that sets `normative: true` in its frontmatter. Today: `reference`. |
| Not set | None |

A "Revision history" section appears only on a type that sets `revisions`. Today `service-api` sets it.

The revision history is a table with the columns Date, Revision and Changes. Dates are ISO dates and the newest row is first.

## Glossary

Each term has one meaning in these docs. The owner page holds the detail.

| Term | Meaning | Owner |
|---|---|---|
| **wave** | One Flux Kustomization in the dependency chain of a cluster. `dependsOn` sets the order. | [Flux waves](platform/flux-waves.md) |
| **gate** | An end-to-end audit that a release candidate must pass before the release is tagged. The Compose gate proves the application contract. The Kind gate proves delivery. | [Kind end-to-end audit](reliability/kind-e2e-audit.md) |
| **pin** | The image tag that a platform manifest sets for a service. A pin pull request changes it. | [Branching and release](ci-cd/branching-and-release.md) |
| **release train** | One coordinated release in which a shared package, then the services, then the dashboards change, with no migration period. | [ADR-072](decisions/adr/ADR-072-telemetry-clean-cutover/README.md) |
| **local-stack** | The Docker Compose stack that runs the services end to end without Kubernetes. | This page |
| **Kind** | The local Kubernetes cluster that `make up` creates and Flux delivers to. | [Platform setup](platform/setup.md) |
| **tier** | The namespace label `platform.duynhlab.dev/tier`. The value `app` marks an application namespace, which receives a generated deny-all-ingress policy. | [Policy catalog](security/policy-catalog.md) |
| **service domain** | The label `platform.duynhlab.dev/domain` on a service: identity, catalog, checkout, fulfillment, comms or analytics. | [Application delivery](platform/application-delivery.md) |
| **record** | An ADR or an RFC. An ADR records one durable decision. An RFC proposes a design change. | [Decisions](decisions/README.md) |
| **runbook** | The page for one alert name. The alert links it in its `runbook_url` annotation. | [Runbooks](runbooks/README.md) |
| **shelf** | One of the three groups of pages: guides, runbooks and decisions. | This page |
| **domain** | A top-level folder of guides, such as `databases/` or `networking/`. | This page |
| **part** | The folder of one technology inside a domain that holds several, such as `databases/postgresql/`. | This page |

`knowledge/shelves.json` lists every shelf, domain and part.

## Extending the standard

| To add | Change |
|---|---|
| A page type | One entry in `knowledge/page-types.json` and one template in `docs/_templates/`. |
| A frontmatter key | One name in the `keys` list of its type in `knowledge/page-types.json`. |
| A repository for `repo:` links | One entry in `knowledge/repos.json`. |

Nothing else changes. The check and the site read the two files.

## Enforcement

`npm run docs:check` runs the shape check, `scripts/docs-shapecheck.py`, on the pages that a change touches. The `verified` rule is the one rule in this table that the shape check does not own.

| Rule | It finds |
|---|---|
| `type` | A missing or unknown `type`. |
| `key` | A frontmatter key that the type does not declare. |
| `section` | A fixed section that is missing, misnamed or out of order. |
| `lead` | No lead paragraph after the H1, on a type that needs one. |
| `heading` | A heading with a number, an emoji, a dash clause or Title Case. |
| `html` | Raw HTML. |
| `metatable` | A metadata table in the body. |
| `toc` | A table of contents written by hand. |
| `callout` | A note in any form other than `**Note:**`. |
| `normative` | `MUST`, `SHOULD` or `MAY` on a page that is not normative. |
| `outlink` | A relative link that leaves `docs/`. |
| `verified` | A page whose body changed and whose `verified` value did not. |

Every page follows the standard. No page is exempt, and a finding fails the check.

## Limits

| Item | Limit |
|---|---|
| Lead | 1 to 3 sentences |
| `summary` | 1 sentence |
| Types for one page | 1 |
| Free slots for one type | 1 |
| Generic template | About 70 lines |

## Related

- [Page templates](_templates/README.md): the file to copy for each type.
- [ADR-083](decisions/adr/ADR-083-documentation-steward/README.md): the decision that every page serves one reader question.
- [Docs index](README.md): where each domain starts.
