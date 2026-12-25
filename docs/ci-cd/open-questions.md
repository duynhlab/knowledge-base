---
type: audit
summary: "The open questions about the CI/CD guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the CI/CD guides

These are doubts raised while the pages were restructured. Nobody has checked them against the platform yet. No page was changed on their account.

## Repository rulesets

Page: [rulesets.md](rulesets.md).

| Statement on the page | Doubt |
|---|---|
| "A failed `gh-patcher` run exits 1" | The frontmatter of the earlier page said "A failed run still exits 0". The rule in the body and that claim disagree, and the fault table has no such row. Which one is true? |
| "Two rules that used to be listed here are now in place" | Four bullets follow the sentence. Which two rules were listed, or should the count go? |
| "No planned rule is listed today." | The earlier section held a table with a header and no rows. Is nothing planned? |
| `STATUS_CHECK_CONTEXTS: "check / Test"` is the one required context. | The same page says `pr-checks / validate-pr` and `gitleaks / Gitleaks Scan` are also required in a repository with `dev`. Does the variable still hold one context, with the other two added elsewhere? |
| The lead says what the page covers. | It does not say what the page leaves out, because no source names it. The owner needs to supply that sentence. |

## CI/CD standard

Page: [standard.md](standard.md).

| Statement on the page | Doubt |
|---|---|
| Branches and releases: "nothing enforces the method" of a promotion merge, marked **Gap**. | The Limits section says the gap closed on 2026-12-17 ("`main` takes merge commits only"), and the rulesets page says `gh-main-branch-ruleset` allows merge commits only. The mark looks stale. |
| Concurrency: `check.yml` should cancel superseded runs, marked **Gap**. | The Limits section lists this as closed on 2026-12-17, and the gap table has no row for it. The mark looks stale. |
| References to actions and workflows: the rule to pin by SHA is marked **Gap**. | The gap table has no row for it, and the closed list says `checkout-service` now pins `docker/login-action` by SHA. Is any repository still off the rule? |
| The rows of the Limits table. | The rows are not all rules marked **Gap** in the body (for example "`dev` is analysed by SonarQube Cloud" has no rule), and three rules marked **Gap** have no row. |
| Image security: no workflow publishes `latest` or a branch-name tag. | The normative wording puts the negation in the subject ("No workflow", then the word for an obligation). It reads as a prohibition. Is that the meant rule? |
| Required checks: the check is named `sonar / SonarCloud Analysis`. | The other pages say "SonarQube Cloud". Is this the literal job name? |
| Limits: the gate of `main` is `OK` and `dev` has no analysis. | The testing page says a change below 80% turns the gate red on `main`. Feature work merges into `dev`, so is `main` still where a developer sees the gate? |
| Branches and releases: a release passes the local-stack E2E audit, with the file path as inline code. | File links sit only in "Where it lives", so the rule carries the path as text. Is this form acceptable on a normative page? |

## Branching and release

Page: [branching-and-release.md](branching-and-release.md).

| Statement on the page | Doubt |
|---|---|
| Run a change on Kind: the pin file is `kubernetes/apps/services/<name>.yaml`, with the coupled pins `checkout-worker.yaml`, `order-worker.yaml` and `mockpay.yaml`. | In the platform repository those three files are in `kubernetes/apps/`, not in `kubernetes/apps/services/`. The step does not say so. |
| 13 application repositories: 11 Go services and two React SPAs. | `kubernetes/apps/services/` holds 11 pin files, and the pipeline page says Kind ran "all 13 `dev` images". Where do the pins of `frontend` and `admin-service` live? The CI/CD hub has the same count. |
| Cut a release: the mini-PC homelab will pin `X.Y.Z` "(reference: RFC-0011, not deployed)". | Does "reference" mean "see RFC-0011" or "the reference environment"? |

## CI/CD pipeline

Page: [pipeline.md](pipeline.md).

| Statement on the page | Doubt |
|---|---|
| On a push: the job is called `trivy-report` in the list and in the diagram. | The "Shared workflows" table and the last paragraph say `trivy-scan` works the same after a Go or a Node build. The list says only the SPAs name the job `trivy-scan`. |
| `govulncheck` reported GO-2026-7052 and GO-2026-6603 in Go 1.27.1, so the 11 services declare `go 1.27.5` (checked 2026-12-16). | This is a dated version claim on a page about a mechanism. It will age. |
| On this platform: the rows for `templates/check.yml` and `templates/build.yml`. | The rows come from the CI/CD hub, not from the earlier version of this page. Do they belong here? |
