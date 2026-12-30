---
type: hub
summary: "Follow a pull request through checks, build and promotion to a release."
verified: "2026-12-30 homelab@95b11f43"
---

# CI/CD

A release tag points to the expected commit. How can you tell whether the image passed the same checks as the build on the integration branch? Follow its digest from the first successful build to promotion.

## Chapters

1. [Delivery standards](standard.md) — Locate the permissions, pinned actions and required checks.
2. [Pipeline stages](pipeline.md) — Compare the jobs triggered by a pull request, a push and a tag.
3. [Quality gates](testing-and-quality.md) — Read test results and identify the gate that stopped a build.
4. [End-to-end tests with k6](k6.md) — Read the assertions behind a gate verdict.
5. [From branch to release](branching-and-release.md) — Follow a change from the integration branch to a release tag.

## Which artifact shipped?

The example pipeline builds an image on `dev` and promotes it on release. Compare the digest recorded by the build with the digest behind the release tag. A matching commit alone cannot tell you whether someone rebuilt the image.

## Reference

- [Release reference](release-map.md) — workflow templates, versioning and image naming.
- [Branch rules](rulesets.md) — checks a pull request must pass.
- [Application delivery](../platform/application-delivery.md) — follow the promoted artifact into the cluster.
