---
type: explanation
summary: "Why the pooler multiplexes sessions."
---

# Connection pooling

A pooler keeps few server connections and lends them to many clients. This
page explains the mechanism; the exact settings are in the reference.

## Why it exists

One server connection for each client does not scale.

## How it works

A client borrows a connection for one transaction. `MUST` in code is not prose.

### Modes and when they apply

Session mode and transaction mode.

## Envoy Gateway and Kyverno

A topic section made of product names.

## On this platform

**Note:** the pooler runs as a sidecar. See <https://example.com/pooler> and
[the manifest](repo:homelab/kubernetes/pooler.yaml).

| Setting | Value |
|---|---|
| `pool_size` | 10<br>per database |

## Limits

Prepared statements need session mode.

## Related

- [The reference](pass-reference.md)
