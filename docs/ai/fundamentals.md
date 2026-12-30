---
type: explanation
summary: "Explain what a model, an agent, a tool call and MCP are, and judge what an assistant can know about a live system."
verified: "2026-12-30 homelab@875ee8b0"
---

# AI assistant fundamentals

This page explains the parts of an AI assistant from an operator's point of view, and what each part can and cannot tell you about a running system. It is for an engineer who wants to use one at work and needs to judge its answers. It leaves out how models are trained, and access control, which is in [Safe access](safe-access.md).

## Why it exists

An assistant writes the same fluent sentence whether it measured something or guessed it. The text does not show the difference. An operator can see it only by knowing which part of the system produced the claim.

Most disappointments with assistants, and most of the danger, come from mixing up those parts.

## How it works

### The parts

| Term | What it is | A comparison for operators |
|---|---|---|
| **Model** | A program that takes text and produces the text that is likely to follow | A well-read colleague with no access to your systems |
| **Context window** | All the text the model can use for one answer: instructions, conversation, tool results and the answer itself | The papers on that colleague's desk |
| **Tool** | A function that a program offers to the model, with a name, a description and typed inputs | A form that the colleague can fill in |
| **Tool call** | A request from the model to run one tool with given inputs | The completed form |
| **Agent** | A loop around a model: ask, run the tools it asks for, give back the results, repeat | The colleague together with somebody who runs the forms |

The model itself runs nothing. It produces a structured request, and an ordinary program decides whether to run it. A control that has to hold sits in that program or behind it, because that is where the action happens.

### The loop

```mermaid
sequenceDiagram
    participant H as Human
    participant A as Agent program
    participant M as Model
    participant T as Tool
    H->>A: Which alerts are firing in checkout?
    A->>M: Question and the list of tools
    M-->>A: Tool call: query with an expression
    A->>H: Ask for approval, if the policy says so
    H-->>A: Approve
    A->>T: Run the query
    T-->>A: Result
    A->>M: Question, call and result
    M-->>A: Answer in words
    A-->>H: Answer
```

The result of the query and the sentence about it are two different things. The result is evidence. The sentence is an interpretation that the model wrote after reading the evidence. Good interfaces let you open the first one.

### Where a claim comes from

| Source | Example | How far to trust it |
|---|---|---|
| Training | "A counter resets when a process restarts" | General knowledge. It can be out of date, and it knows nothing about your platform |
| The conversation | A log line that you pasted | As good as what you pasted. You may have left out the line that matters |
| A retrieved document | A runbook | What somebody wrote, at one revision. It is not a measurement |
| A tool result | A metric query that ran now | An observation, for that query and that time range |

Only a tool result, or a fresh result that you paste, says anything about the present state of a system.

## The context window is a limit

The context window has a fixed size, and everything competes for it. Ten thousand log lines can crowd out the question. A long conversation has the same effect. More text is also not automatically better: accuracy and recall can drop as the window fills.

Three habits follow:

- Ask for counts and groups before raw lines. A table of errors by service is worth more than a page of stack traces.
- Give a time range and a namespace every time.
- Start a new conversation for a new incident. Put the facts that still matter in the first message.

The window is also not a memory. What you explained yesterday is gone unless the program stored it and loads it again.

## The Model Context Protocol

Each tool could be wired into each assistant by hand. The **Model Context Protocol** (MCP) is an open standard that replaces those private connections with one interface. A metrics store with an MCP server works with any client that speaks the protocol.

```mermaid
flowchart LR
    subgraph host["Host: the AI application"]
        M["Model"]
        C1["MCP client 1"]
        C2["MCP client 2"]
        M --- C1
        M --- C2
    end
    C1 -->|"stdio"| S1["Local MCP server<br/>a process on your machine"]
    C2 -->|"Streamable HTTP"| S2["Remote MCP server<br/>behind a network address"]
    S1 --> D1[("Files or docs")]
    S2 --> D2[("Metrics, logs, cluster")]
```

| Part | Its job |
|---|---|
| **Host** | The application you use. It owns the model, the conversation and the approval prompts |
| **Client** | A component in the host. The host makes one for each server |
| **Server** | A program that offers capabilities and talks to the real system |

A server can offer three things. **Tools** are functions that the model can call. **Resources** are data to read. **Prompts** are templates for a user to start from. For operations work, tools matter most, because a tool can change something.

### Transports

| Transport | How it connects | What it means for access |
|---|---|---|
| **stdio** | The client starts the server as a local process and talks over standard input and output | The server runs on the user's machine, next to the user's files |
| **Streamable HTTP** | The client sends HTTP POST requests to an address | A network service. It needs TLS, authentication and limits like any other |

The messages are the same JSON-RPC messages on both.

The revision of the specification dated 2026-07-28 made the protocol stateless. Each request carries its own protocol version and the client's capabilities, and the opening handshake of earlier revisions is gone. When a client and a server do not understand each other, compare the revisions that they support first.

### What the protocol does not do

MCP standardises how a tool is offered and called. It does not make a tool safe. Authorization is optional in the specification. A server can describe a tool as read-only, and the specification tells clients to treat such a description as untrusted unless they trust the server.

## Why an answer can be confident and wrong

A model produces likely text. When a fact is missing, the likely text still has the shape of an answer. The usual name for this is **hallucination**. The OWASP guidance describes the companion problem as overreliance: people stop checking because the text reads well.

In operations work, errors take a few regular forms:

| Form | What it looks like | How to catch it |
|---|---|---|
| Invented name | A query for a metric or a flag that does not exist | Run it. Check that the metric has series |
| Empty result read as healthy | "No errors found", after a query with a wrong label | Remove filters until data appears |
| Old knowledge | Advice for an earlier version of the software | Ask which version it applies to, and open the release's own page |
| Cause from coincidence | "The deployment caused it", because the times are close | Ask what evidence would show the opposite |
| Document taken for a measurement | "The queue is growing", quoted from a runbook | Ask for the query and its time range |
| Agreement with you | It confirms the theory in your question | Ask an open question first |

The tone of the answer is no signal. Asking "are you sure?" is a weak test, because the reply is one more piece of likely text. A query that you can run again is a strong test.

## What an assistant is good at

It reads quickly and does not tire. It is useful when the output is cheap to check:

- Turning a question into a first draft of a query that you then run.
- Finding the right runbook section among hundreds of pages.
- Summarising a long log excerpt, with the line numbers.
- Listing causes that you have not thought of.
- Writing a timeline from notes that you supply.

It is a poor choice when a mistake is expensive and hard to see. Deciding that an incident is over, or running a command that deletes data, belongs to a person.

## On this platform

Two kinds of MCP server show the difference between reading documents and observing a system:

| Server | What it can answer | State |
|---|---|---|
| The documentation server | What the pages say, at a known commit | A local, read-only stdio server. [Query the docs](query-the-docs.md) uses it |
| `victoria-metrics-mcp` | Metric queries, alerts, cardinality | Switched off since 2026-08-21 |
| `victoria-logs-mcp` | Log queries, streams and fields | Switched off since 2026-08-21 |
| `grafana-mcp` | Dashboards, data sources and alert rules | Switched off since 2026-08-21 |
| `flux-operator-mcp` | Flux and Kubernetes state, with tools that also change it | Switched off since 2026-08-21 |

While the last four are off, no assistant can observe the cluster through them. Without another tool, such as a shell with cluster access, it sees only what a person pastes. [MCP servers](mcp-servers.md) explains why they are off and how to switch them on.

| Object | File |
|---|---|
| The four server releases | [`kubernetes/infra/controllers/mcp/`](repo:homelab/kubernetes/infra/controllers/mcp/) |
| The line that switches them off | [`kustomization.yaml`](repo:homelab/kubernetes/clusters/local/kustomization.yaml) |

## Related

### On this site

- [Safe access](safe-access.md): what to put in place before an agent reaches a real system.
- [Investigate an incident](investigate-an-incident.md): these ideas applied to one alert.
- [Query the docs](query-the-docs.md): retrieval from a documentation set.
- [MCP servers](mcp-servers.md): the four servers and their settings.

### External references

- [MCP architecture](https://modelcontextprotocol.io/docs/learn/architecture): host, client, server and transports.
- [MCP specification, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) and its [key changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog).
- [MCP tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools): human approval and untrusted annotations.
- [OWASP LLM09: misinformation](https://genai.owasp.org/llmrisk/llm092025-misinformation/): hallucination and overreliance.
- [Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows) and [tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview): one vendor's description of both.
