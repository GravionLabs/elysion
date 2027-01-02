/** What the person who set the program up has to change; the message goes to stderr as it is. */
export class SettingsError extends Error {}

export interface Settings {
  /** The origin of the installation; the token goes nowhere else. */
  origin: string;
  token: string;
}

type Environment = Readonly<Record<string, string | undefined>>;

// No message repeats a value: somebody may have put the token into the wrong setting.

function originOf(env: Environment): string {
  const value = env['ELYSION_URL']?.trim();
  if (!value) {
    throw new SettingsError(
      'ELYSION_URL is missing: set it to the address of your Elysion, for example https://elysion.example.com.',
    );
  }
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new SettingsError(
      'ELYSION_URL is not a web address: it looks like https://elysion.example.com.',
    );
  }
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new SettingsError(
      'ELYSION_URL has more than the address of your Elysion: leave out everything after the host and the port, and any sign-in.',
    );
  }
  if (
    url.protocol === 'http:' &&
    url.hostname !== 'localhost' &&
    env['ELYSION_ALLOW_HTTP'] !== '1'
  ) {
    throw new SettingsError(
      'ELYSION_URL uses http, which would send your token unprotected: use https, or set ELYSION_ALLOW_HTTP=1 to allow it.',
    );
  }
  return url.origin;
}

function readTokenFile(path: string, readFile: (path: string) => string): string {
  try {
    return readFile(path);
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? ` (${String(error.code)})` : '';
    throw new SettingsError(`The file named in ELYSION_TOKEN_FILE cannot be read${code}.`);
  }
}

function tokenOf(env: Environment, readFile: (path: string) => string): string {
  const inline = env['ELYSION_TOKEN']?.trim();
  const path = env['ELYSION_TOKEN_FILE']?.trim();
  if (inline && path) {
    throw new SettingsError('ELYSION_TOKEN and ELYSION_TOKEN_FILE are both set: keep one of them.');
  }
  if (!inline && !path) {
    throw new SettingsError(
      'The access token is missing: set ELYSION_TOKEN_FILE to a file that has it, or ELYSION_TOKEN to the token.',
    );
  }
  const name = path ? 'The file named in ELYSION_TOKEN_FILE' : 'ELYSION_TOKEN';
  const token = path ? readTokenFile(path, readFile).trim() : inline;
  if (!token) throw new SettingsError(`${name} is empty: it has to have the access token.`);
  // Anything else cannot be in a header. A file in UTF-16, as older PowerShells write it, ends here too.
  if (!/^[\x21-\x7e]+$/.test(token)) {
    throw new SettingsError(
      `${name} is not an access token: it has to have only the token, as plain text in one line.`,
    );
  }
  return token;
}

export function readSettings(env: Environment, readFile: (path: string) => string): Settings {
  return { origin: originOf(env), token: tokenOf(env, readFile) };
}
