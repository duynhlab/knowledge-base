---
type: audit
summary: "The open questions about the reliability guides: what the repositories cannot settle, and what would settle it."
verified: ""
---

# Open questions about the reliability guides

The guides were checked against the platform repository on 2026-12-29. These are the statements that check could not settle. Each one names the test that would settle it. The dated audits and the diagrams were not part of the check.

## Kind E2E audit

Page: [kind-e2e-audit.md](kind-e2e-audit.md).

| Statement on the page | Doubt |
|---|---|
| K3.5: `edge-isolation-sweep.sh --live` is not trustworthy as of 2026-08-21. | Settled by running `./scripts/edge-isolation-sweep.sh --live` five times on a settled Kind cluster. If all five runs agree and `inventory:9090` reads `closed`, the warning can go. |
