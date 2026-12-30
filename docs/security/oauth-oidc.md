---
type: explanation
summary: "Trace a sign-in from the authorization server to the checks that decide whether an API accepts the token."
verified: "2026-12-30 homelab@875ee8b0"
---

# OAuth 2.0 and OpenID Connect

This page explains how a user or a job gets a token, what each token is for, and how an API decides whether to accept it. It is for an operator who has to explain a `401` or a `403`. It leaves out the Keycloak deployment and the exact claims of the platform, which have their own pages.

## Why it exists

Suppose a user wants a reporting tool to read an account. The simple way is to give the tool the user's password. The tool then holds every right the user has, for as long as the password lives, and the account service cannot tell the tool from the user.

**OAuth 2.0** removes the password from that exchange. An authorization server issues a separate credential to the tool. The credential can carry a narrow scope and a short lifetime, and it can be withdrawn without changing the password.

OAuth answers "may this client do this?". It does not say who signed in. **OpenID Connect** (OIDC) adds that answer: a client that asks for the `openid` scope also receives a signed statement about the user's authentication.

## How it works

### The four roles

| Role | In the reporting example | On a typical platform |
|---|---|---|
| Resource owner | The user whose account is read | A customer or a member of staff |
| Client | The reporting tool | A web application, a dashboard, a scheduled job |
| Authorization server | The system that signs the user in and issues tokens | The identity provider |
| Resource server | The API that holds the account | A backend service, often behind a gateway |

In OIDC the authorization server is called the OpenID provider, and the client is called the relying party.

### Authorization code flow with PKCE

The flow has two parts. The browser carries a short-lived **authorization code**. The client then exchanges that code for tokens in a direct request. The tokens never travel in a redirect.

A copied code would still be dangerous on its own. **Proof Key for Code Exchange** (PKCE) closes that gap. The client makes a fresh random `code_verifier` for each attempt and sends only its SHA-256 hash, the `code_challenge`. The server later asks for the verifier. A thief who holds the code does not hold the verifier.

```mermaid
sequenceDiagram
    participant U as User and browser
    participant C as Client
    participant I as Authorization server
    participant A as Resource API
    C->>C: Create verifier, challenge and state
    C-->>U: Redirect with challenge, state and scope openid
    U->>I: Authorization request
    I->>U: Sign-in page
    U->>I: Credentials
    I-->>U: Redirect to the registered URI with code and state
    U->>C: Code and state
    C->>C: Compare state with the stored value
    C->>I: Exchange code with verifier and redirect URI
    I->>I: Hash the verifier and compare with the challenge
    I-->>C: Access token, ID token, optional refresh token
    C->>C: Validate the ID token
    C->>A: Request with the access token
    A->>A: Validate the token, then authorize the action
    A-->>C: Response
```

Three values protect this exchange, and each stops a different attack:

| Value | What it binds | What it stops |
|---|---|---|
| Registered redirect URI | The answer to a known address of the client | Sending the code to an attacker's address |
| `state` | The answer to the browser session that asked | A forged callback |
| PKCE verifier | The code to the client that started the attempt | Use of a stolen code |

The current OAuth security guidance, RFC 9700, requires PKCE for public clients and recommends it for confidential clients.

### Public and confidential clients

A **confidential client** can keep a secret, because it runs in a controlled place such as a server. It proves its own identity to the authorization server when it asks for tokens.

A **public client** cannot keep a secret. Code in a browser or an installed application is in the hands of its user, so a secret shipped with it is known to everybody. PKCE does not turn a public client into a confidential one. It protects one exchange and says nothing about which application is asking.

### Client credentials for a job

A scheduled job has no user and no browser. With the **client credentials** grant, the job authenticates as itself and receives an access token for itself. Only a confidential client can use this grant.

When such a job is denied, look at the permissions of the client. The roles of the person who wrote the job have no effect.

## Access, ID and refresh tokens

| Token | Who reads it | Purpose |
|---|---|---|
| **Access token** | The resource server | Permission to call an API |
| **ID token** | The client | Evidence that the user signed in, with the client as its audience |
| **Refresh token** | The authorization server | A request for a new access token without a new sign-in |

OAuth does not define the format of an access token. Many servers use a **JSON Web Token** (JWT): a header, a set of claims and a signature. The signature proves that nobody changed the claims. It does not hide them. Anyone who holds a signed JWT can decode and read it, so treat a pasted token as a leaked credential.

A refresh token normally lives longer than an access token, so its theft costs more. For public clients RFC 9700 requires one of two protections. The server can bind the token to its sender, or it can rotate the token on every use. With rotation, a second use of an old refresh token is a sign that somebody copied it.

## How an API validates a JWT

The API starts from its own configuration: the issuer it trusts, the audience it answers to and the algorithm it accepts. A token cannot choose any of these.

The issuer publishes its public keys as a **JSON Web Key Set** (JWKS). The token header carries a key identifier, `kid`. The API uses it to pick the right key from the set of the trusted issuer, and it can do that from a cached copy without a call for every request.

```mermaid
flowchart TD
    T["Bearer token"] --> S{"Signature valid with<br/>a key of the issuer?"}
    S -->|no| R["401"]
    S -->|yes| I{"iss is the trusted issuer?"}
    I -->|no| R
    I -->|yes| U{"aud contains this API?"}
    U -->|no| R
    U -->|yes| E{"exp is in the future?"}
    E -->|no| R
    E -->|yes| P{"Role or scope allows<br/>this action?"}
    P -->|no| F["403"]
    P -->|yes| O["Run the request"]
```

Every check answers a different question. Leave one out and a specific kind of bad token gets in:

| Check | What gets in without it |
|---|---|
| Signature | A token that anybody wrote by hand, with any claims |
| Algorithm fixed by the API | A token whose header names a weaker method, or `none` |
| Issuer, `iss` | A token from another realm or tenant, if its key is also trusted |
| Audience, `aud` | A genuine token that was issued for a different API |
| Expiry, `exp` | An old token from a log file or a stolen backup |

The audience is the check that teams most often forget, because everything works without it. The signature is good, the issuer is right, the token is fresh. It was only meant for somebody else.

The last step is authorization. A valid token says who is calling. It does not say that the caller may do this action.

## Key rotation

An issuer replaces its signing key from time to time. OpenID Connect describes how to do it with no outage:

1. The issuer adds the new public key to its JWKS.
2. It signs new tokens with the new key and puts the new `kid` in their header.
3. A verifier sees an unknown `kid` and fetches the JWKS again.
4. The old key stays in the set for a while, so tokens that it signed still verify.

Keycloak uses the same idea. One key pair is active and signs. Older key pairs can stay **passive**: they verify and no longer sign.

Two mistakes break this. Removing the old key too early rejects tokens that are still valid. Pinning one key in the configuration of a verifier makes every rotation an outage. If the private key has leaked, create a new pair and remove the leaked one at once. Every token that the old key signed then stops working, and clients have to get new ones.

## Common mistakes

| Mistake | Why it hurts | Do this |
|---|---|---|
| The implicit flow | The access token travels in the redirect, where it can leak and be replayed | Authorization code flow with PKCE |
| Tokens in `localStorage` | Any script on the page can read it, so one cross-site scripting bug exposes the token | Keep tokens in memory, or keep them on a server behind an `HttpOnly` session cookie |
| An ID token sent to an API | Its audience is the client, not the API. An API that accepts it has skipped the audience check | Send the access token |
| A token in a log or a ticket | It works until it expires, for anyone who reads it | Record the `kid`, `iss`, `aud` and `exp` values only |
| Decoding taken for validation | A decoder shows claims and checks nothing | Use a maintained library and give it the issuer, the audience and the algorithm |

## On this platform

Keycloak is the only issuer. Two realms serve the platform, and each realm is a separate issuer with its own keys. The built-in `master` realm is only for Keycloak administration. `duynhlab` is for customers and `duynhlab-staff` is for staff. The edge therefore refuses a customer token on a staff route because of its issuer, before any role is read.

| Kind of client | Clients | Flow |
|---|---|---|
| Public | `customer-spa`, `admin-portal` | Authorization code with PKCE `S256`. The browser keeps the access token in memory |
| Confidential | `grafana`, `flux-web`, `openbao` | Staff sign-in for tools, with secrets from OpenBAO |

The implicit flow and the password grant are off for these clients. Service accounts are also off, so no job uses client credentials today. Calls between services carry no OAuth token and rely on network policy.

On a route that needs a sign-in, a token is checked twice. Public routes have no check at the edge.

| Layer | Checks | Leaves out |
|---|---|---|
| Envoy Gateway at the edge | Signature, issuer and expiry, with the JWKS of the realm | The audience, on purpose |
| The service itself | Signature, issuer, expiry and the audience `duynhlab-platform`, then the role on staff routes | Nothing on this list |

The edge is a coarse filter and the service decides. A request that passes the edge can still get a `401` from the service. The audience is stamped into the access token and not into the ID token, so an ID token passes the edge and fails in the service.

Each service needs two addresses for one realm. The issuer is the public address, because it has to equal the `iss` claim. The JWKS address is the in-cluster one, because the pod has to reach it. If the service has never loaded the keys, it answers `503`, not `401`. The [identity contract](../services/identity.md#the-env-contract) has the exact values.

| Object | File |
|---|---|
| Realms, clients and the audience mapper | [`configmap-realm.yaml`](repo:homelab/kubernetes/infra/controllers/keycloak/configmap-realm.yaml) |
| Edge policies and the JWKS of each realm | [`security-jwt.yaml`](repo:homelab/kubernetes/infra/configs/envoy-gateway/policies/security-jwt.yaml) |
| Issuer and JWKS address of a service, catalog domain | [`catalog-rs.yaml`](repo:homelab/kubernetes/apps/domains/catalog-rs.yaml) |

## Limits

| Item | Limit |
|---|---|
| Access token lifetime | 15 minutes on both realms |
| Withdrawal of one access token | Not possible. The edge and the services check tokens locally and do not ask Keycloak, so a stolen token works until it expires |
| Refresh token reuse | None. Each refresh token works once |
| Audience check at the edge | None |

## Related

### On this site

- [Identity and tokens](../services/identity.md): the realms, the claims and which service verifies what.
- [Keycloak](keycloak.md): how the issuer is deployed, operated and watched.
- [Envoy Gateway](../networking/envoy-gateway.md): which routes carry an edge JWT policy.
- [EdgeAuthDeniedRatioHigh](../runbooks/envoy-gateway/EdgeAuthDeniedRatioHigh.md) and [EdgeJWKSFetchFailing](../runbooks/envoy-gateway/EdgeJWKSFetchFailing.md): the alerts for refused tokens and missing keys.

### External references

- [RFC 6749](https://www.rfc-editor.org/rfc/rfc6749): roles, client types and grants of OAuth 2.0.
- [RFC 7636](https://www.rfc-editor.org/rfc/rfc7636): PKCE.
- [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750): bearer tokens, and when to answer `401` or `403`.
- [RFC 7519](https://www.rfc-editor.org/rfc/rfc7519): JSON Web Token.
- [RFC 9068](https://www.rfc-editor.org/rfc/rfc9068): validation of JWT access tokens.
- [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700): current security practice for OAuth 2.0.
- [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html): the ID token and signing key rotation.
- [Keycloak server administration](https://www.keycloak.org/docs/latest/server_admin/): active, passive and compromised realm keys.
- [Envoy Gateway JWT authentication](https://gateway.envoyproxy.io/docs/tasks/security/jwt-authentication/).
- [OWASP HTML5 security cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html): browser storage.
