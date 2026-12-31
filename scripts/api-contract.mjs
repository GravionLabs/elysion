// Whether a change of the public API only adds (#1225, ADR 0037, area 1): compares two OpenAPI 3.1 documents, or two schemas of
// the webhook deliveries (#1238), and lists what a client of the first can no longer rely on. A function of the documents,
// without I/O; the git calls and the files are in .github/scripts/api-contract.test.mjs.
//
// The direction matters. An input (parameter, request body) must accept at least what it accepted; an output (response, its
// headers, a webhook payload) must send at most what it sent, apart from new fields and new enum values, which a client copes
// with.

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

/** Schema keywords that change nothing a client relies on. */
const ANNOTATIONS = new Set([
  'description',
  'title',
  'example',
  'examples',
  'default',
  'deprecated',
]);

/** Every schema keyword the comparison understands; another one is a finding. */
const KNOWN = new Set([
  ...ANNOTATIONS,
  '$ref',
  'type',
  'enum',
  'format',
  'contentMediaType',
  'properties',
  'required',
  'items',
  'additionalProperties',
  'anyOf',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
]);

/** Input limits: the keyword, and whether the new value accepts less than the old one. */
/** @type {[string, (before: number | undefined, after: number) => boolean][]} */
const LIMITS = [
  ['minLength', (before, after) => after > (before ?? 0)],
  ['maxLength', (before, after) => after < (before ?? Infinity)],
  ['minimum', (before, after) => after > (before ?? -Infinity)],
  ['maximum', (before, after) => after < (before ?? Infinity)],
];

/** The order for every sort: it only has to be the same for both documents. */
const byText = (a, b) => a.localeCompare(b);

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** JSON with sorted keys, so that the order makes no difference. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!isObject(value)) return JSON.stringify(value) ?? 'undefined';
  const entries = Object.keys(value)
    .sort(byText)
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`);
  return `{${entries.join(',')}}`;
}

/** The target of a local reference (`#/components/...`), or `undefined`. */
function lookup(document, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return undefined;
  let target = document;
  for (const part of ref.slice(2).split('/')) {
    target = target?.[part.replaceAll('~1', '/').replaceAll('~0', '~')];
  }
  return target;
}

/** A parameter, request body, response or header that may be a `$ref`. */
function deref(object, document) {
  const seen = new Set();
  let current = object;
  while (current?.$ref !== undefined && !seen.has(current.$ref)) {
    seen.add(current.$ref);
    current = lookup(document, current.$ref);
    if (current === undefined) throw new Error(`cannot resolve ${[...seen].at(-1)}`);
  }
  return current;
}

/**
 * A schema with its references followed. Keywords beside a `$ref` are kept, except that one that would replace a keyword of
 * the target is reported as `$ref with <keyword>`, which the comparison does not know.
 */
function resolve(schema, document) {
  const refs = [];
  let current = schema;
  while (isObject(current) && current.$ref !== undefined) {
    const { $ref, ...siblings } = current;
    const target = lookup(document, $ref);
    if (target === undefined || refs.includes($ref)) return { schema: current, refs };
    refs.push($ref);
    const merged = { ...target };
    for (const [key, value] of Object.entries(siblings)) {
      const replaces = key in target && !ANNOTATIONS.has(key);
      merged[replaces ? `$ref with ${key}` : key] = value;
    }
    current = merged;
  }
  if (current === true || current === undefined) current = {};
  return { schema: current, refs };
}

/** The types a schema allows; `undefined` for any. */
function typesOf(schema) {
  if (schema === false) return new Set();
  if (schema.type === undefined) return undefined;
  return new Set([schema.type].flat());
}

const covers = (types, type) => types.has(type) || (type === 'integer' && types.has('number'));

const typeNames = (types) =>
  types === undefined ? 'any' : [...types].sort(byText).join(' or ') || 'none';

function compareTypes(before, after, direction, report) {
  const was = typesOf(before);
  const is = typesOf(after);
  if (direction === 'input') {
    if (is === undefined) return;
    if (was === undefined) {
      report(`type changes from any to ${typeNames(is)}`);
      return;
    }
    if (was.has('null') && !is.has('null')) report('no longer accepts null');
    if ([...was].some((type) => type !== 'null' && !covers(is, type))) {
      report(`type changes from ${typeNames(was)} to ${typeNames(is)}`);
    }
    return;
  }
  // An output that was untyped promised nothing.
  if (was === undefined) return;
  if (is === undefined) {
    report(`type changes from ${typeNames(was)} to any`);
    return;
  }
  if (is.has('null') && !was.has('null')) report('can become null');
  const plain = (types) => canonical([...types].filter((type) => type !== 'null').sort(byText));
  if (plain(was) !== plain(is)) report(`type changes from ${typeNames(was)} to ${typeNames(is)}`);
}

function compareEnums(before, after, direction, report) {
  const was = before.enum?.map(canonical);
  const is = after.enum?.map(canonical);
  if (direction === 'input') {
    if (is === undefined) return;
    if (was === undefined) {
      report('only the values of an enum are accepted now');
      return;
    }
    for (const value of was.filter((entry) => !is.includes(entry))) {
      report(`value ${value} of the enum is no longer accepted`);
    }
  } else if (was !== undefined && is !== undefined) {
    for (const value of was.filter((entry) => !is.includes(entry))) {
      report(`value ${value} of the enum is removed`);
    }
  }
}

/** A branch of an `anyOf` without what may differ in it unnoticed: annotations and the order of keys and lists. */
function signature(schema) {
  if (!isObject(schema)) return canonical(schema);
  const kept = {};
  for (const [key, value] of Object.entries(schema)) {
    if (ANNOTATIONS.has(key)) continue;
    if (key === 'properties') {
      kept[key] = Object.fromEntries(
        Object.entries(value).map(([name, sub]) => [name, signature(sub)]),
      );
    } else if (key === 'items' || key === 'additionalProperties') {
      kept[key] = signature(value);
    } else if (key === 'anyOf') {
      kept[key] = value.map(signature).sort(byText);
    } else if (key === 'required' || key === 'enum' || key === 'type') {
      kept[key] = [value].flat().map(canonical).sort(byText);
    } else {
      kept[key] = value;
    }
  }
  return canonical(kept);
}

/** Walks one place of the two documents. `before === undefined`: new, so only unknown keywords can be findings. */
function walk(before, after, context, path, stack) {
  const { direction, documents, findings } = context;
  const report = (message) =>
    findings.push(`${context.at}${path ? ` field \`${path}\`` : ''}: ${message}`);

  const isNew = before === undefined;
  const old = resolve(isNew ? {} : before, documents[0]);
  const now = resolve(after, documents[1]);
  // A cycle: this pair of components is being compared further up.
  if (old.refs.length > 0 || now.refs.length > 0) {
    const key = canonical([isNew, old.refs, now.refs, direction]);
    if (stack.has(key)) return;
    stack = new Set(stack).add(key);
  }
  const was = old.schema;
  const is = now.schema;

  const unknown = new Set(
    [was, is].flatMap((schema) => Object.keys(schema).filter((key) => !KNOWN.has(key))),
  );
  if (was.$ref !== undefined || is.$ref !== undefined) unknown.add('$ref that cannot be resolved');
  for (const key of unknown) report(`keyword \`${key}\` is not known to the comparison`);

  const child = (name) => (path ? `${path}.${name}` : name);

  if (!isNew) {
    compareTypes(was, is, direction, report);
    compareEnums(was, is, direction, report);
    for (const key of ['format', 'contentMediaType']) {
      if (was[key] !== is[key]) {
        report(`${key} changes from ${was[key] ?? 'none'} to ${is[key] ?? 'none'}`);
      }
    }
    if (direction === 'input') {
      for (const [key, narrows] of LIMITS) {
        if (is[key] !== undefined && narrows(was[key], is[key])) {
          report(`${key} changes from ${was[key] ?? 'none'} to ${is[key]}`);
        }
      }
    }
  }

  // Properties, their presence and whether they are required.
  const oldProperties = was.properties ?? {};
  const newProperties = is.properties ?? {};
  for (const name of Object.keys(oldProperties)) {
    if (!Object.hasOwn(newProperties, name)) {
      findings.push(`${context.at} field \`${child(name)}\`: field removed`);
    }
  }
  for (const [name, schema] of Object.entries(newProperties)) {
    const existed = Object.hasOwn(oldProperties, name);
    walk(existed ? oldProperties[name] : undefined, schema, context, child(name), stack);
  }
  if (!isNew) {
    const oldRequired = new Set(was.required);
    const newRequired = new Set(is.required);
    if (direction === 'input') {
      for (const name of newRequired) {
        if (oldRequired.has(name)) continue;
        const what = Object.hasOwn(oldProperties, name)
          ? 'optional field becomes required'
          : 'new required field';
        findings.push(`${context.at} field \`${child(name)}\`: ${what}`);
      }
    } else {
      for (const name of oldRequired) {
        const removed = Object.hasOwn(oldProperties, name) && !Object.hasOwn(newProperties, name);
        if (!newRequired.has(name) && !removed) {
          findings.push(`${context.at} field \`${child(name)}\`: becomes optional`);
        }
      }
    }
  }

  if (was.items !== undefined || is.items !== undefined) {
    walk(isNew ? undefined : (was.items ?? {}), is.items ?? {}, context, `${path}[]`, stack);
  }

  // The values of a map (`additionalProperties`): absent is the same as `true`.
  const oldValues = was.additionalProperties ?? true;
  const newValues = is.additionalProperties ?? true;
  if (newValues === false) {
    if (!isNew && direction === 'input' && oldValues !== false) {
      report('further fields are no longer accepted');
    } else if (!isNew && direction === 'output' && isObject(oldValues)) {
      report('the fields of the map are removed');
    }
  } else if (isObject(oldValues) || isObject(newValues)) {
    // Where no further fields were allowed, what is allowed now is new.
    const existed = !isNew && oldValues !== false;
    walk(existed ? oldValues : undefined, newValues, context, child('*'), stack);
  }

  if (was.anyOf !== undefined || is.anyOf !== undefined) {
    const oldBranches = [...(was.anyOf ?? [])].sort((a, b) =>
      signature(a).localeCompare(signature(b)),
    );
    const newBranches = [...(is.anyOf ?? [])].sort((a, b) =>
      signature(a).localeCompare(signature(b)),
    );
    const same = canonical(oldBranches.map(signature)) === canonical(newBranches.map(signature));
    if (!isNew && !same) report('anyOf differs');
    newBranches.forEach((branch, index) => {
      walk(isNew || !same ? undefined : oldBranches[index], branch, context, path, stack);
    });
  }
}

/**
 * The findings of one schema, for the public API and the webhook payloads.
 * @param {unknown} before the schema of the release; `undefined` for a new one, which only unknown keywords can fail
 * @param {unknown} after the schema of now
 * @param {object} options
 * @param {'input' | 'output'} options.direction what a client sends, or what it receives
 * @param {object[]} [options.documents] the documents the two schemas resolve their `$ref` in, the release first
 * @param {string} [options.at] where the schema is used; starts every finding
 * @returns {string[]}
 */
export function compareSchema(before, after, { direction, documents = [{}, {}], at = 'schema' }) {
  const findings = [];
  walk(before, after, { direction, documents, findings, at }, '', new Set());
  return [...new Set(findings)];
}

/** The media types of a request body or a response. */
function compareContent(before, after, context, direction) {
  const { documents, findings, at } = context;
  const old = before ?? {};
  const now = after ?? {};
  for (const type of Object.keys(old)) {
    if (!now[type]) findings.push(`${at} ${type}: media type removed`);
  }
  for (const [type, media] of Object.entries(now)) {
    const existed = old[type];
    findings.push(
      ...compareSchema(existed ? (existed.schema ?? {}) : undefined, media.schema ?? {}, {
        direction,
        documents,
        at: `${at} ${type}`,
      }),
    );
  }
}

/** The parameters of an operation, those of its path included, by place and name. */
function parametersOf(pathItem, operation, document) {
  const parameters = new Map();
  for (const entry of [...(pathItem.parameters ?? []), ...(operation.parameters ?? [])]) {
    const parameter = deref(entry, document);
    const name = parameter.in === 'header' ? parameter.name.toLowerCase() : parameter.name;
    parameters.set(`${parameter.in} parameter \`${name}\``, parameter);
  }
  return parameters;
}

function compareParameters(before, after, context) {
  const { documents, findings, at } = context;
  for (const name of before.keys()) {
    if (!after.has(name)) findings.push(`${at} ${name}: parameter removed`);
  }
  for (const [name, parameter] of after) {
    const old = before.get(name);
    if (parameter.required && !old?.required) {
      findings.push(
        `${at} ${name}: ${old ? 'optional parameter becomes required' : 'new required parameter'}`,
      );
    }
    if (old) {
      for (const key of ['style', 'explode', 'allowReserved', 'allowEmptyValue']) {
        if (old[key] !== parameter[key]) findings.push(`${at} ${name}: ${key} changes`);
      }
      compareContent(old.content, parameter.content, { ...context, at: `${at} ${name}` }, 'input');
    }
    findings.push(
      ...compareSchema(old ? (old.schema ?? {}) : undefined, parameter.schema ?? {}, {
        direction: 'input',
        documents,
        at: `${at} ${name}`,
      }),
    );
  }
}

function compareRequestBody(before, after, context) {
  const { documents, findings, at } = context;
  const old = before && deref(before, documents[0]);
  const now = after && deref(after, documents[1]);
  const body = `${at} request body`;
  if (old && !now) {
    findings.push(`${body}: removed`);
    return;
  }
  if (!now) return;
  if (now.required && !old?.required) {
    findings.push(`${body}: ${old ? 'optional body becomes required' : 'new required body'}`);
  }
  compareContent(old?.content, now.content, { ...context, at: body }, 'input');
}

/** Response headers by their name in lower case. */
const headersOf = (response) =>
  new Map(Object.entries(response.headers ?? {}).map(([name, h]) => [name.toLowerCase(), h]));

function compareResponses(before = {}, after = {}, context) {
  const { documents, findings, at } = context;
  for (const status of Object.keys(before)) {
    if (!after[status]) findings.push(`${at} response ${status}: status removed`);
  }
  for (const [status, entry] of Object.entries(after)) {
    const now = deref(entry, documents[1]);
    const old = before[status] && deref(before[status], documents[0]);
    const response = `${at} response ${status}`;
    compareContent(old?.content, now.content, { ...context, at: response }, 'output');

    const oldHeaders = old ? headersOf(old) : new Map();
    const newHeaders = headersOf(now);
    for (const name of oldHeaders.keys()) {
      if (!newHeaders.has(name)) findings.push(`${response} header \`${name}\`: removed`);
    }
    for (const [name, value] of newHeaders) {
      const header = deref(value, documents[1]);
      const existed = oldHeaders.has(name) ? deref(oldHeaders.get(name), documents[0]) : undefined;
      if (existed?.required && !header.required) {
        findings.push(`${response} header \`${name}\`: becomes optional`);
      }
      findings.push(
        ...compareSchema(existed ? (existed.schema ?? {}) : undefined, header.schema ?? {}, {
          direction: 'output',
          documents,
          at: `${response} header \`${name}\``,
        }),
      );
    }
  }
}

/** How a credential is sent: a scheme that is gone or of another kind locks a client out. */
function compareSecuritySchemes(before, after, findings) {
  const old = before.components?.securitySchemes ?? {};
  const now = after.components?.securitySchemes ?? {};
  for (const [name, scheme] of Object.entries(old)) {
    const kind = (value) => canonical([value.type, value.scheme, value.in, value.name]);
    if (!now[name]) findings.push(`security scheme \`${name}\`: removed`);
    else if (kind(scheme) !== kind(now[name]))
      findings.push(`security scheme \`${name}\`: changes`);
  }
}

/**
 * What is not additive from one OpenAPI document to the next, each finding with its route and field.
 * @param {object} before the document of the release
 * @param {object} after the document of now
 * @returns {string[]}
 */
export function compareDocuments(before, after) {
  const documents = [before, after];
  const findings = [];
  const paths = after.paths ?? {};
  for (const [path, pathItem] of Object.entries(before.paths ?? {})) {
    if (!paths[path]) {
      findings.push(`${path}: route removed`);
      continue;
    }
    for (const method of METHODS) {
      if (pathItem[method] && !paths[path][method]) {
        findings.push(`${method.toUpperCase()} ${path}: method removed`);
      }
    }
  }
  for (const [path, pathItem] of Object.entries(paths)) {
    for (const method of METHODS) {
      const now = pathItem[method];
      if (!now) continue;
      const oldItem = before.paths?.[path];
      const old = oldItem?.[method];
      const at = `${method.toUpperCase()} ${path}:`;
      const context = { documents, findings, at };
      if (!old) {
        // A new route breaks nothing; what it holds must still be understood.
        const none = { documents, findings: [], at };
        compareParameters(new Map(), parametersOf(pathItem, now, after), none);
        compareRequestBody(undefined, now.requestBody, none);
        compareResponses({}, now.responses, none);
        findings.push(...none.findings.filter((finding) => finding.includes('keyword `')));
        continue;
      }
      for (const key of ['x-required-scope', 'security']) {
        const was = old[key] ?? (key === 'security' ? before.security : undefined);
        const is = now[key] ?? (key === 'security' ? after.security : undefined);
        if (canonical(was) !== canonical(is)) {
          findings.push(`${at} ${key} changes from ${canonical(was)} to ${canonical(is)}`);
        }
      }
      compareParameters(
        parametersOf(oldItem, old, before),
        parametersOf(pathItem, now, after),
        context,
      );
      compareRequestBody(old.requestBody, now.requestBody, context);
      compareResponses(old.responses, now.responses, context);
    }
  }
  compareSecuritySchemes(before, after, findings);
  return [...new Set(findings)];
}

/** The keys of the webhook schema file beside its definitions, which the comparison knows. */
const WEBHOOK_KEYS = new Set([...ANNOTATIONS, '$schema', '$defs', 'x-headers']);

/**
 * What is not additive from one schema of the webhook deliveries to the next: a definition per event type in `$defs`, the
 * header names in `x-headers`.
 * @param {object} before the file of the release
 * @param {object} after the file of now
 * @returns {string[]}
 */
export function compareWebhookContracts(before, after) {
  const findings = Object.keys(after)
    .filter((key) => !WEBHOOK_KEYS.has(key))
    .map((key) => `webhooks: keyword \`${key}\` is not known to the comparison`);
  const events = after.$defs ?? {};
  for (const type of Object.keys(before.$defs ?? {})) {
    if (!Object.hasOwn(events, type)) findings.push(`webhook ${type}: event removed`);
  }
  for (const [type, schema] of Object.entries(events)) {
    findings.push(
      ...compareSchema(before.$defs?.[type], schema, {
        direction: 'output',
        documents: [before, after],
        at: `webhook ${type}`,
      }),
    );
  }
  const headers = new Set((after['x-headers'] ?? []).map((name) => name.toLowerCase()));
  for (const name of before['x-headers'] ?? []) {
    if (!headers.has(name.toLowerCase())) findings.push(`webhook header \`${name}\`: removed`);
  }
  return findings;
}

/**
 * Lets the findings through that have an exception for this release.
 * @param {string[]} findings
 * @param {unknown} exceptions the content of api-contract-exceptions.json: `{ finding, release, reason }` entries
 * @param {string} release the tag the findings were made against
 * @returns {string[]} the findings left, and one for every entry that is incomplete
 */
export function applyExceptions(findings, exceptions, release) {
  if (!Array.isArray(exceptions)) return [...findings, 'the exceptions are not a list'];
  const filled = (value) => typeof value === 'string' && value.trim() !== '';
  const incomplete = exceptions.flatMap((entry, index) => {
    const missing = ['finding', 'release', 'reason'].filter((key) => !filled(entry?.[key]));
    return missing.length > 0 ? [`exception ${index + 1}: no ${missing.join(', no ')}`] : [];
  });
  const allowed = new Set(
    exceptions
      .filter((entry) => entry?.release === release && filled(entry.reason))
      .map((entry) => entry.finding),
  );
  return [...findings.filter((finding) => !allowed.has(finding)), ...incomplete];
}
