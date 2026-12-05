// The production realm, derived from the development realm (ADR 0028): `infra/keycloak/realm-elysion.json` is the one source of truth
// and this removes what only the demo needs. Two files edited by hand would diverge the first time somebody adds a client.
//
//   node scripts/build-realm.mjs [out-file]     (default: stdout; CI writes realm-elysion.production.json and attaches it to the release)
//
// The result has no example clients (a `clientId` ending in `-example`, such as `elysion-integration-example`: demo-only, its secret is in
// the docs, and without the dropped users its service account would lose its role), no people (only the service-account users of the
// clients it keeps, which carry their roles: the BFF's `manage-users` for sign-up from an invitation link, ADR 0035), no direct password grant, `sslRequired: external`,
// brute-force protection and a password policy (the login is on the Internet, #972), and Keycloak `${VAR}` placeholders (substituted from the
// environment at import) for the address of the application and the secret of the BFF's client:
//   ELYSION_APP_URL             https://elysion.example   (no trailing slash)
//   ELYSION_BFF_CLIENT_SECRET   a long random string, also what the BFF is configured with

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const APP_URL = '${ELYSION_APP_URL}';
export const BFF_SECRET = '${ELYSION_BFF_CLIENT_SECRET}';

/**
 * Keycloak's brute-force detection (off unless the realm says so): after ten failed passwords the account waits a minute, longer with
 * every further failure up to fifteen minutes, and never for good, so that guessing cannot lock a person out for ever (#972).
 */
export const BRUTE_FORCE = {
  bruteForceProtected: true,
  permanentLockout: false,
  failureFactor: 10,
  waitIncrementSeconds: 60,
  maxFailureWaitSeconds: 900,
  maxDeltaTimeSeconds: 43200,
};

/** The BFF's sign-up asks for 8 characters (`MIN_PASSWORD_LENGTH`); Keycloak holds every local password to the same and more. */
export const PASSWORD_POLICY = 'length(8) and maxLength(128) and notUsername and notEmail';

/** @param {{ clientId: string }} client */
export const isExampleClient = (client) => client.clientId.endsWith('-example');

/** @param {Record<string, any>} realm the parsed development realm */
export function buildProductionRealm(realm) {
  const production = structuredClone(realm);
  const kept = new Set(
    production.clients
      .filter((client) => !isExampleClient(client))
      .map((client) => client.clientId),
  );
  const serviceAccounts = (production.users ?? []).filter(
    (user) => user.serviceAccountClientId !== undefined && kept.has(user.serviceAccountClientId),
  );
  if (serviceAccounts.length > 0) production.users = serviceAccounts;
  else delete production.users;
  production.sslRequired = 'external';
  Object.assign(production, BRUTE_FORCE);
  production.passwordPolicy = PASSWORD_POLICY;
  production.clients = production.clients
    .filter((client) => !isExampleClient(client))
    .map((client) => {
      const next = { ...client, directAccessGrantsEnabled: false };
      if (client.publicClient) {
        next.redirectUris = [`${APP_URL}/*`];
        next.webOrigins = [APP_URL];
        if (client.attributes?.['post.logout.redirect.uris'] !== undefined) {
          next.attributes = {
            ...client.attributes,
            'post.logout.redirect.uris': `${APP_URL}/*`,
          };
        }
      }
      if (client.secret !== undefined) next.secret = BFF_SECRET;
      return next;
    });
  return production;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const source = new URL('../infra/keycloak/realm-elysion.json', import.meta.url);
  const json = `${JSON.stringify(buildProductionRealm(JSON.parse(readFileSync(source, 'utf8'))), null, 2)}\n`;
  if (process.argv[2]) writeFileSync(process.argv[2], json);
  else process.stdout.write(json);
}
