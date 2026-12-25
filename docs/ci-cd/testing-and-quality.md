---
type: how-to
summary: "Write tests for a Go service that match the existing repositories, run the checks CI runs, and meet the SonarQube Cloud gate."
verified: ""
---

# Testing and quality gates

This page shows how the Go services are tested, linted and measured in CI, and what a change must pass before it merges. Use it to write tests that match the existing repositories and to reproduce a CI failure on your machine. It leaves out the pipeline jobs ([Pipeline](pipeline.md)) and the release gate ([Branching and release](branching-and-release.md)).

## Before you start

- The repository is one of the 11 Go services. The React SPAs call the same `check.yml` with `language: node`: `npm run build` in `Test`, `npm run lint` in `Lint`, no unit tests or coverage yet.
- The integration test command needs a Docker daemon.
- The pre-push commands use `golangci-lint`. The `check.yml` default is v2.14.0. A repository that pins it in `tools/go.mod` uses that version.

## Steps

### Pre-push checklist

1. Run these commands in the service repository before you push. CI runs the same commands.

   ```bash
   GOTOOLCHAIN=auto go build ./...
   golangci-lint run --timeout=5m --config=.golangci.yml ./...
   go test -race ./...
   go test -tags=integration ./internal/core/repository/...   # needs a Docker daemon
   ```

2. Compute new-code coverage for the lines you changed.

## What to test where

Tests follow the three layers of the service. Each layer boundary is the seam where you replace the layer below with a mock.

| Layer | Package | Test type | Replaced by a mock |
|---|---|---|---|
| Web | `internal/web/v1` | Unit: `httptest` + Gin test mode | The Logic service interface |
| gRPC | `internal/grpc/v1` | Unit: call the handler directly | The Logic service interface |
| Logic | `internal/logic/v1` | Unit: pure | The repository interface |
| Middleware, config | `middleware`, `config` | Unit: table-driven | n/a |
| Repository | `internal/core/repository` | **Integration**: real PostgreSQL | Nothing |

CI runs the unit tests as `go test -race -coverprofile=coverage.out ./...`.

Conventions:

- Use the standard library `testing` package. No testify, no gomock.
- Write mocks by hand: a struct that implements the interface with fields for the result and the error.
- Use table-driven subtests.
- testcontainers is the only test-only dependency, and only behind the `integration` build tag.

## Integration tests

The repository layer (`./internal/core/repository/...`) runs against a real PostgreSQL started by testcontainers, with the migrations of the repository applied.

1. Put the test next to the code it tests, with the build tag on the first line:

   ```go
   //go:build integration
   ```

2. Start PostgreSQL, apply `db/migrations/sql/*.up.sql`, and test each repository method, including not-found and idempotent paths.
3. Wait on the log line, twice. PostgreSQL opens its port during the first start of `initdb`, then restarts. Waiting on the port gives you a connection that is reset a moment later.

   ```go
   testcontainers.WithWaitStrategy(
       wait.ForLog("database system is ready to accept connections").
           WithOccurrence(2).
           WithStartupTimeout(90 * time.Second),
   )
   ```

In CI, the `check / Integration Test` job runs on the Docker daemon of the runner, and PostgreSQL starts as a sibling container. Ryuk is disabled (`TESTCONTAINERS_RYUK_DISABLED=true`): the runner is thrown away after the run, and the connect step of Ryuk hung on hosted runners. The `t.Cleanup` of each test removes its container.

Each run pulls the PostgreSQL image, which is most of the time of the job.

The integration build tag keeps the Docker SDK out of the service binary. `go build ./...` does not link it.

## Lint

The `check / Lint` job runs only on pull requests and runs two passes:

1. `golangci-lint` with the `.golangci.yml` of the repository.
2. The fleet lint policy, `.github/lint/golangci-policy.yml` from `gha-workflows` at the pinned SHA (`policy-lint: true`). With `policy-lint-blocking: true`, which every Go service sets, a policy finding fails the job.

## SonarQube Cloud gate

Each Go service has a SonarQube Cloud project `duynhlab_<repo>`, in the US region that `sonarqube.yml` targets by default, with a Quality Gate of **at least 80% coverage on new code**, plus the default reliability, security and duplication conditions. New code means the lines the pull request changed, so the gate asks for tests on what you touch, not a backfill.

The `sonar` job merges both coverage files, so integration-tested repository code counts:

```yaml
sonar:
  needs: [check, gitleaks]
  uses: duynhlab/gha-workflows/.github/workflows/sonarqube.yml@<sha> # main
  with:
    project-key: 'duynhlab_${{ github.event.repository.name }}'
    organization: 'duynhlab'
    fail-on-quality-gate: false
    integration-coverage: true   # coverage.out + coverage-integration.out
  secrets:
    SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}
```

- **The gate is measured, not enforced.** Every service passes `fail-on-quality-gate: false`, so a red gate does not fail CI or block a merge. A red gate on `main` in the SonarQube Cloud UI is still the signal to add tests. Enforcing it means setting `true` and adding the check to the [ruleset](rulesets.md).
- **Coverage exclusions** count against the percentage only. The files are still analysed. Set them with the `coverage-exclusions` input: `**/cmd/**`, `**/internal/core/database.go`, `**/db/migrations/**`, `**/mocks/**`, `**/*_mock.go`. The repository layer is not excluded.
- **Automatic Analysis must be off** in the SonarQube Cloud project (Administration → Analysis Method). SonarQube Cloud refuses a CI analysis while Automatic Analysis is on.
- The workflow needs the `SONAR_TOKEN` repository secret.

## Verify

All four commands of the [pre-push checklist](#pre-push-checklist) must pass. A change whose new-code coverage is below 80% turns the SonarQube Cloud gate red on `main`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Local integration runs start to hang | Leftover containers have filled the Docker daemon. Remove them with the command below the table |
| `unparam` reports that a parameter always receives the same value | A test calls an unexported helper with the same constant arguments production uses. Test the helper with varied arguments |

The next command removes every container that testcontainers left on the local Docker daemon:

```bash
docker rm -f $(docker ps -aq --filter label=org.testcontainers=true)
```

## Related

### On this site

- [Pipeline](pipeline.md): the jobs that run these checks.
- [Branching and release](branching-and-release.md): the release gate that follows a merge.
- [Rulesets](rulesets.md): where a check becomes required.
- [CI/CD standard](standard.md): the rule that the SonarQube Cloud gate does not yet meet.

### External references

- [testcontainers-go: PostgreSQL module](https://golang.testcontainers.org/modules/postgres/)
- [golangci-lint](https://golangci-lint.run/)
- [SonarQube Cloud: test coverage](https://docs.sonarsource.com/sonarqube-cloud/enriching/test-coverage/overview/)
