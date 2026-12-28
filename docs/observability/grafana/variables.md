---
type: reference
summary: "Grafana variable settings and regular expressions control dashboard filtering."
verified: "2026-12-28 homelab@958176b6"
---

# Grafana dashboard variables and regex patterns

This page lists the variables of the local-stack board **Microservices — OTel — Local**, their configuration, and regex patterns that filter and transform variable values. The cluster board has one variable, `$app` ([dashboard reference](dashboard-reference.md)). The metrics datasources on the cluster are described in [Grafana metrics datasource](datasources.md).

## Dashboard variables overview

The local board has **4 variables**. On the cluster, `Microservices (OTel)` keeps only `$app`, names its datasource by uid and uses Grafana's `$__rate_interval`.

### $DS_PROMETHEUS (datasource)

Legacy variable **name**. On local-stack the VictoriaMetrics datasource itself has type `prometheus`, so the variable lists that type.

```yaml
Type: datasource
Query: prometheus
Purpose: Select the metrics datasource
Default: VictoriaMetrics
```

### $app (application filter)

```yaml
Type: query
Query: label_values(go_goroutine_count, service_name)
Purpose: Filter by application name
Default: All
Include All: true
Multi-select: true
Regex: (none) - shows all apps

Options:
  - All (shows combined metrics from all apps)
  - one entry per service or worker that reports go_goroutine_count
```

**Label source (OTLP push):** The options are the values of `service_name`, the OTLP resource attribute `service.name` that VMAgent promotes to a label. On the cluster VMAgent also copies it to `app`. The app services push metrics via OTLP (no `/metrics` scrape, no ServiceMonitor relabel_configs). The variable is keyed off `go_goroutine_count` because that series is always present per app, whereas the request metric only appears once traffic flows.

**Usage in queries:**

```promql
# Example: RPS
sum(rate(http_server_request_duration_seconds_count{service_name=~"$app"}[$rate]))

# When "All" selected: service_name=~".*"
# When specific app: service_name=~"user"
# Multi-select: service_name=~"cart|user"
```

### $namespace (namespace filter)

```yaml
Type: query
Query: label_values(go_goroutine_count, deployment_environment_name)
Purpose: Filter by deployment environment, in spite of its name
Default: All
Include All: true
Multi-select: true
Regex: /^(?!kube-|default$).*/
```

**Label source (OTLP push):** The options come from the OTLP resource attribute `deployment.environment.name`. Docker Compose has no Kubernetes namespaces, so the list holds one value, `local`. No panel on the board reads `$namespace`.

**Regex breakdown:**

```regex
/^(?!kube-|default$).*/

^                    # Start of string
(?!                  # Negative lookahead (exclude patterns)
  kube-              # Anything starting with "kube-"
  |                  # OR
  default$           # Exactly "default"
)
.*                   # Match everything else
```

On a cluster, the same pattern on a real `namespace` label excludes `kube-system`, `kube-public`, `kube-node-lease` and `default`.

### $rate (rate interval)

```yaml
Type: custom
Values: 1m, 2m, 3m, 5m, 10m, 30m, 1h, 2h, 4h, 8h, 16h, 1d, 2d, 3d, 5d, 7d
Purpose: Time window for rate() and increase() functions
Default: 5m
```

**Usage in queries:**

```promql
# Example: Request rate
sum(rate(http_server_request_duration_seconds_count{service_name=~"$app"}[$rate]))

# When $rate = 5m
# Actual query: rate(...[5m])
```

## Common regex patterns

### Exclude patterns (negative lookahead)

```regex
# Exclude prefixes
/^(?!kube-|system-).*/

# Exclude suffixes
/^(?!.*-test$|.*-dev$).*/

# Exclude contains
/^(?!.*debug|.*temp).*/

# Exclude exact match
/^(?!default$|kube-system$).*/
```

### Include patterns

```regex
# Only production
/.*-prod$/

# Only specific prefix
/^monitoring-.*/

# Only versions
/.*(v1|v2|v3)$/

# Only running status
/.*Running.*/
```

### Extract patterns

```regex
# Extract version from "app-v2"
/.*-(v\d+)$/

# Extract environment from "app-prod-us"
/.*-([a-z]{2,4})-[a-z]{2}$/

# Extract region
/.*-(us|eu|asia)-.*/
```

### Complex combinations

```regex
# Production apps, not test, in specific regions
/^.*-service.*-(us|eu)(?!.*-test).*/

# Version 2+ only
/.*(v[2-9]|v\d{2,})$/

# Specific format: app-env-region
/^[a-z]+-[a-z]+-[a-z]{2}$/
```

## Best practices

### Do

**Use variables** instead of hardcoding names. **Add regex filters** to exclude system namespaces. **Enable "Include All"** for aggregate views. **Document regex patterns**. **Use multi-select** for namespace and app filters when needed.

### Don't

Do not hardcode namespace names in queries. Do not show system namespaces to end users. Do not use overly complex regex (keep it readable). Do not forget to set default values.

## Variable dependencies

The four variables of the local board are independent: no query of one reads another. To make `$app` follow a namespace choice, put the parent in its query, for example `label_values(go_goroutine_count{namespace=~"$namespace"}, app)` on the cluster. Grafana then refreshes `$app` when `$namespace` changes.

## Troubleshooting

### Variable shows no options

**Problem:** Dropdown is empty

**Solution:**

- Check VictoriaMetrics (VMSingle) is running
- Verify the variable's keying metric exists: `go_goroutine_count` (always present per app; the request metric only appears once traffic flows)
- Check that the regex filter isn't too restrictive
- If the query reads another variable, check the value of that one

### Regex not working

**Problem:** Namespaces still showing when they shouldn't

**Solution:**

- Test regex at https://regex101.com
- Ensure format: `/pattern/` (with slashes)

### Multi-select not working

**Problem:** Can't select multiple namespaces/apps

**Solution:**

- Check `"multi": true` in variable config
- Verify queries use `=~` not `=`
- Ensure `includeAll: true` is set for proper "All" option

## Quick copy-paste patterns

### Exclude system namespaces

```regex
/^(?!kube-|default$).*/
```

### Exclude monitoring namespaces (if needed)

```regex
/^(?!.*monitoring|.*prometheus).*/
```

### Only service apps (if using -service suffix)

```regex
/^.*-service.*/
```

### Production only

```regex
/.*-prod$/
```

### Version 2+

```regex
/.*(v[2-9]|v\d{2,})$/
```

## Related

### On this site

- [Grafana metrics datasource](datasources.md): the metrics datasources on the cluster
- [Grafana overview](README.md)

### External references

- [Grafana Variables Docs](https://grafana.com/docs/grafana/latest/variables/)
- [Prometheus Query Basics](https://prometheus.io/docs/prometheus/latest/querying/basics/)
- [Regex Quick Reference](https://regex101.com)
