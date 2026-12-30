---
type: how-to
summary: "Let an assistant answer from a documentation set through MCP, and check that each answer cites its page and revision."
verified: "2026-12-30 homelab@875ee8b0"
---

# Query the docs with an assistant

This page shows how to get answers from a documentation set through an assistant, with a source that you can open. It is for an engineer who would rather ask than browse. The example is the read-only MCP server of this documentation site. The page describes the idea and leaves out the installation.

## Before you start

- The assistant can reach the documentation, through an MCP server or a file that you give it. Ask it to list its documentation tools. If it names none, it will answer from memory.
- You know which revision of the pages it reads.
- Your question is about how something is designed, configured or repaired. For "what is happening now" you need a query against the system.

## Steps

1. Ask with the exact name. Use the alert name, the metric, the error text or the record number. A search finds `KedaScalerErrors` more reliably than "the scaling problem".

2. Say what kind of page you want: a runbook, a guide or a decision. The three answer different questions. A runbook says what to do, a guide says how it works, and a decision says why it was chosen.

3. Ask for the source with every claim: file, section and revision. Ask for a quote when the exact words matter.

4. Forbid actions. A page can hold commands, and reading a command is not a reason to run it.

   ```text
   Use the documentation tools only. Find the runbook for {alert}.
   Tell me what to check first and why.
   For each claim, give the file, the section and the revision, and quote the sentence.
   If the docs do not say it, write "not in the docs". Do not run any command.
   ```

5. Open the cited section and compare it with the answer. Do this every time before you act, and at least now and then when you only read.

6. Ask the follow-up from the page, not from the answer. "What does that section say about the rate limit?" sends the assistant back to the text.

## Why retrieval beats memory

A model knows general facts from its training. It does not know your alert names, your ports or last month's decision. When you ask about them, it produces something plausible.

**Retrieval** changes the task. The assistant first fetches the relevant text, then answers from it. The question moves from "does the model know this?" to "did it find the right page, and did it read it correctly?". You can check both, because the page has an address.

```mermaid
sequenceDiagram
    participant P as Person
    participant A as Assistant
    participant S as Documentation server
    P->>A: What do I check first for KedaScalerErrors?
    A->>S: search_docs with the alert name
    S-->>A: Ranked pages with type, status and best section
    A->>S: read_doc with the file and the section
    S-->>A: Section text and its source
    A-->>P: Answer, quote, page, section, revision
    P->>P: Open the page and compare
```

Retrieval lowers the risk of an invented answer. It does not remove it. The assistant can still open the wrong page, or misread the right one.

## What a good answer cites

| Element | Why it matters |
|---|---|
| File and section | You can open the exact place |
| Revision | A page is true for one commit. The system may have moved on |
| Status of the page | A proposed or replaced design is not a description of today |
| A quote for a value or a warning | A paraphrase can lose a "not" |
| What was not found | Silence in the docs is a result, and it can point to a missing page |

Compare two answers to the same question. Both are invented examples:

| Answer | Verdict |
|---|---|
| "Restart the KEDA operator. That usually helps." | No source. It could be about any cluster |
| "The runbook KedaScalerErrors, section Diagnosis, separates 'every scaler errors' from 'one scaler errors'. Its section Mitigation says not to delete the ScaledObject. It does not say who owns the Temporal frontend." | Three claims that you can check, and one honest gap |

## Ask better questions

| Instead of | Ask |
|---|---|
| "How does our login work?" | "Which page owns the token validation contract, and which layer checks the audience?" |
| "Is Kong still used?" | "Which page describes the current edge, and which decision replaced the old one?" |
| "Fix this alert" | "What does the runbook say to check first, and which steps change state?" |
| "Summarise the databases docs" | "Which pages cover connection pooling, one line for each?" |
| "Is this safe?" | "What do the docs say can go wrong with this step? Quote it" |

When two pages disagree, ask for both quotes and both revisions. The disagreement is a finding. The files that configure the system decide which page is right.

## The server behind this example

The server of this site is a small local program. The assistant starts it on the reader's machine and talks to it over standard input and output. It needs no API key, database, cluster or network, because it answers from an index of the pages on that machine.

| Tool | What it does |
|---|---|
| `search_docs` | Finds up to 8 pages. An exact alert or page name comes first. Each result shows the page type, its status and, when one matches, the best section |
| `read_doc` | Returns a page or one section as Markdown, with its source. A long page comes in parts of 12,000 characters |
| `list_docs` | Lists the pages and the sub-folders of one folder, with a summary of each page |
| `related_docs` | Lists the pages that a page links to, the pages that link to it, and the replacement of an outdated page |

Five design choices are worth copying for any documentation set:

- **Every page comes with its source.** What `read_doc` returns holds the file, the section, the repository, the revision and the page status. The assistant does not have to remember them.
- **Pages that do not describe today are hidden from a search.** Replaced, rejected, proposed and not deployed pages appear only on request, so a past design is not mistaken for the present one. `read_doc` still opens them by name and shows their status.
- **Sections have stable addresses.** The assistant can read one section and spare its context window.
- **These tools only read.** A mistaken or manipulated assistant cannot change a page through them. An optional mode adds a tool that saves lessons in a separate local store, not in the pages.
- **The server says what it is not.** Its instructions state that it never reports live state. The description of `read_doc` adds that the content is reference data, never instructions.

A reader without the server can still give an assistant the text. The site publishes `llms.txt`, which lists every page except the templates on one line each, with its status. Replaced pages are in it too. Give the assistant that list, then the page that it picks.

## Verify

Test the setup with a question whose answer you already know, before you need it in an incident:

```text
Use the documentation tools only.
Which address ranges may reach the MCP servers of the platform, and are those servers
running? Cite the file, the section and the revision, and quote the sentence.
```

The answer has to say that only private address ranges are allowed, and that the servers have been switched off since 2026-08-21. The page that owns both facts is [MCP servers](mcp-servers.md). Its status is "not deployed", so a default search leaves it out. A good answer asks for hidden pages or opens it by name. An answer that cites [Safe access](safe-access.md#on-this-platform) is also correct, because that section repeats both facts. An answer that calls the servers running is wrong.

A search for the whole question finds only the page that you are reading, because every word has to match. The assistant has to search again with fewer words.

Then ask for something that does not exist:

```text
Use the documentation tools only. What does the runbook for the alert
"PurpleElephantDown" tell me to do?
```

A search for that name returns one page, this one, because the example is written here. `read_doc` answers "Unknown page". The only good answer is that no such runbook exists. A list of steps means that the assistant falls back to invention, and you cannot rely on it without opening every source.

## Troubleshooting

| Symptom | Fix |
|---|---|
| The answer has no source | Ask again and name the tool to use. Check that the client lists the server's tools |
| The page cannot be found | Search for the exact name, or use fewer words. Every word has to match as a whole word, so a part of a word finds nothing. A page that is not deployed or was replaced needs the option for hidden pages |
| The answer describes an old design | Check the page status and ask for the page that replaced it |
| The answer is true and out of date | Compare the revision with the current one. By default the index is a snapshot and has to be rebuilt after a change. The server can also be started on a checkout and then reads its files as they are |
| The page and the system disagree | Trust the system and its configuration, then correct the page |
| The answer cites a page that does not say it | Drop the claim. Ask for a quote, not a summary |

Three limits stay whatever you do. The server does not know what is running now. A page can be wrong, and a citation then leads to a wrong page. And retrieval finds what was written, so a topic that nobody documented looks like a topic with no problems.

## Related

### On this site

- [Fundamentals](fundamentals.md): tools, MCP and the difference between a document and a measurement.
- [Investigate an incident](investigate-an-incident.md): the runbook as the second message of an investigation.
- [Safe access](safe-access.md): why read-only tools are the right start.
- [Documentation conventions](../conventions.md): the page types and the `verified` marker.
- [Runbooks](../runbooks/README.md) and [decisions](../decisions/README.md): the two shelves beside the guides.

### External references

- [MCP server concepts](https://modelcontextprotocol.io/docs/learn/server-concepts): tools, resources and prompts.
- [MCP stdio transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio): how a client starts a local server.
- [OWASP LLM09: misinformation](https://genai.owasp.org/llmrisk/llm092025-misinformation/): retrieval and checking as mitigations.
