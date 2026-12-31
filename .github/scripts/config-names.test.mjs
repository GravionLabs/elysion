// What the last release offered an operator to configure is still there, and the chart still renders with its values files
// (#1229, ADR 0037 area 5). The rules are in scripts/config-names.mjs.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { namesOf, removed } from '../../scripts/config-names.mjs';
import { upgradeFrom } from '../../scripts/release-versions.mjs';
import { git, orSkip, releaseFiles, remoteTags } from './release-files.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const CHART = 'infra/helm/elysion';
const EXCEPTIONS = 'scripts/config-names-exceptions.json';
const SERVICES = {
  bff: { spec: 'docs/specs/bff.md', sources: ['apps/bff/src', 'packages/node-logging/src'] },
  realtime: {
    envExample: 'apps/realtime/.env.example',
    sources: ['apps/realtime/src', 'packages/node-logging/src'],
  },
  'business-backend': {
    spec: 'docs/specs/business-backend.md',
    sources: ['apps/business-backend/src'],
  },
};
/** A test that still names a variable must not keep it alive. */
const TEST_FILE = /\.(spec|test)\.ts$|\/testing\//;

const checkout = {
  list: (path) =>
    git(root, 'ls-files', '--cached', '--others', '--exclude-standard', '--', path)
      .split('\n')
      // A file that is deleted but still in the index is gone.
      .filter((file) => file && existsSync(join(root, file))),
  read: (path) => readFileSync(join(root, path), 'utf8'),
};

/**
 * The files of one state for `namesOf`. A file that is not there gives no names, so for the checkout all of it is gone.
 * The sources are read for the checkout only: of a release the documentation counts.
 */
function filesOf({ list, read }, { sources = false } = {}) {
  const text = (path) => (list(path).length > 0 ? read(path) : undefined);
  const texts = (...paths) => paths.flatMap((path) => list(path).map(read));
  return {
    schema: text(`${CHART}/values.schema.json`),
    templates: texts(`${CHART}/templates`),
    envExamples: texts('.env.example', '.env.prod.example'),
    composeFiles: texts('docker-compose.yml', 'docker-compose.prod.yml'),
    services: Object.fromEntries(
      Object.entries(SERVICES).map(([service, paths]) => [
        service,
        {
          spec: paths.spec && text(paths.spec),
          envExample: paths.envExample && text(paths.envExample),
          sources: sources
            ? paths.sources
                .flatMap(list)
                .filter((file) => !TEST_FILE.test(file))
                .map(read)
            : [],
        },
      ]),
    ),
  };
}

const ci = Boolean(process.env.CI);
const helm = () => {
  const { status, error } = spawnSync('helm', ['version']);
  if (status !== 0) throw new Error(error?.message ?? `helm version ended with ${status}`);
  return true;
};

describe('the configuration of the releases an upgrade starts from (#1229)', () => {
  let releases;
  let unreadable;
  before(() => {
    try {
      const tags = remoteTags(root);
      releases = upgradeFrom([...tags.keys()]).map((version) => {
        const files = releaseFiles(root, `v${version}`, tags.get(`v${version}`));
        const values = {
          kind: files.read(`${CHART}/values-kind.yaml`),
          production: files.read(`${CHART}/values-production.example.yaml`),
          options: files.read('infra/helm/snapshot-values/options.yaml'),
        };
        return { tag: files.tag, texts: filesOf(files), values };
      });
    } catch (error) {
      unreadable = error;
    }
  });
  const releasesOrSkip = (t) =>
    orSkip(t, ci, 'the files of the releases cannot be read', () => {
      if (unreadable) throw unreadable;
      return releases;
    });

  it('keeps every name and type', (t) => {
    const found = releasesOrSkip(t);
    if (!found) return;
    const now = namesOf(filesOf(checkout, { sources: true }));
    const exceptions = JSON.parse(checkout.read(EXCEPTIONS));
    for (const { tag, texts } of found) {
      const names = namesOf(texts);
      // Guards against a reader that finds nothing and therefore never fails.
      assert.ok(names.values.size && names.secretKeys.size && names.envVariables.size, tag);
      for (const [service, { documented }] of names.services) {
        assert.ok(documented.size, `${tag}: no documented variable of ${service}`);
      }
      const findings = removed(names, now, exceptions, tag);
      assert.equal(
        findings.length,
        0,
        `gone since ${tag} (a removal on purpose: a { name, release, reason } entry in ${EXCEPTIONS}, the name being the line below up to the colon):\n${findings.join('\n')}`,
      );
    }
  });

  it('renders the chart with their values files', (t) => {
    const found = releasesOrSkip(t);
    if (!found || !orSkip(t, ci, 'helm is missing', helm)) return;
    const dir = mkdtempSync(join(tmpdir(), 'config-names-'));
    try {
      for (const { tag, values } of found) {
        const file = (name) => {
          const path = join(dir, `${tag}-${name}.yaml`);
          writeFileSync(path, values[name]);
          return path;
        };
        for (const names of [['kind'], ['production'], ['kind', 'options']]) {
          const args = ['template', 'elysion', join(root, CHART), '--namespace', 'elysion'];
          for (const name of names) args.push('-f', file(name));
          assert.doesNotThrow(
            () => execFileSync('helm', args, { stdio: ['ignore', 'ignore', 'pipe'] }),
            `the chart does not render with the values of ${tag}: ${names.join(' + ')}`,
          );
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** The names of a small state of the repository; `change` edits a copy of its texts. */
function namesAfter(change = () => {}) {
  const texts = {
    schema: {
      properties: {
        replicas: { type: 'object', additionalProperties: false, properties: {} },
        image: { $ref: '#/definitions/image' },
      },
      definitions: {
        image: {
          type: 'object',
          additionalProperties: false,
          properties: { tag: { type: ['string', 'number'] } },
        },
      },
    },
    template: `
      (include "elysion.secretEnv" (dict "root" . "name" "TOKEN_SECRET") | fromYaml)
      (include "elysion.secretEnv" (dict "root" . "name" "ConnectionStrings__Elysion" "key" "DB_URL") | fromYaml)
      (dict "valueFrom" (dict "secretKeyRef" (dict "name" .Values.secrets.existingSecret "key" "HEADERS")))`,
    env: 'APP_HOST=a\n# LIMIT=1\nDEV_PORT=2\n',
    // oxlint-disable-next-line eslint/no-template-curly-in-string -- the syntax of compose, not a template
    compose: 'a: ${APP_HOST}\nb: ${LIMIT:-1}\nc: $${DEV_PORT}\n# ${DEV_PORT}\n',
    spec: '## Configuration\n\n| `LOG_LEVEL` | `info` |\n- `Database:Migrate` and `ConnectionStrings:Elysion`, `--migrate`\n\n## Other\n\n`NOT_ONE`\n',
    source: 'env.LOG_LEVEL; GetValue("Database:Migrate"); GetConnectionString("Elysion")',
  };
  change(texts);
  return namesOf({
    schema: JSON.stringify(texts.schema),
    templates: [texts.template],
    envExamples: [texts.env],
    composeFiles: [texts.compose],
    services: { bff: { spec: texts.spec, sources: [texts.source] } },
  });
}

const compare = (change, exceptions = [], release = 'v0.5.0') =>
  removed(namesAfter(), namesAfter(change), exceptions, release);
const rename = (key, from, to) => (texts) => {
  texts[key] = texts[key].replaceAll(from, to);
};

describe('namesOf', () => {
  it('reads the names with their types', () => {
    const names = namesAfter();
    assert.deepEqual(Object.fromEntries(names.values), {
      replicas: ['object'],
      image: ['object'],
      'image.tag': ['string', 'number'],
    });
    assert.deepEqual([...names.secretKeys], ['TOKEN_SECRET', 'DB_URL', 'HEADERS']);
    assert.deepEqual([...names.envVariables], ['APP_HOST', 'LIMIT']);
    assert.deepEqual(
      [...names.services.get('bff').documented],
      ['LOG_LEVEL', 'Database:Migrate', 'ConnectionStrings:Elysion'],
    );
  });
});

describe('removed', () => {
  it('finds nothing in the same files', () => assert.deepEqual(compare(), []));

  it('refuses a renamed value', () => {
    const findings = compare((texts) => {
      texts.schema.definitions.image.properties = { version: { type: ['string', 'number'] } };
    });
    assert.deepEqual(findings, ['value image.tag: gone']);
  });

  it('refuses a renamed Secret key', () => {
    assert.deepEqual(compare(rename('template', '"DB_URL"', '"DATABASE_URL"')), [
      'secret key DB_URL: gone',
    ]);
  });

  it('refuses a renamed variable of .env and of a service', () => {
    assert.deepEqual(compare(rename('compose', 'APP_HOST', 'HOST_NAME')), [
      '.env variable APP_HOST: gone',
    ]);
    assert.deepEqual(compare(rename('source', 'LOG_LEVEL', 'LOG_LEVEL_NAME')), [
      'bff variable LOG_LEVEL: gone',
    ]);
  });

  it('refuses a variable that only a comment still names', () => {
    const findings = compare((texts) => {
      texts.source = `// env.LOG_LEVEL\n/** LOG_LEVEL */\n/* LOG_LEVEL */\n${texts.source.replace('env.LOG_LEVEL', "'http://x'")}`;
    });
    assert.deepEqual(findings, ['bff variable LOG_LEVEL: gone']);
  });

  it('takes a setting of the backend in the form of the environment', () => {
    assert.deepEqual(compare(rename('source', 'Database:Migrate', 'Database__Migrate')), []);
  });

  it('passes a new value, a new key, a new variable and a further type', () => {
    const findings = compare((texts) => {
      texts.schema.properties.extra = { type: 'string' };
      texts.schema.definitions.image.properties.tag = { type: ['string', 'number', 'null'] };
      texts.template += '(include "elysion.secretEnv" (dict "root" . "name" "NEW_KEY"))';
      texts.env += 'NEW=1\n';
      // oxlint-disable-next-line eslint/no-template-curly-in-string -- the syntax of compose, not a template
      texts.compose += 'd: ${NEW}\n';
      texts.source += ' env.NEW';
    });
    assert.deepEqual(findings, []);
  });

  it('refuses a narrower type, and lets number take an integer', () => {
    const tag = (type) => (texts) => {
      texts.schema.definitions.image.properties.tag = { type };
    };
    assert.deepEqual(compare(tag('string')), ['value image.tag: no longer takes number']);
    const integer = namesAfter(tag('integer'));
    assert.deepEqual(removed(integer, namesAfter(tag('number')), [], 'v0.5.0'), []);
    assert.deepEqual(removed(namesAfter(tag('number')), integer, [], 'v0.5.0'), [
      'value image.tag: no longer takes number',
    ]);
  });

  it('refuses a map that no longer takes names of the operator', () => {
    const open = (additionalProperties) => (texts) => {
      texts.schema.properties.labels = { type: 'object', additionalProperties };
    };
    assert.deepEqual(removed(namesAfter(open(true)), namesAfter(open(false)), [], 'v0.5.0'), [
      'value labels.*: gone',
    ]);
  });

  const renamed = rename('template', '"DB_URL"', '"DATABASE_URL"');
  const entry = { name: 'secret key DB_URL', release: 'v0.5.0', reason: 'Because (#1).' };

  it('lets one removal pass for the release the entry names', () => {
    assert.deepEqual(compare(renamed, [entry]), []);
    assert.deepEqual(compare(renamed, [entry], 'v0.6.0'), ['secret key DB_URL: gone']);
    assert.deepEqual(
      compare(
        (texts) => {
          renamed(texts);
          rename('compose', 'APP_HOST', 'HOST_NAME')(texts);
        },
        [entry],
      ),
      ['.env variable APP_HOST: gone'],
    );
  });

  it('refuses an entry without a reason', () => {
    assert.deepEqual(compare(renamed, [{ ...entry, reason: ' ' }]), [
      'secret key DB_URL: gone',
      'exception 1: no reason',
    ]);
  });

  it('refuses an entry for 1.0.0 or later', () => {
    for (const release of ['v1.0.0', 'v2.3.0']) {
      assert.deepEqual(compare(renamed, [{ ...entry, release }], release), [
        'secret key DB_URL: gone',
        'exception 1: ADR 0037 allows no removal within 1.x, also not of secret key DB_URL',
      ]);
    }
    assert.deepEqual(compare(undefined, [{ ...entry, release: '0.5.0' }]), [
      'exception 1: the release is no tag vX.Y.Z: 0.5.0',
    ]);
    assert.deepEqual(compare(undefined, {}), ['the exceptions are not a list']);
  });
});
