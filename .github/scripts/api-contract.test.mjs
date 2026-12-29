import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  applyExceptions,
  compareDocuments,
  compareSchema,
  compareWebhookContracts,
} from '../../scripts/api-contract.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const DOCUMENT = 'docs/api/openapi.v1.json';
const WEBHOOKS = 'apps/business-backend/contracts/webhooks.v1.schema.json';
const EXCEPTIONS = 'scripts/api-contract-exceptions.json';
const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The highest `vX.Y.Z` without a suffix, by number, of what `git ls-remote --tags --refs` prints. */
function highestStableTag(lsRemote) {
  return lsRemote
    .split('\n')
    .map((line) => /^([0-9a-f]+)\trefs\/tags\/(v(\d+)\.(\d+)\.(\d+))$/.exec(line))
    .filter(Boolean)
    .map(([, sha, tag, ...version]) => ({ sha, tag, version: version.map(Number) }))
    .sort((a, b) => a.version.reduce((order, part, i) => order || part - b.version[i], 0))
    .at(-1);
}

/**
 * A JSON file (the OpenAPI document) of the last stable release of `origin`, also in a checkout of one commit without tags
 * (`actions/checkout`). A full clone is fetched without `--depth`, which would cut its history off. `document` is `undefined`
 * when the release does not have the file.
 */
function releaseDocument(cwd, path = DOCUMENT) {
  const release = highestStableTag(git(cwd, 'ls-remote', '--tags', '--refs', 'origin', 'v*'));
  if (!release) throw new Error('origin has no stable release tag (vX.Y.Z)');
  const { sha, tag } = release;
  try {
    git(cwd, 'cat-file', '-e', `${sha}^{commit}`);
  } catch {
    const shallow = git(cwd, 'rev-parse', '--is-shallow-repository').trim() === 'true';
    const depth = shallow ? ['--depth=1'] : [];
    git(cwd, 'fetch', ...depth, '--no-tags', 'origin', `refs/tags/${tag}`);
  }
  const there = git(cwd, 'ls-tree', '--name-only', sha, '--', path).trim() !== '';
  return { tag, document: there ? JSON.parse(git(cwd, 'show', `${sha}:${path}`)) : undefined };
}

/** The release, or nothing: then the test fails in CI and is skipped with a message elsewhere. */
function releaseOrSkip(t, cwd, ci, path = DOCUMENT) {
  try {
    return releaseDocument(cwd, path);
  } catch (error) {
    const message = `${path} of the last release cannot be fetched: ${error.message}`;
    if (ci) assert.fail(message);
    t.skip(message);
    return undefined;
  }
}

function assertAdditive(findings, tag) {
  const left = applyExceptions(findings, readJson(EXCEPTIONS), tag);
  assert.equal(
    left.length,
    0,
    `not additive against ${tag} (an exception: ${EXCEPTIONS}, see docs/agents-md-refs/releases-and-dependencies.md):\n${left.join('\n')}`,
  );
}

/**
 * The schema of the webhook deliveries against the one of the release.
 * @param {{ tag: string, document?: object }} release
 * @param {object | undefined} current the file of now; `undefined` when it is gone
 * @returns {{ findings: string[], message?: string }}
 */
function webhookFindings({ tag, document }, current) {
  if (!document) return { findings: [], message: `no schema in ${tag}, nothing to compare` };
  if (!current) return { findings: [`${WEBHOOKS}: removed`] };
  return { findings: compareWebhookContracts(document, current) };
}

describe('the public API against the last release (#1225, ADR 0037)', () => {
  it('only adds to it', (t) => {
    const release = releaseOrSkip(t, root, process.env.CI);
    if (!release) return;
    assert.ok(release.document, `${release.tag} has no ${DOCUMENT}`);
    assertAdditive(compareDocuments(release.document, readJson(DOCUMENT)), release.tag);
  });

  it('only adds to the webhook deliveries', (t) => {
    const release = releaseOrSkip(t, root, process.env.CI, WEBHOOKS);
    if (!release) return;
    const current = existsSync(join(root, WEBHOOKS)) ? readJson(WEBHOOKS) : undefined;
    const { findings, message } = webhookFindings(release, current);
    if (message) t.diagnostic(message);
    assertAdditive(findings, release.tag);
  });
});

describe('reading the document of the release', () => {
  let dir;
  const commit = (origin, content, tag) => {
    writeFileSync(join(origin, DOCUMENT), JSON.stringify(content));
    git(origin, 'add', '.');
    git(origin, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', tag, '--no-gpg-sign');
    git(origin, 'tag', '--no-sign', tag);
  };
  const clone = (name, ...args) => {
    const url = pathToFileURL(join(dir, 'origin')).href;
    git(dir, 'clone', '-q', '--no-tags', ...args, url, name);
    return join(dir, name);
  };

  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'api-contract-'));
    const origin = join(dir, 'origin');
    mkdirSync(join(origin, 'docs/api'), { recursive: true });
    git(origin, 'init', '-q', '-b', 'main');
    for (const tag of ['v0.9.0', 'v0.10.0', 'v0.11.0-beta.1']) commit(origin, { of: tag }, tag);
    commit(origin, { of: 'head' }, 'head');
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('takes the highest stable version by number, in a checkout of one commit without tags', () => {
    const checkout = clone('shallow', '--depth=1');
    assert.equal(git(checkout, 'tag'), '');
    assert.deepEqual(releaseDocument(checkout), { tag: 'v0.10.0', document: { of: 'v0.10.0' } });
  });

  it('fails in CI and is skipped with a message elsewhere when it cannot be fetched', () => {
    const checkout = clone('offline');
    git(checkout, 'remote', 'set-url', 'origin', join(dir, 'gone'));
    const skipped = [];
    const context = { skip: (message) => skipped.push(message) };
    assert.equal(releaseOrSkip(context, checkout, undefined), undefined);
    assert.match(skipped[0], /cannot be fetched/);
    assert.throws(() => releaseOrSkip(context, checkout, 'true'), /cannot be fetched/);
  });

  it('fetches a later release into a full clone and leaves its history whole', () => {
    const checkout = clone('full');
    commit(join(dir, 'origin'), { of: 'v1.0.0' }, 'v1.0.0');
    assert.deepEqual(releaseDocument(checkout).document, { of: 'v1.0.0' });
    assert.equal(git(checkout, 'rev-parse', '--is-shallow-repository').trim(), 'false');
  });

  it('has no document for a file the release does not have', () => {
    const release = releaseDocument(clone('without'), 'contracts/none.json');
    assert.equal(release.document, undefined);
    assert.deepEqual(webhookFindings(release, { $defs: {} }), {
      findings: [],
      message: `no schema in ${release.tag}, nothing to compare`,
    });
  });

  it('knows no release without a stable tag', () => {
    assert.equal(highestStableTag('abc\trefs/tags/v1.0.0-beta.1\n'), undefined);
  });
});

/** A document with one route; `change` edits a copy of it. */
const base = () => ({
  paths: {
    '/boards/{id}': {
      post: {
        'x-required-scope': 'boards:write',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          {
            name: 'limit',
            in: 'query',
            required: false,
            schema: { type: 'integer', maximum: 200 },
          },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Input' } } },
        },
        responses: {
          200: {
            headers: { ETag: { schema: { type: 'string' } } },
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Board' } } },
          },
          404: {},
        },
      },
    },
  },
  components: {
    schemas: {
      Input: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 100 },
          role: { type: 'string', enum: ['Editor', 'Viewer'] },
          note: { type: ['string', 'null'] },
        },
        required: ['name'],
      },
      Board: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          kind: { type: 'string', enum: ['a', 'b'] },
          size: { type: 'integer' },
          room: { type: ['string', 'null'] },
          hint: { type: 'string' },
          children: { type: 'array', items: { $ref: '#/components/schemas/Board' } },
          before: { anyOf: [{ $ref: '#/components/schemas/Small' }, { type: 'null' }] },
        },
        required: ['id', 'kind'],
      },
      Small: { type: 'object', properties: { at: { type: 'string' } } },
    },
  },
});

const findingsOf = (change) => {
  const changed = base();
  change(changed, changed.paths['/boards/{id}'].post, changed.components.schemas);
  return compareDocuments(base(), changed);
};

const ROUTE = 'POST /boards/{id}:';
const IN = `${ROUTE} request body application/json`;
const OUT = `${ROUTE} response 200 application/json`;

describe('compareDocuments', () => {
  it('finds nothing in the same document, also with a schema that holds itself', () => {
    assert.deepEqual(compareDocuments(base(), base()), []);
  });

  /** @type {[string, (...args: any[]) => unknown, string][]} */
  const breaking = [
    ['a route', (d) => delete d.paths['/boards/{id}'], '/boards/{id}: route removed'],
    ['a method', (d) => delete d.paths['/boards/{id}'].post, `POST /boards/{id}: method removed`],
    [
      'a parameter',
      (d, op) => op.parameters.pop(),
      `${ROUTE} query parameter \`limit\`: parameter removed`,
    ],
    [
      'a renamed parameter',
      (d, op) => (op.parameters[1].name = 'max'),
      `${ROUTE} query parameter \`limit\`: parameter removed`,
    ],
    [
      'a new required parameter',
      (d, op) => op.parameters.push({ name: 'v', in: 'query', required: true, schema: {} }),
      `${ROUTE} query parameter \`v\`: new required parameter`,
    ],
    [
      'a parameter that becomes required',
      (d, op) => (op.parameters[1].required = true),
      `${ROUTE} query parameter \`limit\`: optional parameter becomes required`,
    ],
    [
      'a smaller maximum',
      (d, op) => (op.parameters[1].schema.maximum = 100),
      `${ROUTE} query parameter \`limit\`: maximum changes from 200 to 100`,
    ],
    [
      'a success status',
      (d, op) => delete op.responses[200],
      `${ROUTE} response 200: status removed`,
    ],
    [
      'an error status',
      (d, op) => delete op.responses[404],
      `${ROUTE} response 404: status removed`,
    ],
    [
      'a response header',
      (d, op) => delete op.responses[200].headers.ETag,
      `${ROUTE} response 200 header \`etag\`: removed`,
    ],
    [
      'a response field',
      (d, op, s) => delete s.Board.properties.size,
      `${OUT} field \`size\`: field removed`,
    ],
    [
      'a type',
      (d, op, s) => (s.Board.properties.size.type = 'string'),
      `${OUT} field \`size\`: type changes from integer to string`,
    ],
    [
      'a format',
      (d, op, s) => delete s.Board.properties.id.format,
      `${OUT} field \`id\`: format changes from uuid to none`,
    ],
    [
      'a response field that becomes optional',
      (d, op, s) => s.Board.required.pop(),
      `${OUT} field \`kind\`: becomes optional`,
    ],
    [
      'a response field that can become null',
      (d, op, s) => (s.Board.properties.hint.type = ['string', 'null']),
      `${OUT} field \`hint\`: can become null`,
    ],
    [
      'a removed value of a response enum',
      (d, op, s) => s.Board.properties.kind.enum.pop(),
      `${OUT} field \`kind\`: value "b" of the enum is removed`,
    ],
    [
      'a new required input',
      (d, op, s) => {
        s.Input.properties.more = { type: 'string' };
        s.Input.required.push('more');
      },
      `${IN} field \`more\`: new required field`,
    ],
    [
      'an input that becomes required',
      (d, op, s) => s.Input.required.push('note'),
      `${IN} field \`note\`: optional field becomes required`,
    ],
    [
      'a removed input',
      (d, op, s) => delete s.Input.properties.note,
      `${IN} field \`note\`: field removed`,
    ],
    [
      'a removed value of an input enum',
      (d, op, s) => s.Input.properties.role.enum.pop(),
      `${IN} field \`role\`: value "Viewer" of the enum is no longer accepted`,
    ],
    [
      'a smaller maxLength',
      (d, op, s) => (s.Input.properties.name.maxLength = 50),
      `${IN} field \`name\`: maxLength changes from 100 to 50`,
    ],
    [
      'a larger minLength',
      (d, op, s) => (s.Input.properties.name.minLength = 2),
      `${IN} field \`name\`: minLength changes from 1 to 2`,
    ],
    [
      'an input type less',
      (d, op, s) => (s.Input.properties.note.type = 'string'),
      `${IN} field \`note\`: no longer accepts null`,
    ],
    [
      'an input that refuses further fields',
      (d, op, s) => (s.Input.additionalProperties = false),
      `${IN}: further fields are no longer accepted`,
    ],
    ['a removed request body', (d, op) => delete op.requestBody, `${ROUTE} request body: removed`],
    [
      'another scope',
      (d, op) => (op['x-required-scope'] = 'boards:admin'),
      `${ROUTE} x-required-scope changes from "boards:write" to "boards:admin"`,
    ],
    [
      'an anyOf that differs',
      (d, op, s) => s.Board.properties.before.anyOf.pop(),
      `${OUT} field \`before\`: anyOf differs`,
    ],
    [
      'a field behind an anyOf',
      (d, op, s) => delete s.Small.properties.at,
      `${OUT} field \`before.at\`: field removed`,
    ],
    [
      'an unknown keyword',
      (d, op, s) => (s.Board.properties.hint.pattern = '^a'),
      `${OUT} field \`hint\`: keyword \`pattern\` is not known to the comparison`,
    ],
    [
      'an unknown keyword in a new field',
      (d, op, s) => (s.Board.properties.more = { allOf: [] }),
      `${OUT} field \`more\`: keyword \`allOf\` is not known to the comparison`,
    ],
  ];
  for (const [name, change, expected] of breaking) {
    it(`finds ${name}`, () => {
      const findings = findingsOf(change);
      assert.ok(findings.includes(expected), `${expected}\nnot in:\n${findings.join('\n')}`);
    });
  }

  it('finds a request body that becomes required', () => {
    const optional = base();
    optional.paths['/boards/{id}'].post.requestBody.required = false;
    assert.deepEqual(compareDocuments(optional, base()), [
      `${ROUTE} request body: optional body becomes required`,
    ]);
  });

  it('finds an unknown keyword in a new route', () => {
    const findings = findingsOf((d) => {
      d.paths['/new'] = {
        get: { responses: { 200: { content: { 'text/plain': { schema: { not: {} } } } } } },
      };
    });
    assert.deepEqual(findings, [
      'GET /new: response 200 text/plain: keyword `not` is not known to the comparison',
    ]);
  });

  /** @type {[string, (...args: any[]) => unknown][]} */
  const additive = [
    ['a new route', (d) => (d.paths['/more'] = { get: { responses: { 200: {} } } })],
    [
      'a new optional parameter',
      (d, op) => op.parameters.push({ name: 'v', in: 'query', schema: { type: 'string' } }),
    ],
    ['a new optional input', (d, op, s) => (s.Input.properties.more = { type: 'string' })],
    [
      'a new response field',
      (d, op, s) => {
        s.Board.properties.more = { type: 'string' };
        s.Board.required.push('more');
      },
    ],
    ['a new value of a response enum', (d, op, s) => s.Board.properties.kind.enum.push('c')],
    ['a new value of an input enum', (d, op, s) => s.Input.properties.role.enum.push('Owner')],
    ['a new status', (d, op) => (op.responses[409] = {})],
    [
      'an input that accepts more',
      (d, op, s) => {
        delete s.Input.properties.name.maxLength;
        s.Input.required = [];
      },
    ],
    [
      'changed descriptions, examples, tags and order',
      (d, op, s) => {
        op.description = 'new';
        op.tags = ['new'];
        op.parameters.reverse();
        s.Board.properties.id.description = 'new';
        s.Board.properties.id.example = 'new';
        s.Board.required.reverse();
        s.Board.properties.kind.enum.reverse();
        s.Board.properties.before.anyOf.reverse();
        s.Board.properties.before.anyOf[0].description = 'new';
      },
    ],
  ];
  for (const [name, change] of additive) {
    it(`finds nothing for ${name}`, () => assert.deepEqual(findingsOf(change), []));
  }
});

describe('compareSchema', () => {
  it('compares one schema of a payload on its own', () => {
    const schema = (type) => ({ type: 'object', properties: { at: { type } } });
    assert.deepEqual(
      compareSchema(schema('string'), schema('number'), {
        direction: 'output',
        at: 'board.renamed',
      }),
      ['board.renamed field `at`: type changes from string to number'],
    );
  });
});

describe('the webhook deliveries', () => {
  const contract = () => ({
    'x-headers': ['Elysion-Event'],
    $defs: {
      'board.renamed': {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
      },
    },
  });
  const findingsOfContract = (change) => {
    const changed = contract();
    change(changed, changed.$defs['board.renamed']);
    return webhookFindings({ tag: 'v1.0.0', document: contract() }, changed).findings;
  };

  it('finds nothing for a new type, field or header', () => {
    const findings = findingsOfContract((file, renamed) => {
      file.$defs['board.moved'] = { type: 'object', properties: { to: { type: 'string' } } };
      file['x-headers'].push('Elysion-More');
      renamed.properties.more = { type: 'string' };
    });
    assert.deepEqual(findings, []);
  });

  /** @type {[string, (...args: any[]) => unknown, string][]} */
  const breaking = [
    [
      'a removed type',
      (f) => delete f.$defs['board.renamed'],
      'webhook board.renamed: event removed',
    ],
    [
      'a removed field',
      (f, e) => delete e.properties.name,
      'webhook board.renamed field `name`: field removed',
    ],
    ['a removed header', (f) => f['x-headers'].pop(), 'webhook header `Elysion-Event`: removed'],
    [
      'a changed type',
      (f, e) => (e.properties.name.type = 'integer'),
      'webhook board.renamed field `name`: type changes from string to integer',
    ],
    [
      'a changed format',
      (f, e) => (e.properties.name.format = 'uuid'),
      'webhook board.renamed field `name`: format changes from none to uuid',
    ],
    [
      'a field that becomes optional',
      (f, e) => e.required.pop(),
      'webhook board.renamed field `name`: becomes optional',
    ],
    [
      'a field that becomes nullable',
      (f, e) => (e.properties.name.type = ['string', 'null']),
      'webhook board.renamed field `name`: can become null',
    ],
    [
      'an unknown keyword',
      (f) => (f.allOf = []),
      'webhooks: keyword `allOf` is not known to the comparison',
    ],
  ];
  for (const [name, change, expected] of breaking) {
    it(`finds ${name}`, () => assert.deepEqual(findingsOfContract(change), [expected]));
  }

  it('finds a file that was in the release and is gone', () => {
    const release = { tag: 'v1.0.0', document: contract() };
    assert.deepEqual(webhookFindings(release, undefined).findings, [`${WEBHOOKS}: removed`]);
  });

  it('compares the file of now with itself without a finding', () => {
    assert.deepEqual(compareWebhookContracts(readJson(WEBHOOKS), readJson(WEBHOOKS)), []);
  });
});

describe('applyExceptions', () => {
  const entry = { finding: 'a', release: 'v1.0.0', reason: 'security fix' };

  it('lets the finding pass for that release only', () => {
    assert.deepEqual(applyExceptions(['a', 'b'], [entry], 'v1.0.0'), ['b']);
    assert.deepEqual(applyExceptions(['a'], [entry], 'v1.1.0'), ['a']);
  });

  it('fails an entry without a reason, also one of another release', () => {
    for (const reason of [undefined, '  ']) {
      assert.deepEqual(applyExceptions(['a'], [{ ...entry, reason }], 'v1.0.0'), [
        'a',
        'exception 1: no reason',
      ]);
      assert.deepEqual(applyExceptions([], [{ ...entry, reason }], 'v2.0.0'), [
        'exception 1: no reason',
      ]);
    }
  });

  it('fails a file that is no list', () => {
    assert.deepEqual(applyExceptions([], {}, 'v1.0.0'), ['the exceptions are not a list']);
  });
});
