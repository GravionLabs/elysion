import { BadGatewayException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { KeycloakUsersClient, type NewUser } from './keycloak-users.client.js';

const user: NewUser = {
  email: 'neu@example.com',
  firstName: 'Nora',
  lastName: 'Neu',
  password: 'correct horse',
};

function configOf(values: Partial<AppConfig>): AppConfigService {
  const all: Partial<AppConfig> = {
    KEYCLOAK_REALM: 'elysion',
    KEYCLOAK_CLIENT_ID: 'elysion-bff',
    ...values,
  };
  return { get: (key: keyof AppConfig) => all[key] } as AppConfigService;
}

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });
const token = (value: string, seconds = 300) =>
  json(200, { access_token: value, expires_in: seconds });

describe('KeycloakUsersClient', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let client: KeycloakUsersClient;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    client = new KeycloakUsersClient(
      configOf({ KEYCLOAK_URL: 'http://keycloak:8080', KEYCLOAK_CLIENT_SECRET: 's3cret' }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  const urls = () =>
    fetchMock.mock.calls.map(([url]) => (url instanceof Request ? url.url : url.toString()));

  it('is off without the secret or without the address', () => {
    expect(client.enabled).toBe(true);
    expect(new KeycloakUsersClient(configOf({ KEYCLOAK_URL: 'http://k' })).enabled).toBe(false);
    expect(new KeycloakUsersClient(configOf({ KEYCLOAK_CLIENT_SECRET: 's' })).enabled).toBe(false);
  });

  it('takes a service-account token once and keeps it until shortly before it expires', async () => {
    let now = 0;
    fetchMock
      .mockResolvedValueOnce(token('t1', 60))
      .mockResolvedValueOnce(json(201))
      .mockResolvedValueOnce(json(201))
      .mockResolvedValueOnce(token('t2', 60))
      .mockResolvedValueOnce(json(201));

    await expect(client.createUser(user, () => now)).resolves.toBe('created');
    now = 29_000;
    await expect(client.createUser(user, () => now)).resolves.toBe('created');
    now = 31_000;
    await expect(client.createUser(user, () => now)).resolves.toBe('created');

    expect(urls()).toEqual([
      'http://keycloak:8080/realms/elysion/protocol/openid-connect/token',
      'http://keycloak:8080/admin/realms/elysion/users',
      'http://keycloak:8080/admin/realms/elysion/users',
      'http://keycloak:8080/realms/elysion/protocol/openid-connect/token',
      'http://keycloak:8080/admin/realms/elysion/users',
    ]);
    const [, last] = fetchMock.mock.calls.at(-1)!;
    expect(new Headers(last?.headers).get('authorization')).toBe('Bearer t2');
  });

  it('tries once more with a fresh token when Keycloak no longer accepts it', async () => {
    fetchMock
      .mockResolvedValueOnce(token('old'))
      .mockResolvedValueOnce(json(401))
      .mockResolvedValueOnce(token('new'))
      .mockResolvedValueOnce(json(201));

    await expect(client.createUser(user)).resolves.toBe('created');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('tells an existing address, a refused password and another refusal apart', async () => {
    fetchMock
      .mockResolvedValueOnce(token('t'))
      .mockResolvedValueOnce(json(409, { errorMessage: 'User exists with same email' }))
      .mockResolvedValueOnce(json(400, { errorMessage: 'invalidPasswordMinLengthMessage' }))
      .mockResolvedValueOnce(json(400, { field: 'email', errorMessage: 'invalidEmailMessage' }));

    await expect(client.createUser(user)).resolves.toBe('exists');
    await expect(client.createUser(user)).resolves.toBe('password-refused');
    await expect(client.createUser(user)).resolves.toBe('profile-refused');
  });

  it('answers 502 when the client credentials are refused or Keycloak is down', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { error: 'unauthorized_client' }));
    await expect(client.createUser(user)).rejects.toBeInstanceOf(BadGatewayException);

    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(client.createUser(user)).rejects.toBeInstanceOf(BadGatewayException);
  });
});
