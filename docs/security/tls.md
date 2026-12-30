---
type: explanation
summary: "Explain what a TLS connection proves, follow a certificate to its trust anchor and find why a handshake fails."
verified: "2026-12-30 homelab@875ee8b0"
---

# TLS and certificates

This page explains what TLS protects, how a client decides to trust a certificate, and what breaks when a certificate expires. It is for an operator who has to configure or debug an encrypted connection. It leaves out the state of each connection on the platform, which is in the [TLS hop inventory](../networking/tls-hops.md).

## Why it exists

A plain connection trusts the network. Anyone on the path can read it, change it, or answer in place of the server.

TLS gives a connection three properties:

| Property | Meaning |
|---|---|
| Authentication | The server proves its identity. The client can prove its own too |
| Confidentiality | Only the two ends can read the data |
| Integrity | A change on the way is detected |

It is as important to know what TLS leaves visible. An observer still sees the two addresses and ports, the timing and the amount of data. The requested host name is also readable, because the client normally sends it in its first message, before any key exists.

TLS also says nothing about the honesty of the server. It proves that you reached the holder of a name. It does not prove that the application behind the name is safe, and it stops at the point where the connection ends.

## How it works

### The TLS 1.3 handshake

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    C->>S: ClientHello with key share and host name
    S->>C: ServerHello with key share
    Note over C,S: Both sides derive keys. Everything after this is encrypted
    S->>C: Certificate
    S->>C: CertificateVerify, a signature over the handshake
    S->>C: Finished
    C->>C: Check chain, host name, dates and signature
    C->>S: Finished
    C->>S: Application data
    S->>C: Application data
```

The handshake does two separate jobs. The key shares create a secret that only the two ends know. The certificate and the signature then prove who the other end is.

The order matters for debugging. A certificate is public, so showing one proves nothing. `CertificateVerify` is the proof: the server signs the handshake with the private key that belongs to the certificate.

Encryption without the second job is weak. A client that skips the certificate check can hold a perfectly encrypted conversation with an attacker.

### Chain of trust

A client does not know every server. It knows a small set of certificate authorities (CAs), its **trust anchors**. A server certificate, the **leaf**, is trusted when a chain of signatures leads from it to one of those anchors.

```mermaid
flowchart LR
    A["Trust anchor<br/>root CA, held by the client"] -->|signs| I["Intermediate CA<br/>sent by the server"]
    I -->|signs| L["Leaf certificate<br/>sent by the server"]
    L -->|contains| N["DNS names and dates"]
```

The client checks four things:

1. Each signature leads to an anchor that the client already has.
2. The current time is inside the validity dates.
3. The name that the client asked for is in the certificate.
4. The server holds the matching private key.

The server has to send the intermediate certificates. When it forgets one, a client that has the intermediate cached succeeds and another client fails. That is why "it works in my browser" does not settle a TLS question.

### The name in the certificate

The names live in the **subject alternative name** (SAN) extension. Current guidance, RFC 9525, says that a client does not use the older Common Name field to identify a service.

A wildcard covers one label. `*.example.com` matches `api.example.com`. It does not match `example.com` or `a.b.example.com`.

The client compares the name that it dialled. A pod that connects by IP address or by a short Service name fails when the certificate lists only the full DNS name.

### Public and private CA

| Item | Public CA | Private CA |
|---|---|---|
| Who trusts it | Browsers and operating systems, by default | Only clients that you give the CA certificate to |
| Proof before issue | Control of the domain, for example with an ACME challenge | Your own rules |
| Good for | Names that the public uses | Names inside a cluster |
| Your work | Renewal | Renewal, delivery of the CA certificate, and care of the CA key |

A private CA is not weaker. Its weak point is delivery. A client without the CA certificate fails, and the tempting repair is to turn verification off.

## Encrypted is not verified

Database clients make the difference visible, because PostgreSQL names each level with `sslmode`:

| `sslmode` | Encrypted | Chain checked | Host name checked |
|---|---|---|---|
| `disable` | No | No | No |
| `allow` | Only if the server insists | No | No |
| `prefer`, the `libpq` default | If the server offers it | No | No |
| `require` | Yes | No | No |
| `verify-ca` | Yes | Yes | No |
| `verify-full` | Yes | Yes | Yes |

`require` stops a passive listener. It does not stop somebody who redirects the connection, because the client accepts any certificate. `verify-full` stops both.

**Note:** `libpq` has one exception. When a root CA file exists, `require` behaves like `verify-ca`. The PostgreSQL documentation advises against relying on that. Other drivers have their own defaults, so read the documentation of the driver in use.

The same trap exists elsewhere under other names: `insecureSkipVerify`, `curl -k`, "trust all certificates". Each keeps the encryption and drops the proof of identity.

## Mutual TLS

In ordinary TLS only the server shows a certificate. In **mutual TLS** (mTLS) the server also asks for one, and the client proves that it holds the matching key.

It gives a workload an identity that no password carries. It also doubles the certificate work: every client now has something that expires. And it answers only "who is this?". The server still needs a rule that says what this identity may do.

## Where TLS ends

| Pattern | What the proxy does | What the proxy can see | Between proxy and backend |
|---|---|---|---|
| **Termination** | Holds the certificate and decrypts | Paths, headers and tokens | Plain, unless you add more |
| **Passthrough** | Forwards encrypted bytes | The host name in the first message | The same TLS session, up to the backend |
| **Re-encryption** | Decrypts, then opens a second TLS connection | Paths, headers and tokens | A second session with its own certificate check |

Routing by path, checking a JWT and limiting requests all need termination, because the proxy has to read the request. In the Gateway API, termination and passthrough are modes of a listener. Re-encryption is a separate object, `BackendTLSPolicy`, which names the CA and the host name to check on the backend.

"We use TLS" is therefore not a full answer. Ask for each hop: is it encrypted, who issued the certificate, and does the client verify it?

## Expiry, renewal and reload

A certificate has an end date, and the failure at that date is total: from that moment every verifying client refuses a new connection. Automation has three steps, and each can fail alone:

```mermaid
flowchart LR
    A["Renew<br/>a new certificate is issued"] --> B["Deliver<br/>the new file reaches the process"]
    B --> C["Reload<br/>the process serves it"]
    C --> D["Client sees the new end date"]
```

- **Renew.** cert-manager renews ahead of the end date. `renewBefore` sets how far ahead. By default it renews two thirds of the way through the lifetime.
- **Deliver.** Kubernetes updates a mounted Secret after a delay. A Secret mounted with `subPath` does not receive updates, and neither does an environment variable in a running container.
- **Reload.** Many processes read the certificate once, at start. They keep serving the old one until a signal or a restart.

Measure the end date where the client sees it, not only where the certificate is stored. A `Certificate` object can be `Ready` while the listener still serves the old file.

A CA needs a slower change. Clients have to trust the old CA and the new CA together before any server moves to the new one. The platform steps are in [CA rotation](../networking/cert-manager-setup.md#ca-rotation).

## Diagnose a failure

These commands only read. Replace the names with your own. `ca.crt` is the CA certificate that the client is supposed to trust.

| Symptom | Likely cause | Command |
|---|---|---|
| `unable to get local issuer certificate` | The client does not have the CA, or the server sent an incomplete chain. Look for the intermediate in the output | `openssl s_client -connect HOST:443 -servername HOST -showcerts </dev/null` |
| Works with one CA file and not with another | A wrong or old trust anchor | `curl -v --cacert ca.crt https://HOST/` |
| `hostname mismatch`, or `no alternative certificate subject name matches` in `curl` | The dialled name is not in the SAN | `openssl s_client -connect HOST:443 -servername HOST </dev/null \| openssl x509 -noout -ext subjectAltName` |
| `certificate has expired` | Renewal, delivery or reload failed | `openssl s_client -connect HOST:443 -servername HOST </dev/null \| openssl x509 -noout -issuer -dates` |
| The wrong certificate comes back | The host name was missing or did not match a listener | Repeat the command with another `-servername` and compare |
| One replica of several fails | One address still serves an old certificate | `curl -v --resolve HOST:443:ADDRESS https://HOST/` |
| `openssl s_client` gets no certificate from PostgreSQL | PostgreSQL normally switches to TLS inside its own protocol, so the client has to ask for it | `openssl s_client -starttls postgres -connect HOST:5432 </dev/null` |

`certificate verify failed` and `curl` exit code 60 do not name the cause. An unknown CA, a wrong host name and an expired certificate all give them, so read the rest of the message.

By default `openssl s_client` continues after a failed verification. Add options that make it act like a strict client:

```bash
openssl s_client -connect "$HOST:443" -servername "$HOST" \
  -CAfile ca.crt -verify_hostname "$HOST" -verify_return_error </dev/null
```

The certificate list from `-showcerts` is what the server sent. It is not a verified chain.

**Note:** macOS ships different tools under the same names. Its `/usr/bin/openssl` is LibreSSL, and version 3.3.6 has no `-verify_hostname`, no `-ext` and no `-starttls postgres`. Install OpenSSL 3 for these commands. The `curl` of macOS can accept a certificate that the system trusts even when `--cacert` names another CA, so a success there does not prove that your CA file is right.

## On this platform

The browser connection ends at Envoy Gateway. One wildcard certificate, `platform-edge-tls`, covers `duynh.me` and `*.duynh.me`. Port 80 only redirects to HTTPS. On the Kind cluster the private CA `homelab-ca` signs this certificate, so a browser warns until it trusts that CA. Let's Encrypt is planned for production, and no production cluster deploys it yet.

Behind the edge the picture is mixed:

| Path | State |
|---|---|
| Browser to the edge | TLS, checked by the browser |
| Edge to services, and service to service | Plain |
| Service to pooler, and pooler to PostgreSQL | TLS with `verify-full` |
| Keycloak, the OpenBAO database engine and pgroles to PostgreSQL | TLS without verification |
| Temporal to PostgreSQL | Plain |

The database path shows both halves of the lesson. The [connection poolers](../databases/postgresql/poolers.md#tls) end the client's TLS session and open a second verified one to PostgreSQL, which is re-encryption. Keycloak, the OpenBAO database engine and pgroles are encrypted, and they would not notice a false server. There is no mTLS between services. It is part of the target in [RFC-0020](../decisions/rfc/RFC-0020/README.md).

Reload has a different answer for each server. PgDog gets a signal from a sidecar when its certificate file changes. CloudNativePG reloads the certificate of the PostgreSQL servers without a restart. The edge receives the new certificate from its controller. Because that push can stall, two alerts read the days left on the certificate that Envoy is serving, and others read the `Certificate` objects.

| Object | File |
|---|---|
| Edge certificate, 90 days, renewed 15 days ahead | [`certificate.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/certificate.yaml) |
| Edge listeners and the redirect | [`gateway.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/gateway.yaml) |
| Issuers, with the private CA | [`clusterissuers.yaml`](repo:homelab/kubernetes/infra/configs/cert-manager/clusterissuers.yaml) |
| Check that the pooled and direct service hops verify the database server | [`db-tls-check.sh`](repo:homelab/scripts/db-tls-check.sh) |
| Alerts on the served certificate | [`envoy-gateway/alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/envoy-gateway/alerts.yaml) |
| Alerts on the `Certificate` objects | [`cert-manager-alerts.yaml`](repo:homelab/kubernetes/infra/configs/observability/metrics/prometheusrules/gitops/cert-manager-alerts.yaml) |

## Related

### On this site

- [TLS hop inventory](../networking/tls-hops.md): every connection, its issuer and whether the client verifies it.
- [cert-manager with Let's Encrypt and Flux](../networking/cert-manager.md): which issuer signs what, and how the CA is distributed.
- [Configure platform certificates](../networking/cert-manager-setup.md): the manifests and the procedures.
- [Connection poolers](../databases/postgresql/poolers.md): TLS on the two database hops.
- [EdgeCertExpiry](../runbooks/envoy-gateway/EdgeCertExpiry.md) and [cert-manager troubleshooting](../runbooks/secrets/cert-manager-troubleshooting.md): what to do when renewal or delivery fails.

### External references

- [RFC 8446](https://www.rfc-editor.org/rfc/rfc8446): TLS 1.3.
- [RFC 5280](https://www.rfc-editor.org/rfc/rfc5280): certificates and path validation.
- [RFC 9525](https://www.rfc-editor.org/rfc/rfc9525): service identity in TLS.
- [PostgreSQL SSL support](https://www.postgresql.org/docs/current/libpq-ssl.html): the `sslmode` levels.
- [Gateway API TLS](https://gateway-api.sigs.k8s.io/guides/user-guides/tls/): listener modes and `BackendTLSPolicy`.
- [cert-manager Certificate](https://cert-manager.io/docs/usage/certificate/): renewal.
- [Kubernetes Secrets](https://kubernetes.io/docs/concepts/configuration/secret/): how a mounted Secret is updated, and the `subPath` exception.
- [Kubernetes Secret credentials](https://kubernetes.io/docs/tasks/inject-data-application/distribute-credentials-secure/): why an environment variable needs a restart.
- [openssl s_client](https://docs.openssl.org/master/man1/openssl-s_client/) and [openssl x509](https://docs.openssl.org/master/man1/openssl-x509/).
- [curl manual](https://curl.se/docs/manpage.html): `--cacert`, `--resolve` and exit codes.
