---
type: hub
summary: "Use an AI assistant to find evidence, read a runbook and record an incident, without giving it control."
verified: "2026-12-30 homelab@875ee8b0"
---

# AI for SRE & DevOps

An alert says that a worker has stopped scaling, and an assistant answers that the queue service is down. Did it measure that, or did it only read what the alert means? Before you act on the answer, find out what the assistant could see.

## Chapters

1. [Fundamentals](fundamentals.md) explains models, agents, tools and MCP, and why an answer can be confident and wrong.
2. [Safe access](safe-access.md) shows where to enforce limits when an agent reaches a real system, and how to withdraw them.
3. [Investigate an incident](investigate-an-incident.md) follows an autoscaling alert from the first question to the timeline, with prompts to reuse.
4. [Query the docs](query-the-docs.md) shows how an assistant reads a documentation set and what a good answer cites.

## Which source answers the question?

A runbook says what an alert means and what to check. Only a query against the affected system says what is happening now. If an answer about the present cites a page, or cites nothing, ask for the query.

## Reference

- [Cluster MCP design](mcp-servers.md) describes the four cluster servers of the platform. They have been switched off since 2026-08-21.
- [Alert catalog](../observability/alerting/alert-catalog.md) and [runbooks](../runbooks/README.md) are the pages to give an assistant first.

## Hands-on labs

1. [Connect an AI client · offline](mcp-servers-connect.md) gives the client configuration for the day the cluster servers are switched on again.
