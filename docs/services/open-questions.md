---
type: audit
summary: "The open questions about the services guides: statements that may be wrong or stale, and why."
verified: ""
---

# Open questions about the services guides

These are doubts raised while the pages were restructured. Nobody has checked them against the platform yet. No page was changed on their account.

## API contracts

Page: [services/README.md](README.md).

| Statement on the page | Doubt |
|---|---|
| The contracts were checked against "12 API service repositories". | The Service contracts table lists 11 services plus Backoffice. The catalog says "eleven Go microservices", and the communication page says both ten repositories and eleven services. |
| Contracts are described as `docs/services/{service}.md`. | They now sit in `docs/services/api/{service}.md`. The communication page has the same old form. |
| Updating this area: the v2 template has "At a glance + Identity + 15-part outline". | The `service-api` type lists 14 sections, and none is named At a glance or Identity. The text may describe the template from before the page standard. |
| Link texts use old file names: `api.md`, `microservices.md`, `workflows.md`, `observability.md`, `caching.md`, `_template-service.md`. | The pages were renamed. Should the link texts follow? |
| Related areas links the local-stack README in the platform repository. | The link sits outside a "Where it lives" table, which is where the standard puts links to files. |

## Microservices catalog

Page: [catalog.md](catalog.md).

| Statement on the page | Doubt |
|---|---|
| Known gaps: the row on the plaintext ClickHouse hop and the 90-day funnel links the verification section of the analytics contract. | Every other row links the Limits section of its contract. Are the analytics gaps also under its Limits? |

## API and service communication

Page: [communication.md](communication.md).

| Statement on the page | Doubt |
|---|---|
| Protected route conventions: fixed 2026-08-22 "on all six services that serve `/protected/`". | The services hub and the catalog say seven. Six may predate analytics. |
| Kubernetes HTTP/2 load balancing: rendered by the `duynh` chart; the headless twin was removed in `mop` 0.14. | Two chart names appear in one sentence. Is one the old name of the other? |
| Kubernetes HTTP/2 load balancing: "A single address is acceptable at current replica counts." | The earlier wording was ambiguous: it could also mean that headless DNS or a mesh is acceptable. Is this the right reading? |
| Collection noun rule: auth is a deliberate process-oriented exception. | The Authentication section says the auth-service surface is deleted and `/auth/v1/*` matches nothing. The exception may be history. |
| Collection noun rule: "Three kinds of route are exceptions to the rule" | The earlier page named analytics, then auth and checkout, then called mockpay the third exception. Is three the right count? |
| Audience segments: "The real security fence is NetworkPolicy, not merely the absence of a route." | Edge exposure on the same page says the route path enforces this and NetworkPolicy is the second fence. The two statements read as opposed. |
| The image source line labels the file `api/platform-api.drawio`. | The link goes to `diagrams/platform-api.drawio`. The label may be an old folder name. |
| Versioning and compatibility: "Deprecated HTTP aliases remain mounted during their migration window." | The platform's rule elsewhere is a clean cutover with no migration period. Is any alias still mounted? |
| The topology diagram draws shipping in the "Comms domain" and inventory alone in the "Fulfillment domain". | Does this match the `platform.duynhlab.dev/domain` labels? |

## Identity and tokens

Page: [identity.md](identity.md).

| Statement on the page | Doubt |
|---|---|
| Two layers: 7 `jwt-edge` policies and 6 `jwt-edge-staff` policies. | The admin portal page says seven `/protected/` route groups carry `jwt-edge-staff`, and the env table on this page lists seven staff services. Is it 6 or 7? |
| The env contract: the `identity` NetworkPolicy allows JWKS egress from exactly eleven namespaces. | The NetworkPolicies page describes an ingress allow into `identity` for ten service namespaces. Is it eleven or ten, and is the policy ingress and not egress? |
| Getting a token for tests: the staff example carries a username and a password. | Confirm that it is a demo identity that may be published. |
| Contract summary: refresh rotation with reuse revocation. | No record is linked for it. The realm table says `refreshTokenMaxReuse: 0`, which is consistent but was not verified. |

## Graceful shutdown

Page: [graceful-shutdown.md](graceful-shutdown.md).

| Statement on the page | Doubt |
|---|---|
| Manual testing: the expected output lists `"Database closed"` and `"Tracer shutdown complete"`. | The code pattern on the page logs `"Database pool closed"` and `"OpenTelemetry shutdown complete"`, and a gRPC line that the output does not show. The output looks older than the code. |
| The components diagram, the shutdown sequence and "Architecture decisions" show three cleanup steps. | "Cleanup order" and the code show five (HTTP, gRPC, DB, `process.stopped`, OTel SDK). Neither diagram shows the readiness drain delay. |
| Common failure modes: add a `preStop` hook with a small sleep. | The contract solves that case with `READINESS_DRAIN_DELAY`, and nothing says the chart sets a `preStop` hook. The row may predate the readiness drain. |
| The `terminationGracePeriodSeconds` example uses a 15s buffer (5s + 10s + 15s = 30s). | The YAML comment and the decisions table use `shutdown_timeout` (10s) plus a buffer of 20s, which leaves the drain delay out. The two descriptions of the buffer differ. |
| Environment variables: the `Max` values `60s` and `30s`. | They have no source on the page. Do the services enforce them? |
| Current configuration: since ADR-054 the order worker is a raw pod template. | The page lists `order-worker` as outside the contract. Why is its budget described here? |

## Shared Go library `pkg`

Page: [pkg.md](pkg.md).

| Statement on the page | Doubt |
|---|---|
| RFC-0031 as built, "Still planned": machine enforcement of the version floor, and the Weaver registry. | The first item then says the lint policy runs blocking in all ten services since 2026-09-25, and the second is marked shipped 2026-09-24/25. Both read as done. "History" on the page also says machine enforcement is planned. |
| Adoption: the module pins of the fleet, for example `obsx` `v0.48.0` and `dbx` `v0.38.0`. | The table has no date. The newest tags on 2026-12-15 are higher for all seven modules, and the release ledger says to pin `dbx` `v0.40.1` or later. The values may be the 2026-10-01 state. |
| Why the split, concretely: a change touched nine of thirteen modules. | The page counts 12 modules today, and 15 before 2026-09-24. A count of 13 at the split is consistent, but the page never says so. |
| Version notes: `temporalx` v0.43.0 rewrites to `error.type` and `error.message`. | v0.44.0 changes the key to `exception.message`, while the v0.43.0 row of the release ledger still describes `error.message` as the `slogx.Err` shape. |
| Version notes: `logger/slogx` `v0.1.0`, "The facade is published." | The earlier page gave only the tag and the date. The wording comes from the release ledger row for the same tag. |
| Consumer matrix: the column `n` is the number of modules. | The explanation is an inference. It agrees with the row cells that were counted (user 7, inventory 9 with `proto`). |

## Release history of `pkg`

Page: [pkg-releases.md](pkg-releases.md).

| Statement on the page | Doubt |
|---|---|
| Newest tags: `temporalx` `v0.46.0`, `httpmw` `v0.5.0` and `grpcx` `v0.39.0` carry the workload profile labels. | The earlier line could be read as `grpcx` only. The ledger row of 2026-12-15 supports all three. Confirm that reading. |
| Conventions: a tag line that lists several versions lists its modules in the same order. | This is an inference. It was checked against three rows only (2026-12-15, 2026-10-01, 2026-08-25). |
| Per-module tags: the order of the rows. | The rows are not in date order. The `v0.37.0` row of 2026-08-12 and the `obsx` `v0.39.2` and `v0.39.0` rows of 2026-09-18 sit between August rows. |
| Per-module tags: `obsx` `v0.49.0` names CVE-2026-116591. | The number has six digits after the year. Is it right? |

## Browser applications

Page: [services/frontend/README.md](frontend/README.md).

| Statement on the page | Doubt |
|---|---|
| The two applications: "26 operations, 6 services". | The admin portal page says seven services, and the admin contract says 27 operations over 24 paths across 7 services. |

## Admin portal

Page: [services/frontend/admin-portal/README.md](frontend/admin-portal/README.md).

| Statement on the page | Doubt |
|---|---|
| Deployment: `0.3.0` must not land before order-service `2.2.0`. | The shared package page lists order at `v2.10.1`, so the warning may be history. |
| The SSO idle timeout is "1800 s". | The identity page says 30 min for the staff realm. It is the same value in two units. Which form should both use? |
