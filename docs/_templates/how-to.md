---
type: template
summary: "{One sentence: the task the page lets the reader finish}"
verified: ""
---

<!-- Target type: how-to. In the copy, set `type: how-to` and delete every comment. -->

# {Do the task, in sentence case}

{Lead, one to three sentences: what the task changes, who does it, and what the page leaves out.}

## Before you start

<!-- Optional. Access, tools and state. Each line is something the reader can check. -->

- {Condition, and the command that confirms it.}

## Steps

<!-- A numbered list. One action in each step. A command in a tagged fence, then what its output must show. -->

1. {Action.}

   ```bash
   {command}
   ```

2. {Action.}

## {Scenario}

<!-- Free slot, optional: a variant of the task. The first sentence says who does what. -->

{The steps that differ for this scenario.}

## Where it lives

<!-- Optional. The only place for links to files. A path may still appear as plain code in a step or a command. -->

| Object | File |
|---|---|
| {Object} | [`{file}`](repo:{name}/{path}) |

## Verify

<!-- The check that proves the goal, not only that a command returned. -->

```bash
{verification command}
```

## Roll back

<!-- Optional. How to return to the starting state, or one sentence that says it cannot be undone. -->

{Steps that undo the change.}

## Troubleshooting

<!-- Optional. One row for each failure the reader can see. -->

| Symptom | Fix |
|---|---|
| {Error text or behaviour} | {What to do, and why} |

## Related

- [{Explanation}]({link}): {why the steps are in this order}.
- [{Runbook}]({link}): {the alert for this component}.
