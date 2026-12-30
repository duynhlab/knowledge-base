---
type: how-to
summary: "Move a change in an application repository from a branch to a tagged release, ship a hotfix or roll back."
verified: "2026-12-30 homelab@95b11f43"
---

# Branching and release

This page shows how a change in an application repository moves from a branch to a running release: where to branch, how to merge, how to run it on Kind, how to promote and tag a version, how to ship a hotfix and how to roll back. It is for anyone who changes one of the 13 application repositories. It leaves out what the CI jobs do ([Pipeline](pipeline.md)), branch protection ([Rulesets](rulesets.md)) and homelab's own branches and commits (the duynhlab plugin's `git-pr` skill).

## Before you start

- The change is in one of the 13 application repositories. Library and infrastructure repositories (`pkg`, `helm-charts`, `gha-workflows`, `images`, `homelab`) stay trunk-based on `main` and do not follow this page.
- The commands use `git`, `gh`, `docker buildx` and `jq`.
- You know the model: `dev` is the default branch, `main` holds releases. [The model](#the-model) describes it.

## Steps

### Start a change

1. Branch from `dev`:

   ```bash
   git fetch origin
   git switch -c feat/<short-description> origin/dev
   ```

2. Commit with Conventional Commits (`feat(scope): …`, `fix(scope): …`).
3. Before you push, run the [pre-push checklist](testing-and-quality.md#pre-push-checklist).
4. Open a pull request into `dev`. `check.yml` runs. The ruleset requires `check / Test`, `pr-checks / validate-pr` and `gitleaks / Gitleaks Scan`, one approval from a code owner, resolved threads, and a branch that is up to date with `dev` (strict). When `dev` moved, press **Update branch** and let the checks run again.
5. Squash-merge, then delete the branch.

**Result:** `build.yml` on the `dev` push builds the image once, then publishes `ghcr.io/duynhlab/<repo>/<repo>:sha-<short>` and `tree-<hash>` and signs the digest.

The approval in step 4 comes from a `platform-team` member other than the author. `platform-team` is the code owner of every application repository. When no other member reviews, an admin merges with the bypass (`gh pr merge --admin`).

### Run a change on Kind

Kind is the dev environment and runs `dev` images.

1. Merge into `dev`. Read the `sha-<short>` tag from the `build` job summary.
2. In `homelab`, open a pin pull request that sets `image_tag: "sha-<short>"` in `kubernetes/apps/services/<name>.yaml`. The SPAs pin `tag` in `kubernetes/apps/frontend-rs.yaml` (`frontend`) and `kubernetes/apps/backoffice-rs.yaml` (`admin-service`). Move the coupled pins with it, which sit in `kubernetes/apps/` (checkout → `checkout-worker.yaml`, order → `order-worker.yaml`, payment → `mockpay.yaml`). [Roll out a service image](../platform/roll-out-a-service-image.md#which-files-pin-an-image) lists them.
3. Run the [Kind E2E audit](repo:homelab/docs/operations/kind-e2e-audit.md) on the pinned set.

**Result:** the cluster runs the candidate commits, and the audit evidence names them. On 2026-12-17 Kind ran all 13 `dev` images this way (homelab #1699).

### Cut a release

1. With the candidates running on Kind, run both release gates on the `dev` commits you will promote: the local-stack E2E audit (`local-stack/docs/e2e-audit.md`) and the [Kind E2E audit](repo:homelab/docs/operations/kind-e2e-audit.md). Both must be `ELIGIBLE`. The rule is in the "Build, test, deploy" section of `AGENTS.md`. [Where it lives](#where-it-lives) links both files.
2. Open a pull request from `dev` into `main`. Name the `dev` SHA and its `sha-<short>` image, and link the gate evidence in the body.
3. Merge it with a **merge commit**, and only if its head is still the commit the gates tested. The next command merges the promotion pull request into `main` of the application repository:

   ```bash
   gh pr merge <number> --repo duynhlab/<repo> --merge --admin \
     --match-head-commit <tested dev SHA>
   ```

   Drop `--admin` once a `platform-team` member other than the author has approved. The author cannot approve their own pull request.

   `main` does not require the pull request to be up to date with `main`: each promotion leaves a merge commit that `dev` lacks, and a strict check would demand a sync after every release. `pr-checks` fails the promotion instead when a hotfix is not merged back. See [Rulesets](rulesets.md#why-main-is-loose-in-the-devmain-model).
4. Wait for `build.yml` on the `main` push. The "Source tree" row of its job summary reads **reuse**: it added `sha-<short>` of the merge commit to the tested digest and built nothing. **build** here means the tree differs from `dev`. Stop and find out why before you tag.
5. Pick the version by [semantic versioning](#versions-and-tags). Create an annotated tag on the merge commit whose message carries the gate evidence, and push it. The next commands create the release tag and push it to the application repository:

   ```bash
   git switch main && git pull --ff-only
   git tag -a v2.6.0 -m "user-service v2.6.0: <summary>" \
     -m "Gate: <audit names> on <dev SHA>, <date>."
   git push origin v2.6.0
   ```

6. Wait for `build.yml` on the tag. The "Source tree" row reads **promote**: Trivy rescans the tested digest for amd64 and arm64, then `X.Y.Z` and `X.Y` are added to that digest and signed. A Go service also gets its binary on a GitHub Release.
7. Confirm that the release is the tested image with the commands in [Verify](#verify).

**Result:** the tag, the image and the audit evidence name the same content. Kind keeps its `sha-<short>` pin, which is that digest. The mini-PC homelab that will pin `X.Y.Z` is proposed in [RFC-0011](../decisions/rfc/RFC-0011/) and is not deployed.

A tag whose tree has no image polls GHCR for up to 15 minutes, which covers a hotfix build still running, then fails with `No image for tree …`: a release never ships an image that was not built and tested from the same content. The rescan fails the tag when a fixable `CRITICAL` CVE was published since the build. Fix it with a new commit on `dev` and the next patch version. A tag is never moved.

### Ship a hotfix

Use a hotfix when a release is broken and the next promotion is too far away.

1. Branch from `main`: `git switch -c hotfix/<short-description> origin/main`.
2. Fix it with a test, open a pull request into `main`, and merge it with a merge commit (the only method `main` allows). The `main` push runs in `build` mode, because the hotfix tree is new.
3. Pin its `sha-<short>` on Kind and run the release gates on that commit, as in [Cut a release](#cut-a-release).
4. Tag the next patch version (`v2.6.1`) on that commit. The tag promotes the image the `main` push built.
5. Open a pull request from `main` into `dev` and merge it with a merge commit. Until you do, `pr-checks` fails every promotion and lists the hotfix commit. `dev` is strict, so once `dev` has moved the pull request is out of date, and **Update branch** would push to `main`, which the ruleset refuses. Merge it with `--admin`.

`main` survives the back-merge although it is the head of the pull request and every repository deletes head branches on merge: the `deletion` rule on `main` blocks it ([Rulesets](rulesets.md#what-the-branch-rulesets-enforce)).

## The model

Feature work lands on `dev`. Kind runs the images `dev` builds, and the gates test them there. A release promotes the tested `dev` into `main` and tags it. The tag names the image that was tested. Tags go to the mini-PC homelab ([RFC-0011](../decisions/rfc/RFC-0011/), provisional, nothing deployed). The model is [ADR-091](../decisions/adr/ADR-091-dev-and-main-branch-promotion/README.md) (branches) and [ADR-092](../decisions/adr/ADR-092-promote-the-tested-image-on-release/README.md) (a release tags the tested image).

```mermaid
flowchart LR
    feat["feat/* fix/* …"] -->|"squash PR"| dev["dev<br/>default branch"]
    dev -->|"build<br/>sha-&lt;short&gt; + tree-&lt;hash&gt;"| img[("GHCR image<br/>one digest per tree")]
    img -->|"pin PR in homelab"| kind["Kind<br/>dev environment"]
    dev -->|"promotion PR<br/>merge commit"| main["main"]
    main -->|"tag vX.Y.Z<br/>adds X.Y.Z to the same digest"| img
    img -.->|"pin X.Y.Z, planned"| mini["mini-PC homelab<br/>RFC-0011, not deployed"]
    hotfix["hotfix/*"] -->|"merge-commit PR"| main
    main -.->|"back-merge PR after a hotfix"| dev

    classDef service fill:#cffafe,color:#164e63,stroke:#0891b2;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    classDef planned fill:#fff,color:#475569,stroke:#64748b,stroke-dasharray:5 5;
    class feat,dev,main,hotfix service;
    class img data;
    class kind platform;
    class mini planned;
```

| Subject | In this model |
|---|---|
| Branches | `dev` (default branch, integration, runs on Kind) and `main` (releases). `uat` is optional and off. All 13 repositories, checked 2026-12-17 |
| Release | A promotion pull request `dev` → `main` (merge commit), then an annotated tag `vX.Y.Z` on `main`. The tag adds `X.Y.Z` and `X.Y` to the digest `dev` built and the gates tested. Nothing is rebuilt |
| Who decides what runs | A pin pull request in `homelab` ([Run a change on Kind](#run-a-change-on-kind) names the files). Kind pins `sha-<short>` from `dev` |
| First release on this model | 2026-12-17, all 13 repositories: promotions merged, `main` pushes reused the image, tag digests equal the tested digests |

### Branches

| Branch | Created from | Merges into | Merge method | Ruleset |
|---|---|---|---|---|
| `dev` | `main`, once per repository | `main` by promotion PR | Merge commit | `gh-standard-branch-ruleset`, checks strict |
| `main` | n/a | n/a | n/a | `gh-main-branch-ruleset`, checks loose |
| `uat` | `dev` | `main` | Merge commit | Optional. Off until an environment can run it |
| `feat/*`, `fix/*`, `chore/*`, `docs/*`, `refactor/*`, `ci/*`, `test/*`, `perf/*` | `dev` | `dev` | Squash | None. Deleted on merge |
| `hotfix/*` | `main` | `main`, then back-merged into `dev` | Merge commit into `main` and into `dev` | None. Deleted on merge |

`dev` is the default branch, so a new clone, a new pull request and Dependabot all start from `dev`. The `dependabot.yml` of every repository sets `target-branch: dev`.

The `pr-checks / validate-pr` job checks the model in a repository that has `dev` (gha-workflows #180). It is a **required check** there, together with `check / Test` and `gitleaks / Gitleaks Scan`, and `gh-main-branch-ruleset` allows only merge commits into `main` ([Rulesets](rulesets.md)):

| Pull request | Result |
|---|---|
| Any allowed prefix → `dev` | Passes (`pr-checks.yml` also accepts `hotfix/`, `feature/`, `bugfix/`, `release/`, `build/`, `dependabot/`, `renovate/`) |
| `dev` or `uat` → `main` (promotion) | Passes, unless `main` holds a non-merge commit that `dev` lacks: a hotfix not merged back. The job lists those commits and fails |
| `hotfix/*` → `main` | Passes |
| `main` → `dev` (back-merge) | Passes |
| Anything else → `main` | Fails: `main takes only dev, uat or hotfix/*` |

### Why a promotion uses a merge commit

A squash merge from `dev` into `main` creates a commit `dev` does not contain, and the next promotion replays changes `main` already has. A merge commit keeps one history. It also keeps the tree: the tree of the merge commit equals the `dev` tree, so `build.yml` on `main` finds the image `dev` built and does not rebuild it ([Pipeline § Build once per tree](pipeline.md#build-once-per-source-tree)). A hotfix also lands with a merge commit, since `main` allows no other method. Its own commits still have one parent each, so the back-merge check finds them.

## Versions and tags

| Bump | When | Example |
|---|---|---|
| MAJOR | A breaking change to an API or event contract | `v2.6.0` → `v3.0.0` |
| MINOR | A backward-compatible feature | `v2.6.0` → `v2.7.0` |
| PATCH | A fix | `v2.6.0` → `v2.6.1` |

- Tags are annotated, `vX.Y.Z`, on a commit of `main`.
- A pushed tag is never moved or deleted. Fix a bad release with the next patch. `gh-release-tag-ruleset` enforces this on `v*` tags in every application repository. See [Rulesets](rulesets.md#release-tags).
- Image tags drop the `v`: tag `v2.6.0` publishes `2.6.0`.

## Turn on `uat`

`uat` stays off until an environment can run it. When one exists:

1. Create `uat` from `dev` and add it to the ruleset targets.
2. Add `uat` to the `pull_request` and `push` branch lists in both workflow files.
3. Promote `dev` → `uat` → `main`, each by merge commit, and pin `uat` images in that environment. Each promotion keeps the tree, so `uat` and `main` reuse the `dev` image.

## Where it lives

| Object | File |
|---|---|
| Service pins (`image_tag`), one file for each service | [`kubernetes/apps/services/`](repo:homelab/kubernetes/apps/services/) |
| Pin of `frontend` | [`frontend-rs.yaml`](repo:homelab/kubernetes/apps/frontend-rs.yaml) |
| Pin of `admin-service` | [`backoffice-rs.yaml`](repo:homelab/kubernetes/apps/backoffice-rs.yaml) |
| Coupled pins | [`checkout-worker.yaml`](repo:homelab/kubernetes/apps/checkout-worker.yaml), [`order-worker.yaml`](repo:homelab/kubernetes/apps/order-worker.yaml), [`mockpay.yaml`](repo:homelab/kubernetes/apps/mockpay.yaml) |
| Local-stack E2E audit, one of the two release gates | [`local-stack/docs/e2e-audit.md`](repo:homelab/local-stack/docs/e2e-audit.md) |
| Release gate rule, section "Build, test, deploy" | [`AGENTS.md`](repo:homelab/AGENTS.md#build-test-deploy) |

## Verify

Compare the digest of the release tag with the digest of the tested `sha-<short>` tag:

```bash
docker buildx imagetools inspect ghcr.io/duynhlab/<repo>/<repo>:2.6.0 \
  --format '{{json .Manifest}}' | jq -r .digest
docker buildx imagetools inspect ghcr.io/duynhlab/<repo>/<repo>:sha-<tested short> \
  --format '{{json .Manifest}}' | jq -r .digest
```

Both commands print one digest: the release is the tested image.

## Roll back

- **Image:** pin the previous `X.Y.Z` or `sha-<short>` in `homelab` and merge. Every pushed image stays in GHCR, so the old tag still resolves.
- **Code:** revert the commit on `dev` and promote, or revert it on `main` as a hotfix when the next promotion is too far away. Cut a new patch release. Never force-push `dev` or `main`.
- **Database:** migrations are forward-only: the `migrate` container applies only `*.up.sql`, and no deployment runs the `*.down.sql` files that some repositories hold. Write a new migration that reverses the change, and release it.

## Related

### On this site

- [Pipeline](pipeline.md): what each CI job does on a pull request, a push and a tag.
- [Rulesets](rulesets.md): the branch and tag protection that this procedure meets.
- [Testing and quality gates](testing-and-quality.md): the checks to run before a push.
- [Roll out a service image](../platform/roll-out-a-service-image.md): the pin pull request on Kind and the pins that move together.
- [Application delivery](../platform/application-delivery.md): how a pinned image tag becomes a HelmRelease.
- [ADR-091: Promote service changes from dev to main](../decisions/adr/ADR-091-dev-and-main-branch-promotion/README.md): the branch model.
- [ADR-092: Promote the tested image on release instead of rebuilding](../decisions/adr/ADR-092-promote-the-tested-image-on-release/README.md): why a tag rebuilds nothing.
- [RFC-0011: Homelab migration, Kind to mini PCs](../decisions/rfc/RFC-0011/): the planned environment that will run tags.

### External references

- [Semantic Versioning 2.0.0](https://semver.org/)
- [Conventional Commits](https://www.conventionalcommits.org/)
