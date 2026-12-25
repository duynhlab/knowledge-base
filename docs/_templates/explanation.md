---
type: template
summary: "{One sentence: what the page lets the reader explain or decide}"
verified: ""
---

<!-- Target type: explanation. In the copy, set `type: explanation` and delete every comment. -->

# {Mechanism in sentence case}

{Lead, one to three sentences: what the page explains, who it is for, and what it leaves out.}

## Why it exists

<!-- Optional. The problem the mechanism solves, and what breaks without it. -->

{The need, in two or three sentences.}

## How it works

<!-- The mechanism in causal order: what always holds, then what happens at each step.
     No links to files. The text must stay true if a repository is reorganised. -->

{Walk through the mechanism. Define each **term** once, in bold.}

```mermaid
flowchart LR
    A["{step}"] -->|"{what flows}"| B["{step}"]
```

## {Part of the mechanism}

<!-- Free slot, optional: sections named for parts of the mechanism, such as failure behaviour. -->

{Text, or a table when the reader looks something up.}

## On this platform

<!-- The deployed objects and the files that define them. One row for each object.
     The only place for links to files. -->

| Object | File |
|---|---|
| {Object and its deployed value} | [`{file}`](repo:{name}/{path}) |

## Limits

<!-- Optional. Hard numbers only. -->

| Item | Limit |
|---|---|
| {Item} | {Limit} |

## Alternatives

<!-- Optional. What was not chosen, in one or two sentences each, with the record that decided it. -->

{Alternative, why it lost, and a link to [{ADR-NNN}]({link}).}

## Related

<!-- Pages to read next. Say what each adds. -->

- [{How-to}]({link}): {the task that uses this mechanism}.
- [{Reference}]({link}): {the exact values}.
