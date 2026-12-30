---
type: reference
summary: "Look up workflow triggers, branch promotion, release artifacts and the example application templates."
verified: "2026-12-30 homelab@95b11f43"
---

# Release reference

Use this reference to check the release conventions of an application repository. Infrastructure and library repositories have their own release process.

## Workflow files

[`templates/check.yml`](templates/check.yml) and
[`templates/build.yml`](templates/build.yml).

| Quick facts | |
|---|---|
| **Repositories covered** | 13 application repos: 11 Go services, and two React SPAs (`frontend`, `admin-service`). Libraries and infrastructure repos are trunk-based and out of scope |
| **Workflow files per repo** | `check.yml` (pull requests) and `build.yml` (pushes and `v*` tags) |
| **Shared library** | `duynhlab/gha-workflows`, pinned by commit SHA and bumped by Dependabot. One `check.yml` (`language: go` or `node`), `security.yml` and `build.yml` serve every repository |
| **Branches** | `dev` (default, integration) and `main` (releases) in all 13 repositories; feature branches squash-merge into `dev`, and a promotion pull request merges `dev` into `main` with a merge commit: [ADR-091](../decisions/adr/ADR-091-dev-and-main-branch-promotion/README.md). `uat` is optional and off |
| **Images** | Built once per source tree on `dev`; `main` reuses the image and a `v*` tag promotes it: [ADR-092](../decisions/adr/ADR-092-promote-the-tested-image-on-release/README.md) |
| **Environments** | Kind runs `dev` images through the `homelab` pins (`sha-<short>`), which [Branching and release](branching-and-release.md#where-it-lives) lists; the mini-PC homelab that will run tags is [RFC-0011](../decisions/rfc/RFC-0011/) (provisional, not deployed) |
| **Release artifact** | Image `ghcr.io/duynhlab/<repo>/<repo>:X.Y.Z`, the same digest the gates tested, Cosign-signed; Go services also publish a GoReleaser binary on GitHub Releases |

## Deployment checks

- [Application delivery](../platform/application-delivery.md): how a pinned image tag
  becomes a HelmRelease.
- [Kind E2E audit](repo:homelab/docs/operations/kind-e2e-audit.md): the cluster gate a release must pass.
- [Kyverno](../security/kyverno.md): the admission rules every pinned image must meet.

## Related

Return to the [CI/CD overview](README.md).
