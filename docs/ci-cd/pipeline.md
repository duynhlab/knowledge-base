---
type: explanation
summary: "Know which job runs on a pull request, a push and a release tag, and what each shared workflow proves or produces."
verified: "2026-12-29 homelab@3bf76ae5"
---

# CI/CD pipeline

This page explains what runs when you open a pull request, merge it, or push a release tag in an application repository, and what each shared workflow does. Read it when a check fails and you need to know which job owns it, or before you change a caller workflow. It leaves out the rules ([CI/CD standard](standard.md)) and the steps that move a change to a release ([Branching and release](branching-and-release.md)).

## How it works

The pipeline answers two questions in two files. `check.yml` asks **is this change good?** and produces only check results. `build.yml` asks **what exactly are we shipping?** and produces a signed image whose tag names the commit or the release.

Nothing in either file deploys. An environment runs an image only after a pull request in `homelab` pins its tag and Flux reconciles it.

```mermaid
flowchart LR
    pr["Pull request"] --> check["check.yml<br/>test · lint · scan · analyse"]
    merge["Push to dev or main"] --> build["build.yml<br/>build once per tree · scan · sign"]
    tag["Tag vX.Y.Z"] --> build
    build --> ghcr[("GHCR<br/>sha-&lt;short&gt; · tree-&lt;hash&gt; · X.Y.Z")]
    ghcr -.->|"pin PR in homelab"| kind["Kind"]

    classDef edge fill:#dbeafe,color:#1e3a8a,stroke:#2563eb;
    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class pr,merge,tag edge;
    class check,build worker;
    class ghcr data;
    class kind platform;
```

Branches follow [ADR-091](../decisions/adr/ADR-091-dev-and-main-branch-promotion/README.md): feature pull requests target `dev`, a promotion pull request moves `dev` into `main`, and Kind pins the `sha-<short>` images that `dev` pushes publish.

## On a pull request: `check.yml`

| Job | Shared workflow | What it proves | Blocks the merge |
|---|---|---|---|
| `pr-checks` | `pr-checks.yml` | Into `dev`: the branch name starts with an allowed prefix (`feat/`, `fix/`, `chore/`, `docs/`, `refactor/`, `ci/`, …) or is `main` (back-merge). Into `main`: the head is `dev`, `uat` or `hotfix/*`, and a promotion fails while `main` holds a hotfix that `dev` lacks ([Branching and release](branching-and-release.md#branches)). Posts the PR to Slack | Yes, in a repository with `dev` |
| `check` | `check.yml` | Go: unit tests with `-race` (`Test`), `golangci-lint` plus the fleet lint policy (`Lint`), integration tests (`Integration Test`). Node: `npm ci`, `npm run build` and the unit tests with `npm run test:coverage` (`Test`), `npm run lint` (`Lint`) | `check / Test` only |
| `security` | `security.yml` | Go: `govulncheck` finds no reachable vulnerability. Both languages: Dependency Review finds no new runtime dependency with a `critical` vulnerability in the pull request. `Security Gate` sums the two | No |
| `gitleaks` | `gitleaks.yml` | No secret in the commits. Findings go to the Security tab as SARIF, redacted | Yes, in a repository with `dev` |
| `sonar` | `sonarqube.yml` | SonarQube Cloud analysis (code, tests and workflow YAML). Go services upload unit and integration coverage, the SPAs upload LCOV. Waits for `check` and `gitleaks` | No (gate not enforced) |
| `notify` | `status.yml` | Posts the result of the run to Slack and a Google Sheet | No |

The Go services and the React SPAs call the same `check.yml` with a different `language` input (`go` or `node`), so every repository reports the same check names. `Integration Test` and `Test (stable)` run only for Go, and a repository without them shows both as skipped.

`check` uploads the coverage report as an artifact (`coverage.out` in a Go service, `lcov.info` in an SPA), and `sonar` downloads it, so tests run once per pipeline and the analysis reuses their coverage.

In a run that Dependabot starts, `sonar` and the Slack jobs are skipped, because such a run cannot read the repository secrets.

`security` has no CodeQL job: SonarQube Cloud is the static analysis for code and GitHub Actions YAML. Dependency Review reads the dependency graph of the repository, which is enabled on every repository.

`govulncheck` also checks the Go standard library, so a vulnerable Go release fails this job. The fix is a newer `go` version in `go.mod`.

## On a push to `dev` or `main`: `build.yml`

```mermaid
flowchart LR
    check["check<br/>Test · Integration Test"] --> sonar["sonar"]
    gitleaks["gitleaks"] --> sonar
    security["security<br/>Security Gate"]
    sonar --> build["build<br/>amd64 scan · push · arm64 scan"]
    check --> build
    build -->|"digest"| sign["docker-sign<br/>Cosign keyless"]
    build -->|"scan passed"| report["trivy-report<br/>SARIF"]
    sign --> notify["notify"]
    report --> notify
    security --> notify

    classDef worker fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
    class check,gitleaks,security,sonar worker;
    class build,sign,report,notify platform;
```

The diagram shows a Go service. `release-binary` (tags only) and the `notify` edges from `check`, `gitleaks` and `sonar` are left out. In an SPA, `build` needs `check` and `gitleaks` and does not wait for `sonar`.

1. **`check`, `security`, `gitleaks`, `sonar`** run again on the merged commit, because the merge result is not the commit the pull request tested. On a push, `check` skips `Lint` and `security` skips Dependency Review, which needs a pull request.
2. **`build`** first looks up the source tree ([Build once per source tree](#build-once-per-source-tree)). When the tree already has an image, it only adds `sha-<short>` to that digest and skips the rest of this step. Otherwise it builds a linux/amd64 image into the Docker of the runner (`--load`), not the registry. Trivy scans that local image. If a fixable `CRITICAL` finding exists, the job fails and nothing is pushed. Otherwise it runs a second build for linux/amd64 and linux/arm64, pushes the index, then scans the arm64 image of the pushed index by digest with the same blocking severity. It outputs `tags`, `digest` and `scan-status`. The pushed digest is a rebuild, not the scanned amd64 image ([standard § Limits](standard.md#limits)).
3. **`docker-sign`** signs the digest `build` outputs with Cosign keyless signing. The signing certificate names the workflow run and commit that signed it: the build on a `build` push, and on a `reuse` or `promote` run the `main` or tag run that only tagged the digest.
4. **`trivy-report`** rescans the pushed digest for `CRITICAL`, `HIGH` and `MEDIUM`, without failing, and uploads SARIF to the Security tab. The SPAs call it `trivy-scan` and fail on `CRITICAL` or `HIGH`. Their `docker-sign` waits for it after a build.
5. **`notify`** runs even when an earlier job failed.

A branch push publishes `sha-<short>`, plus `tree-<hash>` when it built the image. `build.yml` publishes no `latest` and no branch-name tag. `frontend` and `admin-service` add `main-<run>-<sha>` on `main` through the `tags` input, a sortable per-commit tag.

### Build once per source tree

`build.yml` keys each image on the Git tree hash (`git rev-parse HEAD^{tree}`), not the commit, and looks up `tree-<hash>` in GHCR before it builds ([ADR-092](../decisions/adr/ADR-092-promote-the-tested-image-on-release/README.md), gha-workflows #179). The job summary prints the mode it chose:

| Event | `tree-<hash>` exists | Mode | What happens |
|---|---|---|---|
| Branch push | No | `build` | Build, scan, push. Tag `sha-<short>` and `tree-<hash>` |
| Branch push | Yes | `reuse` | Add `sha-<short>` to the existing digest. No build, no pre-push scan |
| `v*` tag | Yes | `promote` | Rescan the digest (amd64 and arm64, blocking at `scan-block-severity`), then add `X.Y.Z` and `X.Y` |
| `v*` tag | No | None | Poll for up to 15 minutes (a hotfix build may still be running), then fail: `No image for tree …` |

A promotion merge commit has a new SHA but the tree of `dev`, so the `main` push after a promotion is `reuse`. A hotfix has a new tree, so its `main` push is `build`. `reuse` and `promote` copy the index with `docker buildx imagetools create` and then check that every new tag resolves to the source digest, so the tags cannot drift apart.

`docker-sign` signs the digest the job outputs in every mode. In `reuse` and `promote` the `scan-status` output is `skipped`, so the scan job is skipped. In `frontend` and `admin-service`, `docker-sign` runs when `trivy-scan` passed or was skipped for that reason, and never after a failed scan.

## On a release tag `vX.Y.Z`

The same `build.yml` runs from the tag. `check`, `security`, `gitleaks` and `sonar` run again on the tagged commit, then `build` runs in `promote` mode: it does not build. It rescans the digest the tree already has, the one `dev` built and the gates tested, and adds the release tags to it. A CVE published since that build fails the release before any tag is added.

| Output | Value |
|---|---|
| Image tags | `X.Y.Z` and `X.Y` (no leading `v`) on the tested digest. The tag run does not publish `sha-<short>` |
| Binary (Go services) | `release-binary` runs `goreleaser.yml`: `<repo>-<version>-linux-amd64.tar.gz`, `checksums.txt`, and a Cosign keyless signature over the checksums, attached to a GitHub Release |

`release-binary` needs `build`, so a tag whose image step fails publishes no binary release.

`X.Y` moves to the newest patch. Pin `X.Y.Z`.

## Shared workflows

| Workflow | Called by application repos | Purpose |
|---|---|---|
| `pr-checks.yml` | Yes | Branch-name check. In a repository with `dev`, the `main` head rule and the hotfix back-merge check. Slack PR events |
| `check.yml` | Yes (`language: go` or `node`) | Unit tests (and `npm run build` for Node), lint, fleet lint policy, integration tests, coverage artifact |
| `security.yml` | Go services, SPAs | `govulncheck` (Go), Dependency Review (pull requests), `Security Gate` |
| `gitleaks.yml` | Yes | Secret scan with `--redact`, SARIF upload. A pull request scans its own commits. A push scans the full history of the pushed commit |
| `sonarqube.yml` | Yes | SonarQube Cloud scan in the US region by default (`region`, `host-url`). Merges Go integration coverage and reads LCOV from Node. `artifact-name: ''` skips coverage. Optional gate |
| `build.yml` | Go services, SPAs | Build once per source tree from the Dockerfile of the repository for amd64 and arm64, pre-push Trivy gate, arm64 scan by digest, push with provenance, optional SBOM. Reuse or promote an existing tree image |
| `trivy-scan.yml` | Yes | Post-push report, SARIF and Google Sheet |
| `docker-sign.yml` | Yes | Cosign keyless signing of the pushed digest |
| `goreleaser.yml` | Go services, tags only | Binary release |
| `status.yml` | Yes | Final Slack and Google Sheet status |
| `delete-workflow-runs.yml` | Yes, on a weekly schedule | Deletes finished workflow runs older than 7 days |
| `tf-lint.yml`, `actionlint.yml` | No | Terraform lint. Lint of `gha-workflows` itself |

`pkg` calls `check.yml` (`language: go`, its multi-module `make test` as the test command, lint inside `make`) and `sonarqube.yml`, and runs its own protobuf and semantic-convention checks. It has no `security` job and builds no image.

Changes to the library are exercised in the public `duynhlab/gha-workflows-e2e` repository before callers move their SHA pin.

`build.yml` reads the language from the Dockerfile and returns the same outputs (`tags`, `digest`, `scan-status`) for every repository, so the callers use `docker-sign.yml` and `trivy-scan.yml` the same way after a Go or a Node build.

## Check names

A required check is matched by the name `<caller job id> / <job name>`, for example `check / Test`. The GitHub UI shows a longer form, `Check / check / Test (pull_request)`, but rulesets match the short one. Read the exact names with:

```bash
gh pr checks <number> --repo duynhlab/<repo>
```

Renaming a caller job id renames the check and breaks the ruleset until [Rulesets](rulesets.md#change-the-required-checks) is updated.

## SBOM

`build.yml` attaches a BuildKit provenance attestation to every pushed image, and an SPDX SBOM when the caller passes `sbom: true`. `frontend` and `admin-service` pass it. The Go services do not. Read the SBOM with:

```bash
docker buildx imagetools inspect ghcr.io/duynhlab/frontend/frontend:<tag> \
  --format '{{ json .SBOM }}'
```

## Run a workflow locally

`act` runs a workflow file in containers and catches YAML and wiring mistakes. It has no OIDC token, no real `GITHUB_TOKEN` scopes and no artifact passing between jobs, so signing, pushing and SonarQube Cloud steps fail or are skipped.

```bash
act pull_request -W .github/workflows/check.yml
```

## On this platform

The workflow files live in the application repositories and in `duynhlab/gha-workflows`.

| Object | File |
|---|---|
| Caller workflow `check.yml`: `pull_request` to `dev` and `main` | `check.yml` in each application repository. Reference workflow for a new repository: [`templates/check.yml`](templates/check.yml) |
| Caller workflow `build.yml`: `push` to `dev` and `main`, tags `v*` | `build.yml` in each application repository. Reference workflow for a new repository: [`templates/build.yml`](templates/build.yml) |
| Shared library, called at a `main` commit SHA by the 13 application repos and `pkg` (`b585c49` on their integration branches, read 2026-12-29) | `duynhlab/gha-workflows` |
| Registry: GHCR, one image per source tree | `ghcr.io/duynhlab/<repo>/<repo>` |

The 2026-12-17 release ran the three modes in every repository: `build` on `dev`, `reuse` on `main`, `promote` on the tag.

## Related

### On this site

- [CI/CD standard](standard.md): the rules that these jobs implement.
- [Branching and release](branching-and-release.md): the steps that move a change through these runs to a release.
- [Rulesets](rulesets.md): how the required check names are enforced.
- [Testing and quality gates](testing-and-quality.md): what the `check` and `sonar` jobs expect from a Go service.

### External references

- [GitHub Actions: reusing workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows)
- [Trivy: image scanning](https://trivy.dev/latest/docs/target/container_image/)
- [Sigstore Cosign: signing containers](https://docs.sigstore.dev/cosign/signing/signing_with_containers/)
- [GoReleaser](https://goreleaser.com/)
