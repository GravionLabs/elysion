# Self-hosting Elysion

Elysion is released with versions **below 1.0**. It runs end to end and the images are published. `docker-compose.yml` is a demo and a development setup;
production is Kubernetes through the Helm chart, or, for a small team on one host, Docker Compose with the production overlay
(`docker-compose.prod.yml`). This page says how to run the published images as a demo, how to install the chart and how to run the overlay.

## The images

Every merge to `main` that passes the checks publishes four images to GHCR and creates a GitHub release
([ADR 0021](adr/0021-versioning-and-releases.md)):

| Image                                          | What it is                                       |
| ---------------------------------------------- | ------------------------------------------------ |
| `ghcr.io/gravionlabs/elysion-frontend`         | the Angular app with the canvas, served by nginx |
| `ghcr.io/gravionlabs/elysion-bff`              | the NestJS backend-for-frontend (`/api`)         |
| `ghcr.io/gravionlabs/elysion-realtime`         | the NestJS WebSocket service (`/yjs`)            |
| `ghcr.io/gravionlabs/elysion-business-backend` | the .NET 10 API: boards, rooms, templates, roles |

They are built for `linux/amd64` and `linux/arm64`. The tags are the version (`0.5.0`), the version with the
commit (`0.5.0-abc1234`) and three moving ones: **`latest`**, the newest stable release, `0.5`, the newest patch of that minor, and `next`,
the newest release of any kind. Versions up to `0.5.0-beta.N` were pre-releases and moved only `next`. The releases and their notes are on the
[releases page](https://github.com/GravionLabs/elysion/releases).

## Run the demo from the published images

You need Docker with Compose and this repository (the stack mounts the Traefik configuration and the Keycloak realm from it).

```sh
git clone https://github.com/GravionLabs/elysion.git && cd elysion
ELYSION_VERSION=latest docker compose up -d --pull always
bash scripts/demo-smoke.sh        # optional: checks that it works end to end
```

Then open <http://localhost> and log in as `dev`, `dev1` or `dev2` (the password is the username). Use a version instead of `latest`
to pin one (`ELYSION_VERSION=0.5.0`). Settings (`ELYSION_VERSION`, ports) can also go into a `.env` (copy `.env.example`). `pnpm demo` builds the images from the checkout instead.
`docker compose down` stops it, and `down -v` also forgets the data.

This is the demo: plain HTTP, development values, a Keycloak in development mode. For anything real see [Run it in Kubernetes](#run-it-in-kubernetes)
or [Run it with Docker Compose](#run-it-with-docker-compose).

The stack is Traefik (port 80), the four images, Postgres, Valkey (its own, for the realtime service), RustFS (the object store that keeps the images of boards) and Keycloak (port 8081,
admin console `admin` / `admin`). The business backend applies its database migrations when it starts.

## Run it in Kubernetes

Kubernetes through the Helm chart (`infra/helm/elysion`, [ADR 0018](adr/0018-kubernetes-packaging.md)) is the main production path; the compose stack above is the demo and
stays on plain HTTP with development values (one host for a small team: [Run it with Docker Compose](#run-it-with-docker-compose)). The topology is decided in [ADR 0028](adr/0028-production-topology-tls-and-keycloak.md): the application on
one host name (`elysion.example` below), the identity provider on its own (`id.example`), both behind Traefik with TLS, and **Keycloak run by you**, not by the
chart. The chart has been run on a local kind cluster ([infra/kind](../infra/kind/README.md)) and has not yet been run on a managed cluster.

### What you bring

| You need                                                                                           | Why                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A cluster and `helm`                                                                               | The chart is in this repository (`infra/helm/elysion`); install from a checkout of the tag you run.                                                                                    |
| **Traefik** with its CRDs ([Traefik's chart](https://github.com/traefik/traefik-helm-chart))       | The edge: the chart renders Traefik `Middleware` and `IngressRoute` resources. Configure it **without** the dashboard, without `api.insecure` and without a Docker socket (see below). |
| **cert-manager** (or your PKI)                                                                     | Makes the TLS Secret. The chart never talks to an ACME server.                                                                                                                         |
| Two DNS names to the cluster's ingress: `elysion.example` and `id.example`                         | The application and the identity provider. Use two names of one registrable domain (sibling subdomains) so that cookies stay first-party.                                              |
| **Postgres** for Elysion, **Valkey**, an **S3-compatible object store** (path-style) with a bucket | Nothing of this is in the chart. Back up Postgres and the bucket yourself ([Back up and restore](#back-up-and-restore)).                                                               |
| **Keycloak** in production mode with a database of its own, or another OpenID Connect provider     | Below. The services only validate tokens ([ADR 0014](adr/0014-keycloak-identity-provider.md)).                                                                                         |

### 1. Certificates

One **wildcard certificate** for `*.example.com` is enough for both hosts; cert-manager gets it with DNS-01, or your PKI issues it. What the chart needs is a Secret
of type `kubernetes.io/tls` in Elysion's namespace (`edge.tlsSecretName`); the Keycloak ingress names the same Secret (or its own, in its namespace). How the
certificate is obtained (HTTP-01, DNS-01, an internal CA) is the cluster's business.

### 2. Traefik

Install Traefik in its own namespace with its Kubernetes CRD provider and the entry points `web` (80) and `websecure` (443). The values that matter, in
Traefik's chart: `api.dashboard: false`, `api.insecure: false`, the `metrics` entry point not exposed, and **no Docker provider** (the dev stack mounts the
Docker socket into Traefik; a service that can read the Docker API can read every container's environment, secrets included, which is one more reason the compose file is development only).

### 3. Keycloak

Run Keycloak next to the release (the [Keycloak Operator](https://www.keycloak.org/operator/installation) is one way; any chart or an existing Keycloak works the
same, and so does another provider that speaks OpenID Connect). Elysion's side of it is a set of settings and a realm file:

- `start` (production mode), a Postgres of its own, `KC_HOSTNAME=https://id.example`, `KC_PROXY_HEADERS=xforwarded`, `KC_HTTP_ENABLED=true` behind the ingress,
  `KC_HOSTNAME_ADMIN` an internal address.
- The ingress in front of Keycloak routes **only `/realms/` and `/resources/`** (login, tokens, keys, the account pages and their assets). **`/admin` and the master
  realm are not routed**; administer from inside the cluster (`kubectl port-forward`). Replace the bootstrap admin (`KC_BOOTSTRAP_ADMIN_*`, first start only) with a
  named administrator and delete it.
- **The realm:** every release has `realm-elysion.production.json` among its assets ([releases](https://github.com/GravionLabs/elysion/releases)), derived from the
  development realm by `scripts/build-realm.mjs`: no users (only the service account of the BFF's client, for sign-up), no example clients, no direct password grant, `sslRequired: external`. Import it into an **empty** realm with the environment of
  Keycloak set (it substitutes the placeholders): `ELYSION_APP_URL=https://elysion.example` (no trailing slash) and `ELYSION_BFF_CLIENT_SECRET` (a long random string; the
  BFF client's secret). **Sign-up from an invitation link** ([ADR 0035](adr/0035-sign-up-from-an-invitation-link.md)): with `signUp.enabled`, `signUp.keycloakUrl` (where the BFF reaches
  Keycloak) and the same secret as the key `KEYCLOAK_CLIENT_SECRET` of the Secret, a person without an account can create one from a link; nobody else can (the realm keeps
  `registrationAllowed: false`). Switch on the realm's `verifyEmail` (and its SMTP settings) if the address should be verified. Then add your users, or switch on Microsoft Entra ID, which the realm already has as an identity provider ([Sign in with Microsoft Entra ID](#sign-in-with-microsoft-entra-id)).

### The login theme

Keycloak's sign-in, error and logout pages use the theme `elysion` (`infra/keycloak/themes/elysion/`): the colors, the typeface (Inter, served by the theme itself) and the
logo of the app, light or dark by the browser's `prefers-color-scheme`, in English and German. It extends Keycloak's `keycloak.v2` theme with one stylesheet, a logo and the
messages; there is no build step. The realm files set `"loginTheme": "elysion"`; the Microsoft button is Keycloak's own and stays.

- **Demo:** `docker-compose.yml` mounts the directory into Keycloak, so editing a file shows after a reload (dev mode does not cache themes). A realm that was imported before the
  theme existed keeps its old theme: choose `elysion` under _Realm settings → Themes → Login theme_, or start with a fresh volume.
- **Kubernetes:** the chart does not run Keycloak, so it can only hand you the files. `--set keycloakTheme.enabled=true` renders them as the ConfigMap `<release>-keycloak-theme`
  (a key is the path of a file with `__` for `/`, so `resources__css__login.css`). Unpack them into `/opt/keycloak/themes/elysion/login` of your Keycloak pod with an init container:

  ```yaml
  initContainers:
    - name: elysion-theme
      image: bash:5
      command:
        - bash
        - -c
        - |
          cd /flat && for f in *; do p="${f//__//}"; mkdir -p "/theme/login/$(dirname "$p")"; cp -L "$f" "/theme/login/$p"; done
      volumeMounts:
        - { name: elysion-theme-flat, mountPath: /flat }
        - { name: elysion-theme, mountPath: /theme }
  # volumes: elysion-theme-flat (configMap <release>-keycloak-theme), elysion-theme (emptyDir);
  # in the Keycloak container: volumeMounts: { name: elysion-theme, mountPath: /opt/keycloak/themes/elysion }
  ```

  Or copy `infra/keycloak/themes/elysion` into your own Keycloak image.

- **Your own look:** copy the directory to `themes/<name>/`, change `login/resources/css/login.css` (the color values are those of `packages/design-tokens/tokens.css`) and
  `login/resources/img/logo.svg`, mount it the same way and set the realm's login theme to `<name>`. To go back to Keycloak's own pages, set it to `keycloak.v2`.

### 4. The Secret

Create the Secret before the first install (the migration job needs it); nothing secret goes into a values file. `secrets.existingSecret` names it (default
`elysion-secrets`); the keys are listed in `values.yaml`:

```sh
kubectl create namespace elysion
kubectl -n elysion create secret generic elysion-secrets \
  --from-literal=WS_TOKEN_SECRET="$(openssl rand -base64 48)" \
  --from-literal=INTERNAL_API_SECRET="$(openssl rand -base64 48)" \
  --from-literal=POSTGRES_CONNECTION_STRING='Host=...;Database=elysion;Username=...;Password=...' \
  --from-literal=REDIS_URL='redis://:<password>@host:6379' \
  --from-literal=S3_ACCESS_KEY=... --from-literal=S3_SECRET_KEY=...
```

`WS_TOKEN_SECRET` ([identity](specs/identity.md)) and `INTERNAL_API_SECRET` ([ADR 0017](adr/0017-internal-api-authentication.md)) are different values of at least
32 characters. **Valkey needs a password** in `REDIS_URL` (or an ACL user) and a NetworkPolicy that lets only the realtime pods reach it: the realtime instances trust every message on the relay channels, so whoever can publish there can write into any board ([security review](security.md), F4). The bucket (`objectStore.bucket`, default `elysion-files`) is created at start if it is missing, so the key needs to be allowed to do that; the limits are
`MAX_FILE_BYTES` (10 MiB) and `MAX_FILES_PER_BOARD` (200). The second counts the images a board's canvas uses; deleted images make room but stay
stored, and a board stores at most five times that number (1,000), used and unused together. An image that has been unused on the
canvas for 30 days and that no kept version of the board refers to is removed by a nightly job (only for boards somebody opens after
those 30 days; the time is not a setting). The 30 days count from the canvas alone: an image unused for longer can go soon after the
last version that shows it is deleted. The bucket is state: **back it up like the database**.

### 5. Install

Copy [`values-production.example.yaml`](../infra/helm/elysion/values-production.example.yaml), replace the `*.example` names and the image tags (the chart's default
repositories are the local ones; use `ghcr.io/gravionlabs/elysion-*` and a version, [The images](#the-images)), and install:

```sh
helm upgrade --install elysion infra/helm/elysion -n elysion -f my-values.yaml
```

What the example sets: the routes on `websecure` with `edge.tlsSecretName`, `edge.redirectToHttps` (a permanent redirect from `web`), `security.hstsMaxAge`, two replicas of
every service, the migration job, an autoscaler for the realtime service, network policies, a `ServiceMonitor`, the alert rules and the dashboard; `oidc.issuerUrl` is
`https://id.example/realms/elysion`, the address in the tokens, and the services fetch the keys from it (set `oidc.jwksUri` when you want them to use a cluster-internal
address). The chart's [README](../infra/helm/elysion/README.md) explains each value. CI renders the example and fails if a value of the demo (`admin/admin`, `dev-only-`,
`localhost`, ...) is in it, and the chart refuses an empty `secrets.existingSecret`.

**HSTS:** the example starts with `604800` (one week). A wrong HSTS header cannot be taken back from a browser that has seen it, so raise it to `31536000` once
everything works. There is no `includeSubDomains` and no `preload`: those commit a whole domain, which is not Elysion's to commit.

### 6. Check it

Open `https://elysion.example`, log in with a user you made in the realm, create a board and open it in a second browser. `http://elysion.example` redirects, the
Traefik dashboard and Keycloak's `/admin` are not reachable from outside, and `https://elysion.example/api/boards` without a token is a `401`. Headers, the
Content-Security-Policy and how to loosen it for a customization of yours (`security.cspMode: report`, then read `CSP violation` in the BFF's log) are in the
[frontend spec](specs/frontend.md#headers). CORS and the rate limit are `edge.corsAllowedOrigins` and `edge.rateLimit.*` ([gateway](specs/gateway.md)).

### Sizing

[Performance](performance.md) has the measurements. In short, for boards of an ordinary size: a **realtime replica** carries about 300 people who are
moving things (29 % of a core, 175 MiB) and the chart asks `250m` and `256Mi` and scales at about 180 connections; **Traefik** is the first thing that
needs more replicas, at about 600 people drawing at the same time; two replicas of everything is the smallest setup that survives the loss of a pod
(`values-production.example.yaml`). `pnpm test:load` repeats the measurements against your own cluster's edge.

### Rotate a secret

`WS_TOKEN_SECRET` and `INTERNAL_API_SECRET` are shared by two services each: change the value in the Secret and restart both services together (`kubectl -n elysion rollout restart
deploy/elysion-bff deploy/elysion-realtime`, and `deploy/elysion-business-backend` for the internal one). Open sockets keep working until they reconnect; a WS token lives about a
minute, so the only effect is a fresh token. To rotate the BFF client's secret, change it in Keycloak's client and in the environment you import with, then restart the BFF. A database
or S3 key is changed at its owner first and in the Secret second.

### Checklist

| Item                                                       | Who                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------- |
| TLS at the edge, redirect from HTTP, HSTS                  | The chart, with your certificate Secret                                         |
| Security headers and an enforced CSP                       | The chart and the images                                                        |
| Realm without users, without password grant                | The release asset; you import it                                                |
| Own secrets, no development value                          | You (the Secret); CI checks the chart                                           |
| Traefik without dashboard and Docker socket                | You (Traefik's values)                                                          |
| Keycloak in production mode, admin not routed, named admin | You                                                                             |
| Postgres, Valkey, object store, and their backups          | You                                                                             |
| Alerts and dashboards                                      | [Operations](operations.md) (in the chart example, for the Prometheus Operator) |

Not part of this yet: Keycloak as an optional part of the chart, and Microsoft Entra ID without Keycloak (with Keycloak: [Sign in with Microsoft Entra ID](#sign-in-with-microsoft-entra-id)) ([ADR 0028](adr/0028-production-topology-tls-and-keycloak.md),
[ADR 0027](adr/0027-enterprise-sign-in-groups-and-administration.md)).

## Run it with Docker Compose

For a small team on **one host** (a VM with Docker and Compose 2.24 or later): the demo's `docker-compose.yml` with the production overlay
`docker-compose.prod.yml` on top, which only overrides it ([ADR 0028](adr/0028-production-topology-tls-and-keycloak.md)). It has the topology of the
chart: the application on one host name, Keycloak on its own, both behind Traefik with TLS. Unlike the chart, everything runs on that host: Postgres,
Valkey, RustFS, Keycloak and the backup. The Helm chart stays the main path; choose it when you need more than one host or more than one replica.

### What you bring

| You need                                                               | Why                                                                                                                          |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| A host with Docker, Compose 2.24 or later, `git`, `bash` and `openssl` | The stack mounts the Traefik middlewares, the realm and two scripts from a checkout of this repository.                      |
| Two DNS names to the host: `elysion.example.com` and `id.example.com`  | The application and Keycloak. Sibling subdomains of one domain, so that cookies stay first-party.                            |
| Ports **80 and 443** open to the internet                              | Let's Encrypt checks the names on port 80 (HTTP-01); everything else on 80 is redirected to 443. No other port is published. |
| A second disk or another machine for the backups                       | The backup runs on the same host; copy it away ([Back up and restore](#back-up-and-restore)).                                |

### 1. Settings and secrets

```sh
git clone https://github.com/GravionLabs/elysion.git && cd elysion && git checkout <tag>
bash scripts/prod-env.sh elysion.example.com id.example.com ops@example.com
```

`scripts/prod-env.sh` writes `.env` (mode 600) from [`.env.prod.example`](../.env.prod.example): the two host names, the address for Let's Encrypt's
notices and a random value for every secret (the database, Valkey, RustFS, the two token secrets, the BFF client's secret and Keycloak's first
administrator). It never overwrites a `.env`. Pin `ELYSION_VERSION` to a version and read the rest of the file: HSTS, the backup's schedule and path,
and Microsoft Entra ID ([Sign in with Microsoft Entra ID](#sign-in-with-microsoft-entra-id), set before the first start). **Back up `.env`**: the
database and the object store only open with the secrets they were made with.

### 2. Start

```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

What starts, on top of the demo's services:

- **`prod-check`** ([`scripts/check-prod-env.sh`](../scripts/check-prod-env.sh)) runs first, and every service with a secret waits for it: a secret that is
  missing, shorter than 32 characters (the S3 key 16) or a value of the demo (`dev-only-…`, `elysion123`, `elysion-bff-dev-secret`, `admin`,
  `localhost`, the placeholder `generate`) stops the start with the name of the variable. A missing variable already stops `docker compose`.
- **Traefik** on 80 and 443, without dashboard and API, gets a certificate for each host name from Let's Encrypt (kept in the volume `letsencrypt`).
  Try with Let's Encrypt's staging server first (`ACME_CA_SERVER` in `.env`) when you are not sure the names resolve: the production server
  limits failed attempts.
- **Keycloak** in production mode (`start`), `KC_HOSTNAME=https://id.example.com`, behind Traefik, which routes **only `/realms/` and `/resources/`**: the
  admin console and the master realm are not reachable from outside. The realm is the production realm (`scripts/build-realm.mjs`: no users, no example
  clients, no password grant), written by the one-off service `keycloak-realm` and imported on the first start.
- **The backup** (the `backup` profile is on): `pg_dump` of both databases and a copy of the bucket every night at 3:00, kept 14 days.
- HSTS of one week (`HSTS_MAX_AGE=604800`) on both hosts, without `includeSubDomains`; raise it to `31536000` once everything works.

`POSTGRES_PASSWORD` takes effect on an empty database volume only: start the overlay on a new project, not on the volumes of the demo.

### 3. The first administrator and the users

The admin console is not routed. Administer Keycloak with `kcadm.sh` in its container, as the bootstrap administrator of `.env`:

```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec keycloak bash
kcadm.sh config credentials --server http://localhost:8080 --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"
kcadm.sh create users -r elysion -s username=anna -s email=anna@example.com -s emailVerified=true -s enabled=true
kcadm.sh set-password -r elysion --username anna --new-password '<a password>' --temporary
kcadm.sh add-roles -r elysion --uusername anna --rolename board-user     # elysion-admin for an administrator of Elysion
```

Replace the bootstrap administrator with a named one in the master realm (`kcadm.sh create users -r master ...`, role `admin`) and delete it, as
Keycloak's own guidance says. For the admin console itself, open an SSH tunnel to the container's port (`docker compose ... port` does not help: it
publishes nothing): `ssh -L 8081:<the container's address>:8080 <host>`, then `http://localhost:8081/admin/`. Or switch on Microsoft Entra ID and let
people sign in with their company account.

### 4. Check it

Open `https://elysion.example.com`, log in, create a board and open it in a second browser. `http://elysion.example.com` redirects;
`https://id.example.com/admin/` is a `404`; `https://elysion.example.com/api/boards` without a token is a `401`.
`bash scripts/prod-smoke.sh elysion.example.com id.example.com` runs the demo's end-to-end check against the overlay, but it adds three users and turns the
password grant on for its run: use it on a stack you can throw away (with `TLS_CERT_RESOLVER=` in `.env` Traefik serves its own self-signed certificate,
and `HTTP_PORT` and `HTTPS_PORT` move the two ports, for a rehearsal next to another stack).

### Update and back up

Set the new `ELYSION_VERSION` in `.env`, then `docker compose -f docker-compose.yml -f docker-compose.prod.yml pull && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d`
([Update](#update): read the notes first, take a backup first). The backup is the `backup` service of [Back up and restore](#back-up-and-restore); restore with
`COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml bash scripts/restore.sh latest`.

### What it does not do

One host, one replica of everything: no high availability. The Docker socket is mounted into Traefik (read-only, no dashboard, no API), so whoever takes over
Traefik can read every container's environment; the chart does not have this ([ADR 0028](adr/0028-production-topology-tls-and-keycloak.md)). A certificate
of your own CA instead of Let's Encrypt is not built in. The overlay has no alerts: [Watch it](#watch-it) is a development setup (ports on the loopback, a default login).

## Taking a person off

When somebody leaves, do **both**: **disable the account at your identity provider** (Entra ID or Keycloak: that stops them from signing in and from using
anything else behind it) **and deactivate the person in Elysion** (_Administration_, _Users_, **Deactivate…**: that refuses every request at once, removes
them from the pickers and lets you **hand over** their boards and rooms). Elysion cannot reach into your identity provider, and the identity provider
alone leaves the person's Elysion access alive until their token and the realm's SSO session (8 hours) run out.

## Sign in with Microsoft Entra ID

People can sign in with the company's Microsoft account: Entra ID is an identity provider of the Keycloak realm (**identity brokering**,
[ADR 0027](adr/0027-enterprise-sign-in-groups-and-administration.md)). People click "Microsoft" on Keycloak's login page, Keycloak talks to Entra and issues its
own token, so Elysion's services see what they always see. **The Helm chart does not run Keycloak**, so the settings below go to wherever your Keycloak runs
(its environment when it imports the realm). Try it first without a tenant: `docker compose up` already brokers to a stand-in (the realm `entra-stub` of the
same Keycloak): choose "Microsoft" and sign in as `erika` / `erika`.

**1. Register the application in Entra** (Microsoft Entra admin center, _App registrations_, _New registration_):

- _Supported account types:_ **this organizational directory only** (single tenant). The realm links a person to the Keycloak user with the same e-mail address
  and trusts the address, which is only safe when the company controls the addresses.
- _Redirect URI,_ platform **Web:** `https://<your keycloak>/realms/elysion/broker/microsoft/endpoint`.
- _Certificates & secrets:_ a **client secret**; note its expiry date, because login stops working the day it runs out.
- _API permissions:_ Microsoft Graph, delegated: `openid`, `profile`, `email` (no admin consent needed beyond the defaults).
- _Token configuration:_ **Add groups claim**, _Security groups_, and under the access, ID and SAML token types choose **Groups assigned to the application**
  (assign the groups to the enterprise application first). Without it a person in more than 200 groups gets no `groups` claim at all (Entra sends a pointer to
  Graph instead, which Keycloak cannot follow). The claim holds the groups' **object ids**, not their names.

**2. Collect three values.** The _Directory (tenant) ID_ and the _Application (client) ID_ are on the app registration's overview; the _object id_ of the group
whose members should administer Elysion is on the group's page (_Groups_, _Overview_).

**3. Give them to Keycloak.** These variables are substituted into the realm file when it is imported (`realm-elysion.json`, or the release's
`realm-elysion.production.json`, see [Keycloak](#3-keycloak)). Without `ENTRA_ENABLED=true` the provider exists but is off and the login page shows no button:

| Variable               | Value                                                                 |
| ---------------------- | --------------------------------------------------------------------- |
| `ENTRA_ENABLED`        | `true`                                                                |
| `ENTRA_CLIENT_ID`      | the application (client) ID                                           |
| `ENTRA_CLIENT_SECRET`  | the client secret (from a secret store, never a file in a repository) |
| `ENTRA_ISSUER_URL`     | `https://login.microsoftonline.com/<tenant id>/v2.0`                  |
| `ENTRA_AUTH_URL`       | `https://login.microsoftonline.com/<tenant id>/oauth2/v2.0/authorize` |
| `ENTRA_TOKEN_URL`      | `https://login.microsoftonline.com/<tenant id>/oauth2/v2.0/token`     |
| `ENTRA_JWKS_URL`       | `https://login.microsoftonline.com/<tenant id>/discovery/v2.0/keys`   |
| `ENTRA_ADMIN_GROUP_ID` | the object id of the administrators group                             |

With the compose stack, put the same lines in `.env` (see `.env.example`). **A realm is only imported into a fresh database:** for an existing Keycloak, either
drop its database or set the same values on the provider `microsoft` in the admin console (_Identity providers_), and add the mappers by hand.

**What a person gets.** On the first sign-in Keycloak makes a user from the Entra account (name and e-mail) or, if a user with the same e-mail address exists,
links the account to it; the next sign-ins find the same user. Members of the administrators group get the realm role `elysion-admin` (re-evaluated at every
sign-in); every sign-in also copies the person's groups (`groups`, object ids) into the access token. **Changes in Entra arrive with the next sign-in through
Entra, at most 8 hours later** (the realm's SSO session maximum): a person removed from a group or disabled in Entra keeps what the group gave them until then.

**Straight to Microsoft (optional).** With `AUTH_IDP_HINT=microsoft` on the frontend container (compose: `.env`; Helm: `oidc.idpHint`) the shell starts
the login with `kc_idp_hint=microsoft`, so Keycloak forwards to Entra at once and nobody sees Keycloak's own page. Leave it empty if people also use
local accounts. A person's name in Elysion is their `preferred_username` unless it is an address or a GUID (what Entra makes of it), then their `name`.
**Logging out** ends the Keycloak session only; the person stays signed in at Microsoft (Elysion does not end their Office session).

### Members before they sign in (Microsoft Graph, optional)

By default a linked group has the people who have signed in with it, as far as their last sign-in said (above). With **Microsoft Graph** Elysion also reads
the members of each linked group from the directory, so that an administrator sees who belongs to the group before they ever came, and a group is named
after its directory name ([ADR 0027](adr/0027-enterprise-sign-in-groups-and-administration.md), #667). It is off unless all three of these are set:

1. In the app registration (or a second one: it needs no sign-in) add the **application permission** `GroupMember.Read.All` of Microsoft Graph (`Group.Read.All`
   also works) under _API permissions_, and press **Grant admin consent** for your tenant. Without consent every call is refused with 403.
2. Make a **client secret** for it (a certificate is not supported).
3. Set `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID` and `GRAPH_CLIENT_SECRET` on the business backend (compose: `.env`; Helm: `graph.enabled: true`, `graph.tenantId`,
   `graph.clientId`, and the key `GRAPH_CLIENT_SECRET` in the Secret `secrets.existingSecret`). `GRAPH_SYNC_INTERVAL` is the time between two runs in minutes (default 60,
   at least 5). `GRAPH_AUTHORITY` and `GRAPH_BASE_URL` are for another cloud (for example `https://login.microsoftonline.us` and
   `https://graph.microsoft.us/v1.0/`).

What a run does, for every linked group whose id is an Entra object id: it reads the group's name and its members (nested groups included; users only). A person
whose e-mail address (the `mail` field, else the sign-in name) matches somebody who has signed in becomes a member; a person who has not signed in is **waiting** (the
admin Groups page lists them) and becomes a member at their first sign-in with that address. A person the directory no longer lists loses the membership the sync
made. The sync never touches a membership that came from a token or from an administrator.

**The token still wins.** A membership that the person's token does not list is removed at their next token check, even if Graph listed it an hour ago, and the sync
gives it back at its next run: the two only agree once the person has signed in again after the change (at most 8 hours, see above). Graph is for seeing groups
early, not for cutting access earlier: for that, **deactivate the person** in Elysion and disable the account at the identity provider. A group that fails (deleted in
Entra, throttled) is logged and left as it was; the others go on. The secret is read from the environment only and is never written to a log.

## Update

Pull the new images (`ELYSION_VERSION` in `.env`, or `docker compose pull && docker compose up -d`; in Kubernetes a new `images.<service>.tag` and `helm upgrade`).
The database is migrated by the business backend when it starts, the Helm chart does it in a job first (`migrateJob.enabled`). **Read the release notes before
you update:** a change that needs a step from you (a setting, a manual migration) is under **Breaking changes**, the first heading of the notes. Take a
[backup](#back-up-and-restore) first.

Every release is tested as an upgrade, and so is every pull request that changes a migration, a dependency or the stack: the stack of the **last
release** is filled with rooms, boards with content, an image, a saved version, a voting and a template, the new images are started against the same volumes, and
all of it has to be there with the same content (`scripts/upgrade-rehearsal.sh`, the `upgrade` job of `.github/workflows/container.yml`). A downgrade is not tested: restore the backup you took.

The backup of the last release is restored as part of the test: `bash scripts/upgrade-rehearsal.sh <version>` starts that release from its tag, fills it,
takes a backup with the release's own scripts, switches to the images built from your checkout, then starts the release again on empty volumes, restores
the backup and compares the content each time. `node scripts/release-versions.mjs upgrade-from` names the versions to run it for. It needs Docker, free
ports 80 and 8081 and `pnpm install`. **It deletes the data of the compose project `elysion`** and refuses to start when that project has volumes, unless
you pass `--force`. It stops the stack at the end; after a failure the containers stay for their logs. The `upgrade` job runs this script for each of these versions.
For 0.5.0 only, an image that comes back as `application/octet-stream` after the restore is printed as a note and does not fail the run: its backup
scripts lose the [content type of the images](#back-up-and-restore) (#1254).

From 1.0 on any 1.x updates directly to any later 1.x, and your values file or `.env` keeps working. A downgrade is not supported: restore the backup
([ADR 0037](adr/0037-compatibility-promise-of-1-0.md)). Versions below 1.0 promise neither.

## Back up and restore

The state of Elysion is in three places: **Postgres** (boards, members, the stored document of every board, and Keycloak's own database `keycloak` with the users),
**the object store's bucket** (the images of boards, `boards/<board id>/<file id>`; a board's document refers to them), and your configuration. The
`backup` service of the compose stack covers the first two; it is behind the profile `backup`, so the demo does not run it:

```sh
docker compose --profile backup up -d backup
```

It runs `pg_dump` of `elysion` and `keycloak` (custom format, compressed) and copies the bucket into a directory per run, `backup-data/<UTC time>/` in the
volume `backup-data` (or a path of the host: `BACKUP_PATH=/srv/elysion-backups` in `.env`). `BACKUP_CRON` (default `0 3 * * *`, cron syntax) says when,
`BACKUP_KEEP_DAYS` (default 14) how long runs are kept. Every run ends with one line in the container's log, `backup ok <directory> <bytes>` or
`backup FAILED: <why>`, and writes the epoch seconds of the last good run into `last-success` next to the runs, for a check that does not read logs. One
run by hand: `docker compose --profile backup run --rm backup backup.sh`.

**Restore** with `scripts/restore.sh <time of the run | latest> [--force]`: it stops the services that use the databases, restores `elysion`, `keycloak`
and the bucket from that run, and starts the services again. A database that has tables, or a bucket that is not empty, is **not touched without
`--force`** (it is then dropped and made again, and the bucket made equal to the backup).

The backup is only worth what a restore brings back: `scripts/backup-rehearsal.sh` makes two boards (one with an image), backs up, destroys the databases
and the bucket's files, restores and checks that the boards and the image (with its content type) are back. The container workflow runs it on every pull request that touches the
stack; run it by hand only on a stack you can lose data in.

**A restore sets the content types again:** the copy of the bucket in a folder does not keep them, so `restore.sh` finds the type of every image
(PNG, JPEG, GIF, WebP) from its first bytes and gives the snapshots `application/gzip`. This works for backups made with 0.5.0 too. An installation that
was restored with the scripts of 0.5.0 gets the right types from a new restore with `--force` by the current scripts.

Two things the service does not do: **the backup sits on the same host** unless you point `BACKUP_PATH` somewhere else and copy it away (a backup on the
disk of the database it protects is not a backup), and the **development credentials** of the stack are the ones it uses. In Kubernetes the chart does not run
Postgres or the object store, so their backup is theirs; [the chart's example](../infra/helm/examples/backup-cronjob.yaml) is a CronJob with the same
script for the databases.

## Watch it

Prometheus, Alertmanager and Grafana are an overlay of the compose file (`docker-compose.observability.yml`), with alert rules for a service that is down, 5xx errors, slow
requests, saves that fail, a backup that is too old and more; [Operations](operations.md) starts it, explains each alert and says what to do.

## Known limits before 1.0

See [What is missing](../README.md#what-is-missing) and the [roadmap](roadmap.md): the Kubernetes setup above is untested on a managed cluster, and the [security review](security.md) lists what is accepted for the demo stack (Traefik with the docker socket, F9).
