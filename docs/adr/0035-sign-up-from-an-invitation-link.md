# ADR 0035: Sign-up from an invitation link

- Status: Accepted (2026-12-29, by the product owner, as proposed)
- Date: 2026-12-05
- Issues: #957 (Feature #942)
- Builds on: [ADR 0014](0014-keycloak-identity-provider.md) (Keycloak, services only validate), [ADR 0027](0027-enterprise-sign-in-groups-and-administration.md) (deactivation, identity brokering), [ADR 0028](0028-production-topology-tls-and-keycloak.md) (the production realm)

## Context

Invitation links (#734) let a person who has an account join a board or a room. A person **without** an account is stuck: the realm
has `registrationAllowed: false`, so Keycloak's login page offers no way to create one. Guest access for 1.0 is decided: no anonymous
access, the invitation link is the way in, and **registration is possible only for a person who holds a valid invitation link**; the
realm keeps `registrationAllowed: false` for everybody else.

What is there: the link's token is 32 random bytes (base64url), stored as a SHA-256 hash; a link has an expiry (at most 30 days),
optionally a number of uses, and can be revoked. Following it (`POST /invitations/{token}/accept`) needs a signed-in person. The
realm has a confidential client `elysion-bff` with a service account that nothing uses yet (its secret is a placeholder of the
production realm, `ELYSION_BFF_CLIENT_SECRET`). Elysion has no credential that changes Keycloak.

Keycloak's own registration page is all or nothing: `registrationAllowed` opens `.../registrations` for everybody. Keycloak has no
built-in authenticator that checks a parameter of the request against an outside service.

## Options

**(A) A custom registration flow in Keycloak.** `registrationAllowed: true`, and the realm's registration flow gets a custom
authenticator (a Java SPI) that asks the business backend whether the token in the request is a valid link and refuses otherwise.
Keycloak's own form, its password policy and its e-mail verification apply unchanged. But Elysion would ship and version a Keycloak
extension (a JAR in a custom Keycloak image, built with Maven in CI), the Helm chart's external Keycloak would need it installed by the
operator, and the switch `registrationAllowed` is on: a mistake in the flow (the authenticator removed, a flow binding reset by an
upgrade or an import) silently opens registration to everybody.

**(B) A short-lived registration token the BFF issues**, which Keycloak checks on its registration page. Keycloak can only check it
with a custom authenticator as in (A), so it is (A) with an extra token; it adds nothing on its own.

**(C) The BFF creates the account through Keycloak's Admin REST API.** Elysion's own page asks for the name, the e-mail address and a
password, the BFF checks the link with the business backend and creates the user with the service account of `elysion-bff`, which
gets the one role `manage-users` of the realm. Keycloak stays stock, `registrationAllowed` stays `false` (its registration page
offers nothing to anybody), and the gate is in Elysion's code, where it has tests. The cost: the BFF holds a credential that can
manage the realm's users, and the sign-up form is Elysion's (Keycloak still enforces its password policy and its user profile).

## Decision

**C: the BFF creates the account through Keycloak's Admin REST API, only for a valid invitation link.**

- **The page.** `/invite/<token>` opened by a person who is not signed in shows a page with two ways on: _Sign in_ (the login of
  today, which comes back to the link) and _Create an account_ (first name, last name, e-mail address, password). After the account
  is made the person signs in on Keycloak's page and lands on the board or the room of the link, as somebody who had an account.
- **The endpoint.** `POST /api/sign-up` on the BFF, `{ invitation, email, firstName, lastName, password }`, without a token (an own
  Traefik router without `forwardAuth`, a rate limit of its own per client address). The token travels in the body, not in the
  path, so it is in no access log.
- **The gate.** The BFF asks the business backend to **reserve a sign-up** of the link (`POST /invitations/{token}/sign-ups`):
  the link must exist, be active (not revoked, not expired, not used up) and, when it has a number of uses, have made fewer accounts
  than that number (`SignUps < MaxUses`, counted on the link). Only then does the BFF create the user; when Keycloak refuses, the
  reservation is given back (`DELETE` on the same path). So a link for five people makes at most five accounts, and a link without a
  limit makes accounts until it expires or is revoked. The backend's two endpoints are anonymous (the token is the authority, as for
  accepting a link) and have no edge route.
- **The account.** `username` and `email` are the address (lower case), `emailVerified: false`, enabled, with the password as a
  permanent credential. **E-mail verification follows the realm:** with `verifyEmail` on, Keycloak asks for it at the first login;
  off (the development realm), it does not. The realm's password policy applies, its refusal is shown on the form.
- **Using the link is unchanged.** Creating the account does not join the board: the first sign-in comes back to the link, which is
  accepted as for anybody (a use is counted then).
- **An existing address is refused** (`409`, "sign in instead"): Keycloak does not allow two users with one address. This is how a
  **deactivated** person (#668) or one disabled at Keycloak stays out: they cannot make a second account with their address, and
  signing in with the old one is refused as before. A link holder can learn that an address has an account, as on Keycloak's own
  registration page; the rate limit bounds it.
- **Configuration.** The BFF gets `KEYCLOAK_URL` (where it reaches Keycloak), `KEYCLOAK_REALM` (`elysion`), `KEYCLOAK_CLIENT_ID`
  (`elysion-bff`) and `KEYCLOAK_CLIENT_SECRET`; without the secret sign-up is off and the endpoint answers `503`. The realm gives
  the service account of `elysion-bff` the client role `realm-management` / `manage-users`, in the development realm and in the
  production realm of the release (`scripts/build-realm.mjs` keeps the service-account users of the clients it keeps).

## Consequences

- `registrationAllowed` stays `false`; Keycloak's registration page answers "registration not allowed" to everybody, with or without
  a link.
- **The client secret of `elysion-bff` becomes sensitive**: `manage-users` can create, change and delete any user of the realm and
  give them realm roles. The BFF only ever calls `POST /admin/realms/<realm>/users`; the secret is kept like the other secrets of the
  deployment (the Helm chart's `existingSecret`), never in a values file. Keycloak's fine-grained admin permissions could narrow the
  role to creating users; revisit when they are stable for the version in use.
- A deployment that signs in only through Entra ID (`AUTH_IDP_HINT`) leaves the secret unset: people come from the company's
  directory, sign-up is off.
- The sign-up form is Elysion's, so it is translated and styled with the app; Keycloak's themes do not apply to it.
- A new column `SignUps` on the invitations.
