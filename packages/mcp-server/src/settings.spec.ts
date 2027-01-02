import { describe, expect, it } from 'vitest';
import { readSettings, SettingsError } from './settings.js';

const URL_OK = { ELYSION_URL: 'https://elysion.example.com' };
const noFile = (): string => {
  throw Object.assign(new Error('open /secret/path'), { code: 'ENOENT' });
};

function messageOf(env: Record<string, string>, readFile = noFile): string {
  try {
    readSettings(env, readFile);
  } catch (error) {
    if (error instanceof SettingsError) return error.message;
    throw error;
  }
  return 'accepted';
}

describe('readSettings', () => {
  it('takes the address and the token', () => {
    expect(
      readSettings(
        { ELYSION_URL: ' https://elysion.example.com:8443/ ', ELYSION_TOKEN: 'elp_a ' },
        noFile,
      ),
    ).toEqual({ origin: 'https://elysion.example.com:8443', token: 'elp_a' });
  });

  it('takes the token from a file, with a line break and a byte order mark', () => {
    const files: Record<string, string> = { '/token': '\uFEFFelp_b\r\n' };
    const settings = readSettings(
      { ...URL_OK, ELYSION_TOKEN_FILE: '/token' },
      (path) => files[path] ?? '',
    );
    expect(settings.token).toBe('elp_b');
  });

  it.each([
    [{}, /^ELYSION_URL is missing/],
    [{ ELYSION_URL: 'elysion' }, /^ELYSION_URL is not a web address/],
    [{ ELYSION_URL: 'ftp://elysion.example.com' }, /^ELYSION_URL is not a web address/],
    [{ ELYSION_URL: 'https://elysion.example.com/boards/1' }, /^ELYSION_URL has more than/],
    [{ ELYSION_URL: 'https://me:pw@elysion.example.com' }, /^ELYSION_URL has more than/],
    [URL_OK, /^The access token is missing/],
    [{ ...URL_OK, ELYSION_TOKEN: 'a', ELYSION_TOKEN_FILE: 'b' }, /both set/],
    [{ ...URL_OK, ELYSION_TOKEN: 'elp_a elp_b' }, /^ELYSION_TOKEN is not an access token/],
    [{ ...URL_OK, ELYSION_TOKEN_FILE: '/none' }, /cannot be read \(ENOENT\)\.$/],
  ])('refuses %j with one sentence', (env, message) => {
    expect(messageOf(env)).toMatch(message);
    expect(messageOf(env)).not.toContain('\n');
  });

  it('refuses an empty file and one that is not plain text', () => {
    const env = { ...URL_OK, ELYSION_TOKEN_FILE: '/token' };
    expect(messageOf(env, () => '\n')).toMatch(/is empty/);
    expect(messageOf(env, () => 'e\0l\0p\0')).toMatch(/is not an access token/);
  });

  it('repeats no value, which could be a token in the wrong setting', () => {
    for (const env of [
      { ELYSION_URL: 'elp_secret' },
      { ...URL_OK, ELYSION_TOKEN_FILE: 'elp_secret' },
      { ...URL_OK, ELYSION_TOKEN: 'elp_secret\nelp_secret' },
    ]) {
      expect(messageOf(env)).not.toMatch(/elp_secret|accepted/);
    }
  });

  it('refuses http, except for localhost or when it is allowed', () => {
    const token = { ELYSION_TOKEN: 'elp_a' };
    const plain = { ...token, ELYSION_URL: 'http://elysion.example.com' };
    expect(messageOf(plain)).toMatch(/uses http/);
    expect(messageOf({ ...plain, ELYSION_ALLOW_HTTP: 'true' })).toMatch(/uses http/);
    expect(messageOf({ ...token, ELYSION_URL: 'http://localhost.example.com' })).toMatch(
      /uses http/,
    );
    expect(messageOf({ ...plain, ELYSION_ALLOW_HTTP: '1' })).toBe('accepted');
    expect(messageOf({ ...token, ELYSION_URL: 'http://localhost:8080' })).toBe('accepted');
  });
});
