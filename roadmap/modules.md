# Documentation sidebar

![The WAL chapter running locally](assets/modules-local.png)

See the [original mockup](assets/knowledge-base-modules-preview.png) and the [navigation reference](https://edwinphilip.github.io/guides/networking/).

## Organization

- Modules provides guided learning paths. The sidebar opens the module for the current URL and keeps the current chapter in view. The table of contents on the right lists only the article's headings.
- Use Reference for operational lookups. Of the snapshot's 326 Observability pages, 251 paths fall under `observability/runbooks`. Reference groups them by service or system. Search by alert ID, software or path.
- A file can appear in several learning paths but has only one URL. Global search uses the full catalog. Chapter numbers never generate new URLs.
- On small screens, select Browse guides to open the menu and Close menu to dismiss it. Modules shows Overview, chapters and Operations when available. Only pages with the Guide label qualify for modules.

## Current and proposed modules

Version 0.5 has 11 modules; modules 12–14 are planned. [modules.json](../knowledge/modules.json) is the source for the names, order and sources of the current ones.

| ID | Module | Source in docs/ or work still needed |
|---|---|---|
| 01 | Platform & GitOps | platform/ |
| 02 | Microservices & API | api/ and frontend/ |
| 03 | PostgreSQL 18 | databases/fundamentals/ and databases/ |
| 04 | Observability | observability/metrics, tracing, logging, profiling |
| 05 | Security & Secrets | security/ and secrets/ |
| 06 | Testing & Reliability | testing/ and observability/slo/ |
| 07 | Caching & Valkey | caching/ and api/caching.md |
| 08 | OpenTelemetry | observability/opentelemetry/ |
| 09 | ClickHouse Internals | observability/clickhouse/internals/ |
| 10 | Temporal & Workflows | api/temporal.md, api/workflows.md, platform/worker-autoscaling.md |
| 11 | CI/CD Engineering | platform/ci-cd/ |
| 12 | AI-Assisted Engineering | Needs its own public guide |
| 13 | Zero Trust & PKI | Add the reviewed lab |
| 14 | Infrastructure as Code | Add the Terraform documents |

### Initial YAML proposal for PostgreSQL

This YAML was the first design and is not implemented. The running site uses [modules.json](../knowledge/modules.json) with the fields described under "Check the configuration".

```yaml
modules:
  - id: postgresql
    order: 3
    title: PostgreSQL 18
    overview: docs/databases/fundamentals/README.md
    chapters:
      directory: docs/databases/fundamentals
      include: "[0-9][0-9]-*.md"
      sort: filename
    operations:
      - docs/databases/architecture.md
      - docs/databases/cloudnativepg.md
      - docs/databases/poolers.md
      - docs/databases/backup-policy.md
      - docs/databases/disaster-recovery.md
    runbooks:
      directory: docs/observability/runbooks/postgresql
```

## Check the configuration

- Give each module a unique `name`. Set `overview`, `chapters` and `operations` using paths relative to `docs/`. Omit the `.md` extension.
- Use `numbered` instead of `chapters` to select files in one directory whose names start with two digits and a hyphen. If you supply `labels`, provide one label per chapter.
- Check the [navigation tests](../scripts/site.test.mjs) and try the WAL chapter (04/14). Previous must lead to 03 and Next to 05.
