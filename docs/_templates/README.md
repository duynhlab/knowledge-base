---
type: template
---

# Page templates

Every page under `docs/` has one type, and each type has one template here. Pick the type from the reader's question, copy its template, set `type`, replace every `{placeholder}` and delete the comments.

[Docs conventions](../conventions.md) owns the rules: the sections of each type, the start of a page, the wording and the glossary. This folder holds only the files to copy.

| Reader's question | Type | Template |
|---|---|---|
| Why does it work this way? | `explanation` | [`explanation.md`](explanation.md) |
| How do I do this task? | `how-to` | [`how-to.md`](how-to.md) |
| What is the exact value or contract? | `reference` | [`reference.md`](reference.md) |
| Can you walk me to a first success? | `tutorial` | [`tutorial.md`](tutorial.md) |
| What does this service promise its callers? | `service-api` | [`service-api.md`](service-api.md) |
| How does this mechanism work inside? | `chapter` | [`postgresql-chapter.md`](postgresql-chapter.md), [`clickhouse-chapter.md`](clickhouse-chapter.md) |
| This alert fired. What now? | `runbook` | [`runbook.md`](runbook.md) |

A page that belongs to a series or an area uses that template, not the generic one. An ADR, an RFC and a research page start from the record templates under [decisions](../decisions/README.md).

## What every template shares

- Frontmatter with `type: template`, a `summary` placeholder and an empty `verified`.
- The H1, then a lead placeholder with no heading.
- The sections of the type, in order, each with a short comment for the author.
- Links to files only in "On this platform" (`explanation`, `chapter`) or "Where it lives" (the other types).
- Placeholders in braces.

A template may hold HTML comments. A published page holds none.

## Executable examples

A command that changes state is announced in the sentence before its fence. The sentence says what the command changes and where it is safe to run. A command that only reads needs no such sentence.

```markdown
The next command deletes the Kind cluster and its volumes. Run it only on a local machine.
```

A published page holds no HTML, so no comment marker classifies a fence.

## Before publishing

Run `npm run docs:check`. It checks the links, the fences, the frontmatter and the shape of the page.
