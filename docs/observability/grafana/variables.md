---
type: reference
summary: "Grafana variable settings and regular expressions control dashboard filtering."
verified: ""
---

# Grafana dashboard variables and regex patterns

This page lists the Grafana dashboard variables, their configuration, and the regex patterns that filter and transform variable values. It describes dashboard version 1.0. The datasource that `$DS_PROMETHEUS` selects is described in [Grafana metrics datasource](datasources.md).

## Dashboard variables overview

This dashboard uses **4 dynamic variables** to filter and customize the metrics display.

### $DS_PROMETHEUS (datasource)

Legacy variable **name**; it selects the **VictoriaMetrics** Grafana datasource (`victoriametrics-metrics-datasource`), not a `type: prometheus` datasource.

```yaml
Type: datasource
Query: victoriametrics-metrics-datasource
Purpose: Select VictoriaMetrics datasource (same VMSingle backend)
Default: VictoriaMetrics
```

### $app (application filter)

```yaml
Type: query
Query: label_values(go_goroutine_count{namespace=~"$namespace"}, app)
Purpose: Filter by application name
Default: All
Include All: true
Multi-select: true
Regex: (none) - shows all apps

Options:
  - All (shows combined metrics from all apps)
  - auth
  - user
  - product
  - cart
  - order
  - review
  - notification
  - shipping
  - (auto-discover new apps)
```

**Label source (OTLP push):** The `app` label comes from the OTLP resource attribute `service_name`, which VMAgent relabels to `app` on ingest. The app services push metrics via OTLP (no `/metrics` scrape, no ServiceMonitor relabel_configs). The variable is keyed off `go_goroutine_count` because that series is always present per app, whereas the request metric only appears once traffic flows.

**Usage in queries:**

```promql
# Example: RPS
sum(rate(http_server_request_duration_seconds_count{app=~"$app", namespace=~"$namespace"}[$rate]))

# When "All" selected: app=~".*", namespace=~".*"
# When specific app: app=~"auth", namespace=~"auth"
# Multi-select: app=~"auth|user", namespace=~"auth|user"
```

### $namespace (namespace filter)

```yaml
Type: query
Query: label_values(go_goroutine_count, namespace)
Purpose: Filter by Kubernetes namespace
Default: All (service namespaces: auth, user, product, etc., and monitoring)
Include All: true
Multi-select: true
Regex: /^(?!kube-|default$).*/

Options:
  - auth
  - user
  - product
  - monitoring
  - (any user namespaces, excluding system ones)
```

**Label source (OTLP push):** The `namespace` label comes from the OTLP resource attribute `k8s_namespace_name`, which VMAgent relabels to `namespace` on ingest, not from ServiceMonitor relabel_configs (the app services push OTLP, they are not scraped).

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

**Excluded namespaces:**

- `kube-system`
- `kube-public`
- `kube-node-lease`
- `default`

**Usage in queries:**

```promql
# Example: Pod restarts
sum(kube_pod_container_status_restarts_total{namespace=~"$namespace"})
```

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
sum(rate(http_server_request_duration_seconds_count{app=~"$app"}[$rate]))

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
/.*-([a-z]{2,4})$/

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

**Use variables** instead of hardcoding names. **Add regex filters** to exclude system namespaces. **Enable "Include All"** for aggregate views. **Document regex patterns** (like this file!). **Use multi-select** for namespace and app filters when needed.

### Don't

Do not hardcode namespace names in queries. Do not show system namespaces to end users. Do not use overly complex regex (keep it readable). Do not forget to set default values. Do not forget that `$app` cascades from `$namespace` selection.

## Variable dependencies

Variables have dependencies (cascading filters):

```text
$DS_PROMETHEUS (independent)
    ↓
$namespace (independent)
    ↓
$app (filters by namespace - cascades from $namespace)
    ↓
$rate (independent)
```

**Example flow:**

1. Select namespace: `auth`, `user`, `product`, etc. (service-specific) or `monitoring` (for monitoring components)
2. App dropdown refreshes → shows: `auth`, `user`, `product`, etc. (filtered by selected namespace)
3. Select app(s): `auth` (can select multiple apps)
4. Queries update automatically with selected namespace and app filters

## Troubleshooting

### Variable shows no options

**Problem:** Dropdown is empty

**Solution:**

- Check VictoriaMetrics (VMSingle) is running
- Verify the variable's keying metric exists: `go_goroutine_count` (always present per app; the request metric only appears once traffic flows)
- Check namespace filter isn't too restrictive
- Verify namespace variable is set correctly (affects app variable)

### Regex not working

**Problem:** Namespaces still showing when they shouldn't

**Solution:**

- Test regex at https://regex101.com
- Ensure format: `/pattern/` (with slashes)
- Check Grafana version (regex syntax varies)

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

- [Grafana metrics datasource](datasources.md): the datasource that `$DS_PROMETHEUS` selects
- [Grafana overview](README.md)

### External references

- [Grafana Variables Docs](https://grafana.com/docs/grafana/latest/variables/)
- [Prometheus Query Basics](https://prometheus.io/docs/prometheus/latest/querying/basics/)
- [Regex Quick Reference](https://regex101.com)
