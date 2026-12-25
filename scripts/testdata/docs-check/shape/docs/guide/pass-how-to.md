---
type: how-to
summary: "Rotate the pooler password."
---

# Rotate the pooler password

Use this page when the pooler password is due. It leaves out the database's
own roles.

## Before you start

You need cluster access.

## Steps

1. Write the new secret.
2. Restart the pooler.

```html
<div>code is not checked — not even an em dash</div>
```

## Where it lives

| Object | File |
|---|---|
| Pooler secret | [`pooler.yaml`](repo:homelab/kubernetes/pooler.yaml) |

## Verify

The pooler logs one successful login.

## Roll back

Write the old secret again.

## Related

- [Why the pooler exists](pass-explanation.md)
