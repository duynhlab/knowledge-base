---
type: how-to
summary: "Use an assistant during an incident to gather and check evidence, while a person keeps the commands and the decisions."
verified: "2026-12-30 homelab@875ee8b0"
---

# Investigate an incident with an assistant

This page shows how an on-call engineer uses an assistant from the first alert to the draft of a postmortem. The assistant finds, drafts and summarises. You run the commands, check the claims and decide. It leaves out how to give an agent access to a system, which is in [Safe access](safe-access.md).

## Before you start

- You have the alert: its name, its labels and its start time.
- You can open Grafana and read the cluster yourself. The assistant does not replace that access.
- You know which data you may send to the assistant. If you are not sure, paste no logs.
- You know what the assistant can reach. The four MCP servers of the platform have been switched off since 2026-08-21, so today they show it nothing. Unless it has another tool, such as a shell with cluster access, it sees only what you paste.
- One person leads the incident. If several people work on it, one of them runs the changes and the others do not.

## Steps

1. Start a new conversation and give it the facts. Use the [triage prompt](#triage). Paste the alert labels and the start time as they are, without your theory. A theory in the first message tends to come back as a conclusion.

2. Give it the runbook. Paste the page, or let the assistant read it through [a documentation server](query-the-docs.md). Without the runbook it answers from general knowledge.

3. Ask for hypotheses with tests, not for the cause. Each hypothesis needs a query or a read-only command, the result that supports it and the result that rules it out.

4. Run the first check yourself. Read the query before you run it: the metric name, the labels, the time range. Start with the check that separates the most hypotheses.

5. Paste the raw result, with the query and the time. Remove tokens, email addresses and customer data first. Do not paste your reading of the result.

6. Check each claim against its source. For every sentence that you plan to act on, find the line, the query or the page section behind it. If there is none, treat the sentence as a guess.

7. Repeat steps 3 to 6 until one hypothesis has evidence for it and the others have evidence against them. If two rounds bring nothing new, stop and call a person who knows the component.

8. Decide on the change yourself. Ask the assistant for the risk, the way back and the check that will prove success. Then run the command, or merge the pull request, with your own account.

9. Write the timeline as you go. After each action, give the assistant the time, the action and the result, and ask it to add one line. Notes from memory a day later are worse.

10. Prove the recovery with the check in the runbook. An alert that stopped firing is not enough: a rule also goes quiet when its metric disappears.

## Reusable prompts

Each prompt asks for sources and allows "I do not know". Replace the parts in braces.

### Triage

```text
You help me investigate an incident. You cannot run anything. I run the commands.

Alert: {name}
Labels: {labels}
Firing since: {time and time zone}
Environment: {cluster or namespace}
Recent changes that I know of: {list, or "none known"}

Rules:
- Mark every statement as OBSERVED (it is in what I pasted), DOCUMENTED (name the
  page and section) or ASSUMED.
- Do not name a root cause yet.
- If you need data, ask for one query or one read-only command at a time and say
  what each possible result would mean.

First, list what we know, what we do not know, and up to four hypotheses. For each
one, give the check that would rule it out. Put the cheapest check first.
```

### Read a runbook

```text
Here is the runbook for {alert}, revision {revision}.

1. In three sentences: what does the alert detect, and what does it not detect?
2. List the diagnosis steps in order. Mark each one READ-ONLY or CHANGES STATE.
3. Which step tells the possible causes apart, and how?
4. What does the runbook say not to do?

Quote the sentence behind each answer. If the runbook does not say it, write "not in
the runbook".
```

### Write a query

```text
Write one {PromQL | LogsQL | LogQL} query.

Question: {what I want to know, in one sentence}
Data source: {VictoriaMetrics | VictoriaLogs | Loki}
Metric or stream names that exist: {paste a list from the data source}
Labels that exist: {paste}
Time range: {range}

Explain each part in one line. Say what an empty result would mean. Then give me a
simpler query that proves the metric or the stream has data. Do not use a name that
is not in my list. Ask me for it instead.
```

The list of names is the important part. Most wrong queries fail on a metric or a label that does not exist. On this platform there is a second trap: application records carry `severity_text` in capitals, and other pods carry `level`, if their log line is JSON with that field. The [LogsQL guide](../observability/logging/logsql-guide.md#know-your-streams) explains the two paths. VictoriaLogs uses LogsQL, and Loki uses LogQL. Name the store, because the two are easy to mix up.

### Draft a postmortem

```text
Draft a blameless postmortem from the timeline and evidence below.

Sections: summary, impact, timeline, contributing causes, what went well, what went
badly, actions.

Rules:
- Use only the material below. Where something is missing, write "TO CONFIRM".
- Put the evidence next to each cause: a query, a log line or a change.
- Name roles and systems, not people.
- Separate what triggered the incident from what let it grow.
- Give each action an owner field and a way to check that it is done.

{timeline}
{evidence}
```

The draft saves typing. The thinking stays with the people who were there: they decide what the causes were and which actions are worth doing.

## Worked example with a scaler alert

An on-call engineer receives `KedaScalerErrors` for a worker in the `order` namespace. The alert, its query and the causes below come from the platform's [runbook](../runbooks/keda/KedaScalerErrors.md). The backlog query comes from the runbook for [TemporalTaskQueueBacklogGrowing](../runbooks/temporal/TemporalTaskQueueBacklogGrowing.md). The dialogue is invented, to show the method. It is not a record of an incident.

### Know what the alert says

KEDA sizes the Temporal workers from the backlog of a task queue. The alert fires when reads of that backlog have kept failing for five minutes. It does not mean that every read failed. While the reads fail, that worker version keeps its last number of replicas.

A careless summary would be "the order queue is growing". The alert does not say that. It says that KEDA has trouble reading the queue. Growth is a separate question with a separate metric.

### Ask for tests

The engineer sends the triage prompt with the labels and the runbook. A useful answer has this form:

| Hypothesis | Check | Ruled out when |
|---|---|---|
| The Temporal frontend cannot be reached | Does every scaler fail, or only one? | Only one scaler fails |
| One worker version is unknown to the server | Read the condition text on that `ScaledObject` | The text names another error |
| The trigger metadata is wrong | Read the metadata of the trigger | Name, build id and namespace are all filled in, and the build id belongs to that version |
| The frontend refuses calls because of a rate limit | Look for "resource exhausted" in the operator log | The text is absent |

The first check separates one group from the rest, so it goes first.

### Run the checks

The engineer runs this query in Grafana. It shows each failing scaler:

```promql
sum by (exported_namespace, scaledObject, scaler) (rate(keda_scaler_detail_errors_total[5m])) > 0
```

A second query answers the question about growth. It reads the server's own count and does not depend on KEDA:

```promql
sum by (taskqueue, task_type, worker_version) (approximate_backlog_count{job=~".*temporal.*"})
```

A third one reads the newest matching lines of the operator's log in VictoriaLogs. `i()` ignores upper and lower case:

```logsql
_stream:{namespace="keda"} _time:30m (i(temporal*) OR i(error)) | first 50 by (_time desc)
```

The last check reads the object that failed. Set `SO` to the `scaledObject` label of the alert. The command changes nothing:

```bash
SO="${SO:?set SO to the scaledObject label of the alert}"
kubectl -n order describe scaledobject "$SO"
```

### Check the reading

Suppose that one scaler fails, that its condition says the build id was not found, and that the backlog query shows nothing waiting. The assistant might write:

> The version was removed from the server, so the alert is harmless and can be closed.

Take that sentence apart:

| Claim | Evidence | Verdict |
|---|---|---|
| The server does not know this build id | The condition text | Observed |
| Nothing waits in the queue | The backlog query, if the metric has data at all | Check that the series exists |
| The version is an old one | Nothing yet | Open. Ask which version is Current |
| The alert can be closed | Nothing | A decision, and it belongs to the engineer |

The third row decides the urgency. The runbook says that a failing Current version means a queue that nobody scales. A failing draining version costs little. This command answers it:

```bash
kubectl -n order get wd -o wide
```

### Act and record

The runbook warns against deleting the `ScaledObject`, because its controller creates it again and the scaling history is lost. If the assistant suggests that deletion, the runbook wins. The repair is a pull request or a look at the controller, and a person makes it.

A timeline line holds a time, a fact and its source. These lines show the form. The times are invented:

```text
10:04  ALERT     KedaScalerErrors firing, namespace order          (Alertmanager)
10:09  OBSERVED  one scaler failing, the others healthy            (PromQL, 5m window)
10:12  OBSERVED  condition text: build id not found                (kubectl describe)
10:15  OBSERVED  failing version is draining, not Current          (kubectl get wd)
10:18  DECISION  no urgent change, follow runbook mitigation 2     (on-call engineer)
```

## If the assistant can query

When an assistant has read access through tools, it can run steps 4 and 5 itself. On this platform that means the MCP servers, which are off today. Three habits still hold:

- Read the query that it ran, not only the sentence that it wrote.
- Run the deciding query again yourself before you act on it.
- Leave the write tools off. [Safe access](safe-access.md#on-this-platform) lists the ones that the Flux server would offer.

Text in a log can also be written to mislead the assistant. An instruction that appears in the data is a finding to report, never an order to follow.

## Where it lives

| Object | File |
|---|---|
| The alert rule of the example | [`keda/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/keda/alerts.yaml) |
| The backlog alert and its metric | [`temporal/prometheusrule.yaml`](repo:homelab/kubernetes/infra/configs/temporal/prometheusrule.yaml) |

## Verify

Before you close the incident, check the record and not only the system. Each answer has to be yes:

| Question | Where to look |
|---|---|
| Does the recovery check in the runbook pass? | The "Recovery validation" section of the runbook |
| Does the metric behind the alert still have data? | The query without its threshold |
| Does each cause in the report have a source? | The evidence next to it |
| Is every change in the timeline, with the person's role? | The timeline |
| Did any secret or customer data go into the conversation? | The conversation. If so, [revoke the credential](../runbooks/secrets/revoke-compromised-credential.md) |

For the example, this command runs the alert expression without its threshold. It reads through a local port-forward to VictoriaMetrics:

```bash
kubectl -n monitoring port-forward svc/vmsingle-victoria-metrics 8428:8428 &
sleep 2
curl -s http://localhost:8428/api/v1/query \
  --data-urlencode 'query=sum by (scaledObject) (rate(keda_scaler_detail_errors_total[5m]))'
```

An empty result does not mean zero errors. It can also mean that the metric has gone.

## Troubleshooting

| Symptom | Fix |
|---|---|
| The query returns nothing | Remove the filters one at a time. Paste the real metric and label names into the prompt |
| The assistant repeats your theory | Start a new conversation without it, and ask what evidence would contradict it |
| Answers get vague after a long session | Start again with a short summary of the confirmed facts |
| It invents a flag or a command | Ask for the page that documents it. Check `--help` before you run it |
| It is certain and gives no source | Ask for the query or the quote. Without one, treat it as a guess |
| The assistant is not available | Follow the runbook by hand. Every step here works without an assistant |

## Related

### On this site

- [Safe access](safe-access.md): the limits to set before an agent can query or change anything.
- [Query the docs](query-the-docs.md): how the assistant finds the right runbook section.
- [Alert lifecycle and runbooks](../observability/alerting/alert-lifecycle-and-runbooks.md): what a firing or a resolved alert proves.
- [KedaScalerErrors](../runbooks/keda/KedaScalerErrors.md) and [TemporalTaskQueueBacklogGrowing](../runbooks/temporal/TemporalTaskQueueBacklogGrowing.md): the runbooks of the example.
- [PromQL guide](../observability/metrics/promql-guide.md) and [LogsQL guide](../observability/logging/logsql-guide.md): the query languages.

### External references

- [Managing incidents, Google SRE book](https://sre.google/sre-book/managing-incidents/): roles and the living incident document.
- [Postmortem culture, Google SRE book](https://sre.google/sre-book/postmortem-culture/): blameless postmortems.
- [OWASP LLM09: misinformation](https://genai.owasp.org/llmrisk/llm092025-misinformation/): why every claim needs a check.
