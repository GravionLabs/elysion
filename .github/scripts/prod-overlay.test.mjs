// The production overlay of Docker Compose (docker-compose.prod.yml, ADR 0028): the guard that refuses development values
// (scripts/check-prod-env.sh), the generator of its .env (scripts/prod-env.sh), and the rendered stack (`docker compose config`,
// skipped where there is no Docker).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'prod-overlay-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const good = {
  ELYSION_APP_HOST: 'elysion.example.com',
  ELYSION_ID_HOST: 'id.example.com',
  POSTGRES_PASSWORD: 'a'.repeat(64),
  VALKEY_PASSWORD: 'b'.repeat(64),
  S3_ACCESS_KEY: 'c'.repeat(24),
  S3_SECRET_KEY: 'd'.repeat(64),
  WS_TOKEN_SECRET: 'e'.repeat(64),
  INTERNAL_API_SECRET: 'f'.repeat(64),
  KEYCLOAK_ADMIN_USER: 'elysion-bootstrap-admin',
  KEYCLOAK_ADMIN_PASSWORD: '0'.repeat(64),
  ELYSION_BFF_CLIENT_SECRET: '1'.repeat(64),
};

/** @param {Record<string, string | undefined>} env */
function check(env) {
  const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined));
  const result = spawnSync('sh', ['scripts/check-prod-env.sh'], {
    cwd: root,
    env: { PATH: process.env.PATH, ...clean },
    encoding: 'utf8',
  });
  return { status: result.status, stderr: result.stderr };
}

/** @param {string} file */
function readEnv(file) {
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /^[A-Z0-9_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
}

describe('the guard of the production overlay', () => {
  it('lets generated values through', () => {
    assert.equal(check(good).status, 0);
  });

  for (const [name, value] of [
    ['WS_TOKEN_SECRET', 'dev-only-ws-token-secret-change-me-0123456789'],
    ['INTERNAL_API_SECRET', 'dev-only-internal-api-secret-change-me-0123456789'],
    ['S3_SECRET_KEY', 'elysion123'],
    ['POSTGRES_PASSWORD', 'elysion'],
    ['KEYCLOAK_ADMIN_PASSWORD', 'admin'],
    ['ELYSION_BFF_CLIENT_SECRET', 'elysion-bff-dev-secret'],
    ['VALKEY_PASSWORD', 'generate'],
    ['VALKEY_PASSWORD', 'dev-only-valkey-password'],
    ['POSTGRES_PASSWORD', 'short-but-not-a-dev-value'],
    ['POSTGRES_PASSWORD', undefined],
    ['ELYSION_APP_HOST', 'localhost'],
    ['ELYSION_ID_HOST', 'id.localhost'],
    ['ELYSION_ID_HOST', undefined],
    ['KEYCLOAK_ADMIN_USER', 'admin'],
  ]) {
    it(`refuses ${name}=${value ?? '(unset)'}`, () => {
      const result = check({ ...good, [name]: value });
      assert.equal(result.status, 1);
      assert.match(result.stderr, new RegExp(name));
    });
  }

  it('refuses one host name for both, and one secret for both tokens', () => {
    assert.equal(check({ ...good, ELYSION_ID_HOST: good.ELYSION_APP_HOST }).status, 1);
    assert.equal(check({ ...good, INTERNAL_API_SECRET: good.WS_TOKEN_SECRET }).status, 1);
  });
});

describe('scripts/prod-env.sh', () => {
  const file = join(scratch, 'env');
  const run = () =>
    spawnSync(
      'bash',
      ['scripts/prod-env.sh', 'elysion.example.com', 'id.example.com', 'ops@example.com', file],
      { cwd: root, encoding: 'utf8' },
    );

  it('writes a .env with the host names and a random value for every secret, readable by its owner only', () => {
    assert.equal(run().status, 0);
    const env = readEnv(file);
    assert.equal(env.ELYSION_APP_HOST, 'elysion.example.com');
    assert.equal(env.ELYSION_ID_HOST, 'id.example.com');
    assert.equal(env.ACME_EMAIL, 'ops@example.com');
    assert.doesNotMatch(readFileSync(file, 'utf8'), /=generate$/m);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(check(env).status, 0);
  });

  it('never overwrites a .env', () => {
    const before = readFileSync(file, 'utf8');
    assert.equal(run().status, 1);
    assert.equal(readFileSync(file, 'utf8'), before);
  });
});

const hasCompose = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' }).status === 0;

describe('the rendered production stack', { skip: !hasCompose && 'no docker compose' }, () => {
  const envFile = join(scratch, 'compose.env');
  writeFileSync(
    envFile,
    Object.entries(good)
      .map(([k, v]) => `${k}=${v}\n`)
      .join(''),
  );
  const render = () => {
    const result = spawnSync(
      'docker',
      [
        'compose',
        '--env-file',
        envFile,
        '-f',
        'docker-compose.yml',
        '-f',
        'docker-compose.prod.yml',
        'config',
        '--format',
        'json',
      ],
      // Only the env file: a developer's own .env or COMPOSE_* variables must not change the result.
      { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME } },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const text = hasCompose ? render() : '{}';
  /** @type {{ services: Record<string, any> }} */
  const stack = JSON.parse(text);

  it('has no development value in it (what infra/helm/check-no-dev-values.sh refuses in the chart)', () => {
    assert.doesNotMatch(text, /admin\/admin|dev-only-|elysion123|elysion-bff-dev-secret|localhost/);
  });

  it('publishes 80 and 443 only, both on Traefik', () => {
    const published = Object.entries(stack.services).flatMap(([name, service]) =>
      (service.ports ?? []).map((/** @type {any} */ p) => `${name}:${p.published}`),
    );
    assert.deepEqual(published.sort(), ['traefik:443', 'traefik:80']);
  });

  it('runs Keycloak in production mode with the production realm, and the backup', () => {
    const keycloak = stack.services.keycloak;
    assert.deepEqual(keycloak.command, ['start', '--import-realm']);
    assert.equal(keycloak.environment.KC_HOSTNAME, 'https://id.example.com');
    assert.deepEqual(
      keycloak.volumes.map((/** @type {any} */ v) => v.source),
      ['keycloak-import'],
    );
    assert.ok(stack.services.backup, 'the backup service is on');
  });

  it('routes every router by host name, and Keycloak without /admin and the master realm', () => {
    const rules = Object.values(stack.services).flatMap((service) =>
      Object.entries(service.labels ?? {}).filter(([key]) =>
        /^traefik\.http\.routers\.[^.]+\.rule$/.test(key),
      ),
    );
    assert.ok(rules.length >= 6);
    for (const [key, rule] of rules) assert.match(rule, /^Host\(`[a-z.]+`\)/, key);
    const keycloak = stack.services.keycloak.labels['traefik.http.routers.keycloak.rule'];
    assert.match(keycloak, /Host\(`id\.example\.com`\)/);
    assert.match(keycloak, /!PathPrefix\(`\/realms\/master`\)/);
    assert.doesNotMatch(keycloak, /admin/);
  });

  it('runs Traefik without dashboard and API, with a redirect to https and Let’s Encrypt', () => {
    const command = stack.services.traefik.command.join(' ');
    assert.doesNotMatch(command, /--api/);
    assert.match(command, /redirections\.entryPoint\.to=websecure/);
    assert.match(command, /acme\.httpChallenge\.entryPoint=web/);
  });

  it('starts nothing with a secret before the guard has passed', () => {
    for (const name of ['traefik', 'postgres', 'valkey', 'rustfs', 'frontend']) {
      assert.equal(
        stack.services[name].depends_on?.['prod-check']?.condition,
        'service_completed_successfully',
        name,
      );
    }
  });
});
