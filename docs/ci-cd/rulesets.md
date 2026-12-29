---
type: reference
summary: "Look up the GitHub rulesets that protect application branches and release tags, what each enforces and how to change them."
verified: "2026-12-29 homelab@3bf76ae5"
---

# Repository rulesets

Branch and tag protection for the application repositories is a set of GitHub repository rulesets that the `duynhlab/gh-patcher` tool creates or updates in each matching repository every night. This page lists the rulesets, what they enforce and how to change them. It leaves out the jobs behind the required checks ([Pipeline](pipeline.md)) and the merge procedure ([Branching and release](branching-and-release.md)). Change the rules in `gh-patcher`, not by hand in one repository: the next run overwrites a hand edit.

## How the rulesets are applied

| Setting | Value |
|---|---|
| Applied by | `gh-patcher`, workflow `apply-rulesets.yml`, daily at 02:00 UTC and on `workflow_dispatch`. The scheduled run applies (`DRY_RUN=false`). A manual run defaults to `dry_run: true` |
| Policy | `gh-patcher.yaml` at the root of `gh-patcher`. It names the repositories, the required checks and the review team |
| Repositories matched | `match: ["*-service", "frontend", "pkg"]`. Archived repositories are always skipped |
| Rulesets | `gh-standard-branch-ruleset` (every repository), `gh-release-tag-ruleset` (every repository), `gh-main-branch-ruleset` (only a repository that has a `dev` branch) |
| Required checks | `statusChecks`: `check / Test`, in every repository. `devModelStatusChecks`: `pr-checks / validate-pr` and `gitleaks / Gitleaks Scan`, added in a repository that has `dev` |
| Failure | A run that cannot list the repositories, or in which any patch fails, exits 1 |
| Evidence for this page | `gh-patcher` `7d36b52` and the live rulesets, read with `gh api repos/duynhlab/<repo>/rulesets`, 2026-12-29 |

## Which rulesets a repository gets

The shape depends on one fact `gh-patcher` reads per repository: whether a `dev` branch exists. It is the same signal `pr-checks.yml` uses to apply the promotion rules of [ADR-091](../decisions/adr/ADR-091-dev-and-main-branch-promotion/README.md), so a repository changes model on the day it creates `dev`.

```mermaid
flowchart TD
    repo["Repository matched by the policy"] --> q{"Has a dev branch?"}
    q -->|"no: trunk"| trunk["gh-standard-branch-ruleset<br/>default branch + main + dev<br/>checks strict"]
    q -->|"yes: dev/main model"| std["gh-standard-branch-ruleset<br/>default branch + dev, main excluded<br/>checks strict"]
    q -->|"yes: dev/main model"| main["gh-main-branch-ruleset<br/>main<br/>checks loose"]
    repo --> tag["gh-release-tag-ruleset<br/>refs/tags/v*<br/>no update, no deletion"]
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
    class trunk,std,main,tag platform;
    class repo,q external;
```

| Repository | `gh-standard-branch-ruleset` targets | Checks on `main` | `gh-main-branch-ruleset` |
|---|---|---|---|
| Without `dev` (trunk) | `~DEFAULT_BRANCH`, `refs/heads/main`, `refs/heads/dev` | Strict | Not created |
| With `dev` (ADR-091) | `~DEFAULT_BRANCH`, `refs/heads/dev`. **Excludes** `refs/heads/main` | Loose | `refs/heads/main` |

Since 2026-12-17 the 13 application repositories have `dev` and the dev/main shape. `pkg` has no `dev` and keeps the trunk shape.

## What the branch rulesets enforce

`gh-standard-branch-ruleset` and `gh-main-branch-ruleset` carry the same rules. Only the strictness of the required check differs.

| Rule | Setting |
|---|---|
| **Block force pushes** | `non_fast_forward` |
| **Block deletion** | `deletion` |
| **Require a pull request** | 1 approval. Code-owner review. Approval of the last push by someone other than its author. Stale approvals dismissed on push. All threads resolved |
| **Allowed merge methods** | `gh-main-branch-ruleset`: merge commit only. `gh-standard-branch-ruleset`: merge, squash, rebase (the repository settings allow all three) |
| **Required status checks** | `check / Test`, plus `pr-checks / validate-pr` and `gitleaks / Gitleaks Scan` in a repository that has `dev`. **Strict** (the branch must be up to date with its base) in `gh-standard-branch-ruleset`. **Loose** in `gh-main-branch-ruleset` |
| **Bypass** | Organization admins and repository admins, for pull requests only (`bypass_mode: pull_request`): they can merge a pull request that fails the rules, but cannot push directly |

The author of a pull request cannot approve it. `gh-patcher` grants `platform-team` `push` on every repository, and the `CODEOWNERS` of each application repository lists `@duynhlab/platform-team`, so a member who did not write the pull request gives the code-owner approval. `frontend` #192 and #193 merged that way on 2026-12-23. A pull request that nobody else reviews merges with the admin bypass (`gh pr merge --admin`).

The live rulesets also show `require_extra_approval_for_unattributed_changes: true`. `gh-patcher` does not set it: it is a GitHub default that asks for one more approval on a Copilot pull request that is attributed to no person.

`deletion` on `main` is also what keeps `main` alive in the back-merge: "Automatically delete head branches" is on in every application repository except `analytics-service`, and the back-merge pull request has `main` as its head. On 2026-12-17 merging such a pull request in `gha-workflows-e2e`, which has no ruleset, deleted its `main` (restored at once). The same rule protects `dev`, the head of every promotion.

## Why `main` is loose in the dev/main model

A strict check requires the head branch to contain the latest commit of the base. In the dev/main model that breaks the second promotion:

```mermaid
sequenceDiagram
    participant dev
    participant main
    dev->>main: Promotion 1, merge commit M1 (only on main)
    Note over dev,main: dev does not contain M1
    dev->>main: Promotion 2 pull request
    Note over main: strict: "out of date"
    Note over dev: "Update branch" is a direct push to dev,<br/>refused by dev's own ruleset
    main-->>dev: Extra main → dev sync pull request + CI
    dev->>main: Promotion 2 can merge now
```

`M1` carries no content: its tree is the tree of `dev`. Keeping `main` strict would cost one sync pull request and one CI run after **every** release, to copy a commit that changes nothing. That sync is the "merge back into develop" step of classic git-flow, where the CLI does it locally and for free. Behind a ruleset it becomes a reviewed pull request.

A strict check guards one thing: the merged result was tested with everything already on the base. For `main`, two other checks guard it, both verified on `gha-workflows-e2e`:

| Guard | What it stops | Evidence |
|---|---|---|
| `pr-checks.yml` back-merge check (gha-workflows #180) | A promotion while `main` holds a non-merge commit that `dev` lacks, that is, a hotfix not merged back | e2e #22 failed listing `c32f1a3`, passed after back-merge #23 |
| Release by tree ([ADR-092](../decisions/adr/ADR-092-promote-the-tested-image-on-release/README.md), gha-workflows #179) | A release whose tree differs from the tree built and tested on a branch: no image exists, so the tag fails | e2e run 49965406458 |

So in the dev/main model only a hotfix needs a back-merge, and `pr-checks` fails every promotion until it lands. `pr-checks / validate-pr` is a required check, so that failure blocks the merge. `dev` stays strict: that is where feature pull requests merge in parallel and can break each other.

Rulesets stack, and when two rulesets cover one branch the stricter rule wins. That is why `main` is **excluded** from `gh-standard-branch-ruleset` instead of only being added to a loose one. A repository without `dev` keeps `main` strict, because there `main` is the trunk that feature pull requests merge into.

The owner decided on 2026-12-17 that `main` is loose (option A on the tracker).

## Release tags

`gh-release-tag-ruleset` targets `refs/tags/v*` with the rules `update` and `deletion`: a release tag can be created by anyone who can push, but never moved or deleted. A release is the image promoted to that tag (ADR-092), so a moved tag would no longer say what was released. Fix a bad release with the next patch version.

Organization admins can bypass it (`bypass_mode: always`) to repair a mis-tag. `pkg` tags each module as `<module>/vX.Y.Z`, which the pattern does not match, so `pkg` module tags are not protected.

## Turn on the dev/main model in a repository

The order matters: the rulesets follow the branches, not the other way round.

1. Create `dev` from `main` and make it the default branch ([Branching and release](branching-and-release.md)).
2. Run **Apply Rulesets** with `dry_run: true`. Expect `[DRY-RUN] Update ruleset gh-standard-branch-ruleset` and `[DRY-RUN] Create ruleset gh-main-branch-ruleset` for that repository.
3. Run it with `dry_run: false`, or wait for the 02:00 UTC run.
4. Confirm:

   ```bash
   gh api repos/duynhlab/<repo>/rules/branches/main \
     --jq '.[] | select(.type=="required_status_checks") | .parameters.strict_required_status_checks_policy'
   gh api repos/duynhlab/<repo>/rules/branches/dev \
     --jq '.[] | select(.type=="required_status_checks") | .parameters.strict_required_status_checks_policy'
   ```

**Result:** `false` for `main`, `true` for `dev`. Between steps 1 and 3 `main` is still strict, which only matters if a second promotion happens in that window.

## What each repository actually has

| Repository | Rulesets | Required checks |
|---|---|---|
| The 13 application repositories: the 12 `*-service` repositories (`admin-service` included) and `frontend` | `gh-standard-branch-ruleset` (dev/main shape: `~DEFAULT_BRANCH`, `refs/heads/dev`, excludes `refs/heads/main`), `gh-main-branch-ruleset`, `gh-release-tag-ruleset` | `check / Test`, `pr-checks / validate-pr`, `gitleaks / Gitleaks Scan`. Strict on `dev`, loose on `main`. `main` merge commit only |
| `pkg` | `gh-standard-branch-ruleset` (trunk shape), `gh-release-tag-ruleset` | `check / Test`, strict |
| `auth-service` (archived, skipped) | `gh-standard-branch-ruleset` from before it was archived | `go-check / Test` (the retired check name) |

Read from the live rulesets on 2026-12-29 (`gh api repos/duynhlab/<repo>/rulesets` and `rules/branches/{dev,main}`).

## How the check name is matched

A required check is matched by `<caller job id> / <job name>`. In `check.yml`, the caller job `check` calls the shared `check.yml`, whose job is named `Test` for both `language: go` and `language: node`, so the context is `check / Test` in every repository. The UI shows `Check / check / Test (pull_request)`. The ruleset matches only the short form. Find the exact strings with `gh pr checks <number>`.

`check.yml` and `build.yml` are separate files so the check name never gets a `(pull_request)` or `(push)` suffix that the ruleset would not match.

## Change the required checks

1. Find the exact context on a recent pull request:

   ```bash
   gh pr checks <number> --repo duynhlab/<repo>
   ```

2. In `gh-patcher`, edit `gh-patcher.yaml`: `statusChecks` for every repository, `devModelStatusChecks` for the repositories that have `dev`. A rule under `repos` can override both for the repositories it matches.
3. Run the workflow with `dry_run: true` and read the planned changes in its log, then run it with `dry_run: false`.
4. Confirm on one repository:

   ```bash
   gh api repos/duynhlab/user-service/rulesets \
     --jq '.[].id' | xargs -I{} gh api repos/duynhlab/user-service/rulesets/{} \
     --jq '[.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context]'
   ```

**Result:** the array lists the new contexts.

A required check must run on every pull request. A workflow that a path filter skips leaves its check pending, and the pull request cannot merge.

## Token

`gh-patcher` runs with the `GH_PATCHER_TOKEN` repository secret: a fine-grained personal access token for the `duynhlab` organization. It needs access to all repositories, the repository permissions **Administration: read and write**, **Contents: read and write**, **Pull requests: read and write** and **Metadata: read**, and the organization permission **Members: read**. When the token expires, the run fails with `401 Bad credentials` and exits 1. The token was replaced on 2026-12-16.

## Planned rules

No rule is planned.

One rule of the dev/main model is not a ruleset rule: only `dev`, `uat` and `hotfix/*` may open a pull request into `main`. `pr-checks.yml` checks it in a repository that has `dev`, where the check is required.

`main` does not require linear history: ADR-091 promotes `dev` into `main` with merge commits.

## Limits

| Item | Limit |
|---|---|
| Private repositories | On the GitHub Free plan the rulesets API answers only for a public repository |
| `pkg` module tags | `gh-release-tag-ruleset` matches `v*`, not `<module>/vX.Y.Z` |

## Related

### On this site

- [CI/CD standard](standard.md): the rules that the required checks belong to.
- [Branching and release](branching-and-release.md): the procedure that these rulesets constrain.
- [Pipeline](pipeline.md): the jobs behind each required check name.
- [ADR-091](../decisions/adr/ADR-091-dev-and-main-branch-promotion/README.md): the dev/main model that decides the shape of the rulesets.

### External references

- [GitHub: about rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)
- [GitHub: available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [GitHub REST API: repository rulesets](https://docs.github.com/en/rest/repos/rules)
- [GitHub: about protected branches, strict and loose status checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-status-checks-before-merging)
