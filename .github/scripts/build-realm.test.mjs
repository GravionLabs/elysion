import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { APP_URL, BFF_SECRET, buildProductionRealm } from '../../scripts/build-realm.mjs';

const dev = JSON.parse(
  readFileSync(new URL('../../infra/keycloak/realm-elysion.json', import.meta.url), 'utf8'),
);
const production = buildProductionRealm(dev);
const text = JSON.stringify(production);

describe('the production realm', () => {
  it('has no people and no direct password grant, and requires TLS for external requests', () => {
    assert.ok(production.users.every((user) => user.serviceAccountClientId !== undefined));
    assert.ok(production.users.every((user) => user.credentials === undefined));
    assert.equal(production.sslRequired, 'external');
    for (const client of production.clients) assert.equal(client.directAccessGrantsEnabled, false);
  });

  it('has no development address and no development secret', () => {
    assert.doesNotMatch(text, /localhost/);
    assert.doesNotMatch(text, /dev-secret|dev-only|elysion123/);
  });

  it('takes the address of the application and the BFF secret from the environment', () => {
    const frontend = production.clients.find((c) => c.clientId === 'elysion-frontend');
    assert.deepEqual(frontend.redirectUris, [`${APP_URL}/*`]);
    assert.deepEqual(frontend.webOrigins, [APP_URL]);
    assert.equal(frontend.attributes['post.logout.redirect.uris'], `${APP_URL}/*`);
    assert.equal(production.clients.find((c) => c.clientId === 'elysion-bff').secret, BFF_SECRET);
  });

  it('keeps every client of the development realm except the example ones, and every role and mapper', () => {
    assert.deepEqual(
      production.clients.map((c) => c.clientId),
      ['elysion-frontend', 'elysion-bff'],
    );
    assert.deepEqual(production.roles, dev.roles);
    assert.deepEqual(production.clients[0].protocolMappers, dev.clients[0].protocolMappers);
  });

  it('keeps Microsoft Entra ID switched off unless the operator switches it on, with no development address or secret', () => {
    const provider = production.identityProviders.find((p) => p.alias === 'microsoft');
    assert.equal(provider.enabled, '${ENTRA_ENABLED:false}');
    assert.match(provider.config.clientSecret, /^\$\{ENTRA_CLIENT_SECRET:/);
    assert.doesNotMatch(JSON.stringify(provider), /localhost|keycloak:8080|dev-secret/);
    assert.deepEqual(production.identityProviderMappers, dev.identityProviderMappers);
  });

  it("keeps the BFF's service account with manage-users and nothing more, for sign-up from an invitation link (ADR 0035)", () => {
    assert.deepEqual(production.users, [
      {
        username: 'service-account-elysion-bff',
        enabled: true,
        serviceAccountClientId: 'elysion-bff',
        realmRoles: ['default-roles-elysion'],
        clientRoles: { 'realm-management': ['manage-users'] },
      },
    ]);
  });

  it('keeps the registration closed: an account is only made from an invitation link', () => {
    assert.equal(dev.registrationAllowed, false);
    assert.equal(production.registrationAllowed, false);
  });

  it('slows down password guessing and holds local passwords to a policy, since the login is on the Internet (#972)', () => {
    assert.equal(production.bruteForceProtected, true);
    assert.equal(production.permanentLockout, false);
    assert.ok(production.failureFactor > 0 && production.failureFactor <= 10);
    assert.match(production.passwordPolicy, /length\(8\)/);
    assert.match(production.passwordPolicy, /notEmail/);
  });

  it('links a first sign-in through the identity provider to an existing account only after its password (#972)', () => {
    const flows = production.authenticationFlows;
    const first = flows.find((f) => f.alias === 'elysion first broker login');
    assert.equal(
      production.identityProviders.find((p) => p.alias === 'microsoft').firstBrokerLoginFlowAlias,
      first.alias,
    );
    assert.ok(
      flows.every((f) =>
        f.authenticationExecutions.every((e) => e.authenticator !== 'idp-auto-link'),
      ),
    );
    const link = flows.find(
      (f) => f.alias === first.authenticationExecutions.find((e) => e.authenticatorFlow).flowAlias,
    );
    assert.deepEqual(
      link.authenticationExecutions.map((e) => [e.authenticator, e.requirement]),
      [
        ['idp-confirm-link', 'REQUIRED'],
        ['idp-username-password-form', 'REQUIRED'],
      ],
    );
  });

  it('limits a session to 8 hours, the window of a change in the directory (ADR 0027)', () => {
    assert.equal(production.ssoSessionMaxLifespan, 28800);
  });

  it('leaves out the example integration client, which is demo-only and shares no secret with the BFF', () => {
    assert.ok(dev.clients.some((c) => c.clientId === 'elysion-integration-example'));
    assert.equal(
      production.clients.find((c) => c.clientId === 'elysion-integration-example'),
      undefined,
    );
    assert.doesNotMatch(text, /integration-example/);
  });

  it('drops any client whose clientId ends in -example and keeps one that only contains it', () => {
    const realm = {
      clients: [
        { clientId: 'acme-example' },
        { clientId: 'example-sync' },
        { clientId: 'elysion-bff', secret: 'x' },
      ],
      users: [
        { username: 'someone' },
        { username: 'service-account-acme-example', serviceAccountClientId: 'acme-example' },
        { username: 'service-account-example-sync', serviceAccountClientId: 'example-sync' },
      ],
    };
    const built = buildProductionRealm(realm);
    assert.deepEqual(
      built.clients.map((c) => c.clientId),
      ['example-sync', 'elysion-bff'],
    );
    assert.deepEqual(
      built.users.map((u) => u.username),
      ['service-account-example-sync'],
    );
  });

  it('does not change the development realm', () => {
    assert.ok(dev.users.length > 0);
    assert.ok(dev.clients.some((c) => c.clientId === 'elysion-integration-example'));
    assert.equal(dev.sslRequired, 'none');
  });
});

describe('the development realms on a second dev stack (#890)', () => {
  const stub = readFileSync(
    new URL('../../infra/keycloak/realm-entra-stub.json', import.meta.url),
    'utf8',
  );
  const frontend = dev.clients.find((c) => c.clientId === 'elysion-frontend');

  it("take the browser's addresses from the environment at import, with the one stack's as the default", () => {
    assert.deepEqual(frontend.redirectUris, [
      '${ELYSION_DEV_FRONTEND_URL:http://localhost:4200}/*',
      '${ELYSION_DEV_APP_URL:http://localhost}/*',
    ]);
    assert.deepEqual(frontend.webOrigins, [
      '${ELYSION_DEV_FRONTEND_URL:http://localhost:4200}',
      '${ELYSION_DEV_APP_URL:http://localhost}',
    ]);
    assert.equal(
      frontend.attributes['post.logout.redirect.uris'],
      '${ELYSION_DEV_FRONTEND_URL:http://localhost:4200}/*##${ELYSION_DEV_APP_URL:http://localhost}/*',
    );
  });

  it("put Keycloak's own address into the stand-in for Microsoft Entra ID the same way", () => {
    const realm = JSON.parse(stub);
    assert.equal(realm.attributes.frontendUrl, '${ELYSION_DEV_KEYCLOAK_URL:http://localhost:8081}');
    assert.ok(
      realm.clients[0].redirectUris.includes(
        '${ELYSION_DEV_KEYCLOAK_URL:http://localhost:8081}/realms/elysion/broker/microsoft/endpoint',
      ),
    );
    assert.doesNotMatch(stub, /"http:\/\/localhost:8081/);
  });

  it('leave none of these placeholders in the production realm', () => {
    assert.doesNotMatch(text, /ELYSION_DEV_/);
  });
});
