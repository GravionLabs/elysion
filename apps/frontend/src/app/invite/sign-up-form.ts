import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { InvitationsApi } from '../share/invitations-api';

/** The fields of the form, in the order they are shown (the first with an error gets the focus). */
export type SignUpField = 'firstName' | 'lastName' | 'email' | 'password';
const FIELDS: readonly SignUpField[] = ['firstName', 'lastName', 'email', 'password'];

/** The same minimum as the BFF's; Keycloak's password policy may ask for more. */
export const MIN_PASSWORD_LENGTH = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What the form tells the page when it cannot go on: the link does not work (`gone`) or does not exist (`unknown`). */
export type SignUpDeadEnd = 'gone' | 'unknown';

/**
 * Creating an account from an invitation link (#957, ADR 0035): first and last name, e-mail address and password. The BFF checks the
 * link and creates the person at Keycloak; then the page sends the person to sign in. Each field is checked when it loses the focus
 * and on submit; an invalid submit moves the focus to the first error. The password is never kept beyond the request.
 */
@Component({
  selector: 'app-sign-up-form',
  // The page's stylesheet: the fields and buttons are the page's (styles are scoped to a component).
  styleUrl: './invite.scss',
  templateUrl: './sign-up-form.html',
})
export class SignUpForm {
  readonly #api = inject(InvitationsApi);

  /** The link's token. */
  readonly token = input.required<string>();
  /** The account exists: the address to sign in with. */
  readonly created = output<string>();
  /** The link does not work, so there is nothing to sign up for. */
  readonly deadEnd = output<SignUpDeadEnd>();

  protected readonly minPasswordLength = MIN_PASSWORD_LENGTH;
  protected readonly values = signal<Record<SignUpField, string>>({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
  });
  protected readonly errors = signal<Partial<Record<SignUpField, true>>>({});
  /** An address that has an account already: the error under the field says "sign in instead". */
  protected readonly emailTaken = signal(false);
  /** A refusal that belongs to no single field (the password policy of the realm, sign-up being off, a failure). */
  protected readonly formError = signal<'refused' | 'unavailable' | 'failed' | null>(null);
  protected readonly saving = signal(false);
  private readonly inputs = viewChildren<ElementRef<HTMLInputElement>>('field');

  protected update(field: SignUpField, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.values.update((values) => ({ ...values, [field]: value }));
    if (field === 'email') this.emailTaken.set(false);
  }

  /** Checked when the field loses the focus: an error appears, or goes once the value is right. */
  protected check(field: SignUpField): void {
    const wrong = !this.#valid(field);
    this.errors.update((errors) => {
      const next = { ...errors };
      if (wrong) next[field] = true;
      else delete next[field];
      return next;
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const wrong = FIELDS.filter((field) => !this.#valid(field));
    this.errors.set(Object.fromEntries(wrong.map((field) => [field, true])));
    this.formError.set(null);
    if (wrong.length > 0) {
      this.#focus(wrong[0]);
      return;
    }
    const { firstName, lastName, email, password } = this.values();
    this.saving.set(true);
    this.#api
      .signUp({
        invitation: this.token(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        password,
      })
      .subscribe({
        next: ({ email: address }) => {
          this.values.update((values) => ({ ...values, password: '' }));
          this.created.emit(address);
        },
        error: (error: unknown) => this.#failed(error),
      });
  }

  #failed(error: unknown): void {
    this.saving.set(false);
    const status = error instanceof HttpErrorResponse ? error.status : 0;
    if (status === 410 || status === 404) {
      this.deadEnd.emit(status === 410 ? 'gone' : 'unknown');
    } else if (status === 409) {
      this.emailTaken.set(true);
      this.#focus('email');
    } else if (status === 400) {
      this.formError.set('refused');
    } else {
      this.formError.set(status === 503 ? 'unavailable' : 'failed');
    }
  }

  #valid(field: SignUpField): boolean {
    const value = this.values()[field];
    switch (field) {
      case 'email':
        return EMAIL.test(value.trim());
      case 'password':
        return value.length >= MIN_PASSWORD_LENGTH && value.length <= 128;
      default:
        return value.trim() !== '' && value.trim().length <= 100;
    }
  }

  #focus(field: SignUpField): void {
    this.inputs()
      .find((element) => element.nativeElement.name === field)
      ?.nativeElement.focus();
  }
}
