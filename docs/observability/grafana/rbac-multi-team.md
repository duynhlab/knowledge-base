---
type: explanation
summary: "Organization roles, team membership and anonymous access determine what Grafana users can see and do."
verified: "2026-12-28 homelab@958176b6"
---

# Grafana RBAC and multi-team access

This page explains **Grafana organization roles**, **Teams**, and how they combine with **anonymous access** on this platform. It complements [VMAuth / vmauth](../metrics/victoriametrics.md#vmauth--vmauth-planned), which protects VictoriaMetrics HTTP APIs, not the Grafana UI.

## How it works

### Roles: Viewer, Editor, Admin

Grafana uses **organization roles** (per org). Typical meanings:

| Role | Typical capabilities |
|------|----------------------|
| **Viewer** | View dashboards and query data sources through them; no Explore by default |
| **Editor** | Create/edit dashboards, folders and alerts; use Explore |
| **Admin** | Org settings, users, datasources, plugins (within org) |

**Grafana Server Admin** (instance-level) is separate from org Admin; it manages server-wide settings and all users.

### Teams (folder permissions)

**Teams** group users. You assign **folder permissions** to teams so that:

- **SRE** can own platform / infra dashboards.
- **Backend** / **Frontend** teams can own service-specific folders.
- **Viewer** org role + **Editor** on a folder allows targeted edit rights without org-wide Editor.

#### Org role vs folder permission

```mermaid
flowchart TD
  OrgRole[Organization role Viewer Editor Admin]
  FolderPerm[Folder permission None View Editor Admin]
  OrgRole -->|"Default for every folder"| UserCap[User capability]
  FolderPerm -->|"Extra grant for one folder"| UserCap

  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  class OrgRole,FolderPerm data;
  class UserCap platform;
```

### Anonymous vs named users

| Mode | How users appear | Typical homelab use |
|------|------------------|---------------------|
| **Anonymous** | No login; everyone shares one identity | Fast local demos; **not** multi-tenant |
| **Named users** | Login form or SSO | Per-person audit, different roles |

**Anonymous limitation:** There is **one** anonymous role (`auth.anonymous.org_role`) for **everyone**. You cannot give “SRE = Admin” and “others = Viewer” via anonymous alone. You need **named users** (or OAuth/OIDC groups mapped to Grafana roles).

#### Anonymous single role vs named users

```mermaid
flowchart LR
  subgraph Anon["Anonymous enabled"]
    A1[All visitors]
    A2[Same org_role for everyone]
    A1 --> A2
  end

  subgraph Named["Named users"]
    U1[SRE Admin]
    U2[Engineer Viewer]
    U3[Team folder Editor]
  end

  classDef external fill:#f1f5f9,color:#334155,stroke:#64748b;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  class A1,U1,U2,U3 external;
  class A2 platform;
```

### SRE vs other teams (recommended patterns)

| Goal | Pattern |
|------|---------|
| SRE full control, others read-only | Named users: SRE = **Admin** or **Editor**; engineers = **Viewer**; use folder permissions for exceptions |
| Per-team dashboard ownership | **Teams** + folder **Editor** for that team’s folder |
| Break-glass without SSO | **Local users** in Grafana DB (store passwords via Secret if automated) |
| Production-grade | **OAuth/OIDC** + **Team sync** or group → role mapping. **The platform runs the group → role mapping since [ADR-062](../../decisions/adr/ADR-062-staff-groups-sso/)** (see [On this platform](#on-this-platform)) |

#### Recommended multi-team layout (conceptual)

```mermaid
flowchart TD
  Teams[Teams SRE Backend Frontend]
  Folders[Folders platform services apps]
  Teams --> Folders

  classDef data fill:#dcfce7,color:#14532d,stroke:#16a34a;
  classDef platform fill:#ede9fe,color:#4c1d95,stroke:#7c3aed;
  class Teams platform;
  class Folders data;
```

### Local users without SSO

Grafana supports **built-in authentication** (username/password in Grafana’s DB). For GitOps:

- Prefer **Kubernetes Secret** for admin password if using `GF_SECURITY_ADMIN_PASSWORD__FILE` or similar.
- Rotate credentials; restrict who can port-forward to Grafana.

This is acceptable for **homelab**; production usually uses IdP (Keycloak, Google, etc.).

## On this platform

| Object | File |
|---|---|
| Grafana instance | [`kubernetes/infra/configs/observability/grafana/grafana.yaml`](repo:homelab/kubernetes/infra/configs/observability/grafana/grafana.yaml) |

Since [ADR-062](../../decisions/adr/ADR-062-staff-groups-sso/) this is the
"production-grade" row of the
[recommended patterns](#sre-vs-other-teams-recommended-patterns), implemented with Keycloak:

- **`auth.generic_oauth`**: enabled against the `duynhlab-staff` realm.
  Split URLs on purpose: the browser-facing `auth_url` is the public issuer
  host (`id.duynh.me`), while `token_url`/`api_url` are backchannel calls from
  the Grafana pod and take the in-cluster Service (the same shape the JWT
  SecurityPolicies and `pkg/authmw` use).
- **Group → org role** via JMESPath `role_attribute_path`:
  `infra-team` → **Admin**, `sre-team` → **Editor**, any other staff login →
  **Viewer**. Changing someone's access = changing their Keycloak group;
  Grafana config never names a person.
- **`auth.anonymous.org_role`**: **`Viewer`**. Dashboards stay readable on
  the LAN and while Keycloak is down, but editing needs a person.
- **`auth.disable_login_form`**: `true`. The Keycloak button is the only
  human door (owner call). Local `admin` has no UI door; break-glass = flip
  this flag in git and let Flux reconcile.
- The client secret is never in git: ExternalSecret `grafana-oidc-client`
  reads the OpenBAO value the realm import consumed and feeds
  `GF_AUTH_GENERIC_OAUTH_CLIENT_SECRET`.

**VMAuth** ([VictoriaMetrics stack doc, VMAuth planned](../metrics/victoriametrics.md#vmauth--vmauth-planned)) is orthogonal: it protects VictoriaMetrics APIs, not the Grafana UI.

## Limits

| Item | Limit |
|---|---|
| Team sync | Mapping Keycloak groups to Grafana **Teams** (for folder permissions) is an Enterprise feature. OSS stops at the org-role mapping above. Team/folder scoping in OSS means provisioning teams and folder permissions by hand, per the [patterns](#sre-vs-other-teams-recommended-patterns) on this page |

## Related

### On this site

- [Grafana overview](README.md)
- [VMAuth and vmauth](../metrics/victoriametrics.md#vmauth--vmauth-planned)

### External references

- [Roles and permissions](https://grafana.com/docs/grafana/latest/administration/roles-and-permissions/)
- [Team sync](https://grafana.com/docs/grafana/latest/setup-grafana/configure-access/configure-team-sync/)
- [Folder permissions](https://grafana.com/docs/grafana/latest/administration/user-management/manage-dashboard-permissions/)
- [Configure Grafana](https://grafana.com/docs/grafana/latest/setup-grafana/configure-grafana/)
- [Anonymous authentication](https://grafana.com/docs/grafana/latest/setup-grafana/configure-security/configure-authentication/#anonymous-authentication)
