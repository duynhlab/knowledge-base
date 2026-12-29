---
type: runbook
summary: "Writing a live KV secret requires authenticated access after bootstrap revokes the initial root token."
---

# Add or write a KV secret on a live cluster

The bootstrap Job **revokes the root token** at the end of its first run
(RFC-0008), and the `root_token` field left in `openbao-init-keys` is an
**inert copy** — it authenticates nothing. Every ESO role is read-only.
Re-running the bootstrap Job seeds nothing (it detects the revoked root and
exits "already bootstrapped. Done." — learned live at the RFC-0021 W8
canary-salt seed).

Since [ADR-062](../../decisions/adr/ADR-062-staff-groups-sso/) the normal
write path is a **staff OIDC login**: the `infra-team` policy is `path "*"`
with `sudo`, so it writes KV.

| Item | Detail |
|---|---|
| Needs | membership in the Keycloak `infra-team` group (staff realm) |
| Leaves behind | an OIDC token that expires with its TTL (revoke-self for hygiene) |
| Fresh clusters | Do NOT need this — `make up` runs bootstrap with a live root and seeds every `bao kv put` in the script |

## Procedure

```bash
# 1. Log in as an infra-team member (opens a browser to Keycloak)
export BAO_ADDR=https://openbao.duynh.me   # or a port-forward to :8200
bao login -method=oidc

# 2. Write, verify, clean up
bao kv put secret/local/<category>/<service>/<name> key="value"
bao kv get secret/local/<category>/<service>/<name>
bao token revoke -self
```

Then force the ExternalSecret to pick it up:

```bash
kubectl annotate externalsecret <name> -n <ns> force-sync="$(date +%s)" --overwrite
```

## Variant: no `bao` CLI on the host (headless OIDC)

The OIDC login can be replayed with curl alone (the `keycloak-token.sh`
technique), exercised 2026-08-27 to seed `flux_web_client_secret`:

```bash
B=https://openbao.duynh.me
NONCE=$(head -c 16 /dev/urandom | base64 | tr -d '/+=')
# 1. auth_url for role `staff`, CLI-style redirect
AUTH_URL=$(curl -sk -X POST "$B/v1/auth/oidc/oidc/auth_url" \
  -d "{\"role\":\"staff\",\"redirect_uri\":\"http://localhost:8250/oidc/callback\",\"client_nonce\":\"$NONCE\"}" \
  | jq -r .data.auth_url)
# 2. drive the Keycloak login form with a cookie jar (extract the form action,
#    POST username/password), capture the 302 Location's code+state
# 3. complete: curl -sk "$B/v1/auth/oidc/oidc/callback?<query-from-302>&client_nonce=$NONCE"
#    -> .auth.client_token
```

Two traps, both measured:

- **KV-v2 HTTP merge-patch does not merge here** — it bumped the version and
  dropped the new key. Read the full data map, add the key, POST the whole
  map back (`v1/secret/data/<path>`).
- `bao operator generate-root` is not a way around the login (next section).

## If the issuer or the edge is down

There is currently no admin path without Keycloak and the edge. The recovery key
(`openbao-init-keys`, field `recovery_key`) does not give one:

- Since OpenBAO 2.6 `bao operator generate-root` calls the authenticated endpoint
  `sys/generate-root-token`, so it needs a privileged token before it starts. It
  answered **403** on Kind on 2026-08-07, 2026-08-25 and 2026-08-27
  ([RFC-0008](../../decisions/rfc/RFC-0008/)).
- The older endpoint `sys/generate-root` takes the recovery key without a token,
  but OpenBAO disables it by default since 2.5.3.

Do this instead:

1. Restore the issuer: Keycloak, then the edge. Both are GitOps, so start with
   `flux get kustomizations -A` and reconcile the one that failed. Then log in
   as above.
2. On Kind, if the issuer cannot be restored, rebuild the cluster (`make down`,
   then `make up`). This deletes all cluster data, and the bootstrap seeds fresh
   secrets.

**A way out that is not configured:** the listener option
`disable_unauthed_generate_root_endpoints = false` enables the older endpoint
again. The platform does not set it, and nobody has tested the path here. It goes
into the `listener "tcp"` block of
`kubernetes/infra/controllers/secrets/openbao/helmrelease.yaml`, and the chart
replaces a server pod only when you delete it (`OnDelete`). The `bao` command
still calls the newer endpoint, so the attempt goes through the HTTP API
(`/v1/sys/generate-root/attempt` and `/v1/sys/generate-root/update`). While the
option is on, any client that reaches the listener can start or cancel an
attempt. OpenBAO advises to enable it only for the time it takes to create the
token.

## If the secret is also seeded by the bootstrap script

Add the `bao kv put` line to
`kubernetes/infra/configs/secrets/openbao-bootstrap/configmap.yaml` **as well**
(fresh clusters seed from there), and do the write above for the cluster
already running. One without the other leaves either the live cluster or the
next `make up` without the value.

## The proper fix (planned)

A scoped **AppRole/Kubernetes-auth role with write on `secret/data/local/*`**
for operator seeding would give a path that does not depend on the issuer — an
RFC-0008 follow-up. Until then the trade-off is deliberate: no standing write
credential exists to steal.
