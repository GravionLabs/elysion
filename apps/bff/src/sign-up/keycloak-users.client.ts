import { BadGatewayException, Injectable } from '@nestjs/common';
import { AppConfigService } from '../config/config.module.js';

/** A person to create, already checked by the caller. */
export interface NewUser {
  /** Lower case; also the username. */
  email: string;
  firstName: string;
  lastName: string;
  password: string;
}

/** What Keycloak made of it: the account exists now, the address has one already, or a field was refused (the password policy). */
export type CreateUserResult = 'created' | 'exists' | 'password-refused' | 'profile-refused';

const TIMEOUT_MS = 10_000;
/** A service-account token is taken again this long before it expires. */
const RENEW_BEFORE_MS = 30_000;

interface ServiceToken {
  value: string;
  expiresAt: number;
}

/**
 * Creates people at Keycloak (ADR 0035): the service account of the BFF's confidential client (`elysion-bff`, role
 * `realm-management`/`manage-users`) calls `POST /admin/realms/<realm>/users`, and nothing else. Whether the person may have an
 * account (a valid invitation link) is decided before, by the caller. The password goes to Keycloak and nowhere else: it is never
 * logged, and Keycloak's password policy applies to it.
 */
@Injectable()
export class KeycloakUsersClient {
  readonly #base: URL | undefined;
  readonly #realm: string;
  readonly #clientId: string;
  readonly #secret: string | undefined;
  #token: ServiceToken | undefined;

  constructor(config: AppConfigService) {
    const url = config.get('KEYCLOAK_URL');
    this.#base = url === undefined ? undefined : new URL(url.endsWith('/') ? url : `${url}/`);
    this.#realm = config.get('KEYCLOAK_REALM');
    this.#clientId = config.get('KEYCLOAK_CLIENT_ID');
    this.#secret = config.get('KEYCLOAK_CLIENT_SECRET');
  }

  /** Sign-up is on when the BFF has the address of Keycloak and the secret of its client. */
  get enabled(): boolean {
    return this.#base !== undefined && this.#secret !== undefined;
  }

  async createUser(user: NewUser, now: () => number = Date.now): Promise<CreateUserResult> {
    const first = await this.#post(user, await this.#serviceToken(now));
    // A token that Keycloak no longer accepts (a restart, a revoked session): once more with a fresh one.
    const response =
      first.status === 401 ? await this.#post(user, await this.#serviceToken(now, true)) : first;
    if (response.status === 201) return 'created';
    if (response.status === 409) return 'exists';
    if (response.status === 400) {
      return /password/i.test(await errorOf(response)) ? 'password-refused' : 'profile-refused';
    }
    throw new BadGatewayException(`Keycloak answered ${response.status} to creating the account.`);
  }

  #post(user: NewUser, token: string): Promise<Response> {
    return this.#fetch(`admin/realms/${encodeURIComponent(this.#realm)}/users`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        username: user.email,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        enabled: true,
        // Verification follows the realm: with `verifyEmail` on, Keycloak asks for it at the first login.
        emailVerified: false,
        credentials: [{ type: 'password', value: user.password, temporary: false }],
      }),
    });
  }

  async #serviceToken(now: () => number, renew = false): Promise<string> {
    if (!renew && this.#token !== undefined && this.#token.expiresAt - RENEW_BEFORE_MS > now()) {
      return this.#token.value;
    }
    this.#token = undefined;
    const response = await this.#fetch(
      `realms/${encodeURIComponent(this.#realm)}/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.#clientId,
          client_secret: this.#secret ?? '',
        }).toString(),
      },
    );
    if (!response.ok) {
      throw new BadGatewayException(
        `Keycloak answered ${response.status} to the BFF's client credentials.`,
      );
    }
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== 'string') {
      throw new BadGatewayException('Keycloak answered without an access token.');
    }
    const seconds = typeof body.expires_in === 'number' ? body.expires_in : 60;
    this.#token = { value: body.access_token, expiresAt: now() + seconds * 1000 };
    return this.#token.value;
  }

  async #fetch(path: string, init: RequestInit): Promise<Response> {
    if (this.#base === undefined) {
      throw new BadGatewayException('Keycloak is not configured.');
    }
    try {
      return await fetch(new URL(path, this.#base), {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new BadGatewayException('Keycloak is not reachable.');
    }
  }
}

/** Keycloak's reason for a `400`: `errorMessage` (a message key such as `invalidPasswordMinLengthMessage`) or `error`. */
async function errorOf(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { errorMessage?: unknown; error?: unknown };
    const message = body.errorMessage ?? body.error;
    return typeof message === 'string' ? message : '';
  } catch {
    return '';
  }
}
