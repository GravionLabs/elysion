// The names an operator configures Elysion with, and which of those of a release are gone (#1229, ADR 0037 area 5): the
// values of the Helm chart with their types, the keys of the Kubernetes Secret, the variables of `.env` and the documented
// variables of the services. Pure functions, no I/O: `.github/scripts/config-names.test.mjs` reads the files.

/** The name of a variable (`LOG_LEVEL`) or of a setting of the business backend (`Database:MigrateOnStartup`). */
const VARIABLE = /^([A-Z][A-Z0-9]*(_[A-Z0-9]+)*|[A-Za-z]+(:[A-Za-z]+)+)$/;

/**
 * @typedef {object} Files the texts of one state of the repository; what is left out has no names
 * @property {string} [schema] `values.schema.json` of the chart
 * @property {string[]} [templates] the templates of the chart
 * @property {string[]} [envExamples] `.env.example` and `.env.prod.example`
 * @property {string[]} [composeFiles] `docker-compose.yml` and `docker-compose.prod.yml`
 * @property {Record<string, { spec?: string, envExample?: string, sources?: string[] }>} [services] per service its
 *   documentation (the `## Configuration` of a spec or a `.env.example`) and its source
 *
 * @typedef {object} Names
 * @property {Map<string, string[]>} values path of a value and the types it takes (`any`: every type)
 * @property {Set<string>} secretKeys
 * @property {Set<string>} envVariables
 * @property {Map<string, { documented: Set<string>, source: string }>} services
 */

/**
 * @param {Files} files
 * @returns {Names}
 */
export function namesOf({
  schema,
  templates = [],
  envExamples = [],
  composeFiles = [],
  services = {},
}) {
  return {
    values: schema ? valuesOf(JSON.parse(schema)) : new Map(),
    secretKeys: new Set(templates.flatMap(secretKeysOf)),
    envVariables: envVariablesOf(envExamples, composeFiles),
    services: new Map(
      Object.entries(services).map(([service, { spec, envExample, sources = [] }]) => [
        service,
        {
          documented: new Set([
            ...documentedInSpec(spec ?? ''),
            ...variablesInEnv(envExample ?? ''),
          ]),
          source: sources.map(withoutComments).join('\n'),
        },
      ]),
    ),
  };
}

/** A comment that still names a variable must not keep it alive. Strings stay, also one with `//` in it. */
function withoutComments(source) {
  return source.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    (_, string) => string ?? '',
  );
}

/** Every node of the schema below the root, also the ones a map or a list holds (`name.*`, `name[]`). */
function valuesOf(root) {
  const values = new Map();
  const resolve = (node) =>
    node.$ref ? resolve(root.definitions[node.$ref.replace('#/definitions/', '')]) : node;
  const typesOf = (node) => {
    const branches = node.anyOf ?? node.oneOf;
    if (branches) return branches.flatMap((branch) => typesOf(resolve(branch)));
    return node.type ? [node.type].flat() : ['any'];
  };
  const walk = (raw, path) => {
    const node = resolve(raw);
    const types = typesOf(node);
    if (path) values.set(path, types);
    const prefix = path ? `${path}.` : '';
    for (const [name, child] of Object.entries(node.properties ?? {}))
      walk(child, `${prefix}${name}`);
    for (const [pattern, child] of Object.entries(node.patternProperties ?? {})) {
      walk(child, `${prefix}/${pattern}/`);
    }
    // What a map takes under a name of the operator's choice. A closed object takes nothing there.
    if (path && types.includes('object') && node.additionalProperties !== false) {
      walk(node.additionalProperties || {}, `${prefix}*`);
    }
    if (node.items) walk(node.items, `${path}[]`);
  };
  walk(root, '');
  return values;
}

/** The keys the template gives to `elysion.secretEnv` (its `key`, else its `name`) and to `secretKeyRef`. */
function secretKeysOf(template) {
  const argument = (dict, name) => new RegExp(`"${name}"\\s+"([^"]+)"`).exec(dict)?.[1];
  const helper = [...template.matchAll(/"elysion\.secretEnv"\s+\(dict\s+([^)]*)\)/g)].map(
    ([, dict]) => argument(dict, 'key') ?? argument(dict, 'name'),
  );
  const references = [
    ...template.matchAll(/"secretKeyRef"\s+\(dict\s+([^)]*)\)/g),
    ...template.matchAll(/secretKeyRef:\s*\n\s*name:[^\n]*\n\s*(key:[^\n]*)/g),
  ].map(([, text]) => argument(text, 'key') ?? /^key:\s*([\w.-]+)\s*$/.exec(text)?.[1]);
  return [...helper, ...references].filter(Boolean);
}

/** The names set in a `.env` file, also in a line that is commented out. */
function variablesInEnv(text) {
  return [...text.matchAll(/^[ \t]*(?:#[ \t]*)?([A-Z][A-Z0-9_]*)=/gm)].map(([, name]) => name);
}

/** The names of the examples that a compose file reads; `$$` is a `$` of the container, not a variable of `.env`. */
function envVariablesOf(examples, composeFiles) {
  const read = new Set(
    composeFiles.flatMap((text) =>
      [...text.replace(/^\s*#.*$/gm, '').matchAll(/(?<!\$)\$\{?([A-Z][A-Z0-9_]*)/g)].map(
        ([, name]) => name,
      ),
    ),
  );
  return new Set(examples.flatMap(variablesInEnv).filter((name) => read.has(name)));
}

/** The names in backticks in the `## Configuration` section of a spec. */
function documentedInSpec(spec) {
  const section = /^## Configuration$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(spec)?.[1] ?? '';
  return [...section.matchAll(/`([^`\n]+)`/g)]
    .map(([, text]) => text)
    .filter((text) => text.length > 1 && VARIABLE.test(text));
}

/**
 * Whether the source names the variable. `Database:MigrateOnStartup` is also `Database__MigrateOnStartup`, and a
 * connection string is read by its name alone (`GetConnectionString("Elysion")`).
 */
function namedIn(source, name) {
  const forms = [name, name.replaceAll(':', '__')].map(
    (form) => new RegExp(`(?<![A-Za-z0-9_])${form}(?![A-Za-z0-9_])`),
  );
  const connection = /^ConnectionStrings:(\w+)$/.exec(name)?.[1];
  if (connection) forms.push(new RegExp(`GetConnectionString\\("${connection}"\\)`));
  return forms.some((form) => form.test(source));
}

/** A further type passes; `number` takes every `integer`. */
function stillTakes(types, type) {
  return (
    types.includes('any') ||
    types.includes(type) ||
    (type === 'integer' && types.includes('number'))
  );
}

/** An entry that lets no removal pass: incomplete, or for a release from which on nothing may be removed. */
function faultOf(entry) {
  const filled = (value) => typeof value === 'string' && value.trim() !== '';
  const missing = ['name', 'release', 'reason'].filter((key) => !filled(entry?.[key]));
  if (missing.length > 0) return `no ${missing.join(', no ')}`;
  const major = /^v(\d+)\.\d+\.\d+$/.exec(entry.release)?.[1];
  if (major === undefined) return `the release is no tag vX.Y.Z: ${entry.release}`;
  if (Number(major) >= 1) return `ADR 0037 allows no removal within 1.x, also not of ${entry.name}`;
  return undefined;
}

/**
 * What the release offered and is gone now.
 * @param {Names} before the names of the release
 * @param {Names} now the names of the checkout
 * @param {unknown} exceptions the content of config-names-exceptions.json: `{ name, release, reason }` entries
 * @param {string} release the tag `before` belongs to
 * @returns {string[]} one line `<name>: <what>` per removal, and one for every entry that is not allowed
 */
export function removed(before, now, exceptions, release) {
  const findings = [];
  const gone = (name, what = 'gone') => findings.push({ name, what });
  for (const [path, types] of before.values) {
    const current = now.values.get(path);
    if (!current) gone(`value ${path}`);
    else {
      const lost = types.filter((type) => !stillTakes(current, type));
      if (lost.length > 0) gone(`value ${path}`, `no longer takes ${lost.join(', ')}`);
    }
  }
  for (const key of before.secretKeys) if (!now.secretKeys.has(key)) gone(`secret key ${key}`);
  for (const name of before.envVariables) {
    if (!now.envVariables.has(name)) gone(`.env variable ${name}`);
  }
  for (const [service, { documented }] of before.services) {
    const source = now.services.get(service)?.source ?? '';
    for (const name of documented) {
      if (!namedIn(source, name)) gone(`${service} variable ${name}`);
    }
  }
  if (!Array.isArray(exceptions)) {
    return [...findings.map((f) => `${f.name}: ${f.what}`), 'the exceptions are not a list'];
  }
  const faults = exceptions.flatMap((entry, index) => {
    const fault = faultOf(entry);
    return fault ? [`exception ${index + 1}: ${fault}`] : [];
  });
  const allowed = new Set(
    exceptions
      .filter((entry) => !faultOf(entry) && entry.release === release)
      .map((entry) => entry.name),
  );
  return [
    ...findings.filter(({ name }) => !allowed.has(name)).map((f) => `${f.name}: ${f.what}`),
    ...faults,
  ];
}
