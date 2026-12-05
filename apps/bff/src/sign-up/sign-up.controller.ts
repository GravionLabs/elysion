import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { BusinessBackendClient } from '../boards/business-backend.client.js';
import { KeycloakUsersClient, type NewUser } from './keycloak-users.client.js';

/** A link's token is 32 random bytes as base64url: 43 characters. Anything else cannot be one. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** One `@`, something on both sides, a dot in the domain, no white space: Keycloak checks the address again. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// oxlint-disable-next-line no-control-regex -- the point is to refuse control characters in a name
const CONTROL = /[\u0000-\u001f\u007f]/;
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;

export interface SignUpRequest extends NewUser {
  invitation: string;
}

/** The answer: the address to sign in with. */
export interface SignedUp {
  email: string;
}

/** Checks the body field by field and names every problem at once; the password is never echoed. */
export function signUpRequestFrom(body: unknown): SignUpRequest {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new BadRequestException('Send the sign-up as a JSON object.');
  }
  const { invitation, email, firstName, lastName, password } = body as Record<string, unknown>;
  if (typeof invitation !== 'string' || !TOKEN.test(invitation)) {
    throw new NotFoundException('This invitation link does not exist.');
  }
  const problems: string[] = [];
  const name = (value: unknown, label: string): string => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text === '' || text.length > MAX_NAME_LENGTH || CONTROL.test(text)) {
      problems.push(`${label} must be 1 to ${MAX_NAME_LENGTH} characters.`);
    }
    return text;
  };
  const first = name(firstName, 'The first name');
  const last = name(lastName, 'The last name');
  const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (address.length > MAX_EMAIL_LENGTH || !EMAIL.test(address)) {
    problems.push('The e-mail address is not valid.');
  }
  if (
    typeof password !== 'string' ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    problems.push(
      `The password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters long.`,
    );
  }
  if (problems.length > 0) {
    throw new BadRequestException(problems);
  }
  return {
    invitation,
    email: address,
    firstName: first,
    lastName: last,
    password: password as string,
  };
}

/**
 * Sign-up from an invitation link (#957, ADR 0035). Public: the person has no account yet, so there is no token; Traefik routes
 * `/api/sign-up` without `forwardAuth` and with a rate limit of its own. The realm keeps `registrationAllowed: false`: this is the
 * only way to an account, and only with a link that works. The business backend reserves one account of the link first (`404`
 * an unknown link, `410` one that expired, was revoked, is used up or has made as many accounts as it allows); only then is the
 * person created at Keycloak, and the reservation is given back when Keycloak refused. The link is not used here: the person
 * follows it after signing in, as anybody does. The token and the password travel in the body, never in a URL or a log.
 */
@Public()
@Controller('api/sign-up')
export class SignUpController {
  private readonly logger = new Logger(SignUpController.name);

  constructor(
    private readonly backend: BusinessBackendClient,
    private readonly keycloak: KeycloakUsersClient,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async signUp(@Body() body: unknown): Promise<SignedUp> {
    const request = signUpRequestFrom(body);
    if (!this.keycloak.enabled) {
      throw new ServiceUnavailableException(
        'Creating an account is not available here. Ask the person who sent the link for an account.',
      );
    }
    await this.backend.reserveSignUp(request.invitation);
    let result: Awaited<ReturnType<KeycloakUsersClient['createUser']>>;
    try {
      result = await this.keycloak.createUser(request);
    } catch (error) {
      await this.#release(request.invitation);
      throw error;
    }
    if (result === 'created') {
      this.logger.log('An account was created from an invitation link', 'SignUp');
      return { email: request.email };
    }
    await this.#release(request.invitation);
    if (result === 'exists') {
      // Also how a deactivated person (#668) or one disabled at Keycloak stays out: the address has its account already.
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'There is an account with this e-mail address already. Sign in instead.',
        code: 'account-exists',
      });
    }
    throw new BadRequestException(
      result === 'password-refused'
        ? 'The password does not meet the rules of this site. Choose a longer or stronger one.'
        : 'The name or the e-mail address was not accepted. Check them and try again.',
    );
  }

  /** Best effort: a reservation that cannot be given back only lowers how many accounts the link can still make. */
  async #release(invitation: string): Promise<void> {
    try {
      await this.backend.releaseSignUp(invitation);
    } catch {
      this.logger.warn('The reservation of a sign-up could not be given back', 'SignUp');
    }
  }
}
