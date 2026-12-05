import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { SignUpForm } from './sign-up-form';

describe('SignUpForm (#957)', () => {
  let fixture: ComponentFixture<SignUpForm>;
  let http: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const input = (name: string) => el().querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const fill = (name: string, value: string) => {
    input(name).value = value;
    input(name).dispatchEvent(new Event('input'));
  };
  const submit = async () => {
    el().querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  };
  const fillAll = () => {
    fill('firstName', 'Nora');
    fill('lastName', 'Neu');
    fill('email', ' neu@example.com ');
    fill('password', 'correct horse');
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [SignUpForm],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SignUpForm);
    fixture.componentRef.setInput('token', 'secret-token');
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('has a visible label above every field and a hint for the password', () => {
    for (const name of ['firstName', 'lastName', 'email', 'password']) {
      expect(el().querySelector(`label[for="${input(name).id}"]`)).not.toBeNull();
    }
    expect(input('password').type).toBe('password');
    expect(input('password').getAttribute('aria-describedby')).toBe('sign-up-password-hint');
  });

  it('sends nothing with an empty form, marks every field and moves the focus to the first', async () => {
    await submit();

    http.expectNone('/api/sign-up');
    for (const name of ['firstName', 'lastName', 'email', 'password']) {
      expect(input(name).getAttribute('aria-invalid')).toBe('true');
    }
    expect(document.activeElement).toBe(input('firstName'));
  });

  it('checks a field when it loses the focus and clears the error once it is right', async () => {
    fill('email', 'not-an-address');
    input('email').dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(el().querySelector('#sign-up-email-error')?.textContent).toContain('e-mail address');

    fill('email', 'neu@example.com');
    input('email').dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(el().querySelector('#sign-up-email-error')).toBeNull();
  });

  it('refuses a password shorter than 8 characters', async () => {
    fillAll();
    fill('password', 'short');
    await submit();

    http.expectNone('/api/sign-up');
    expect(input('password').getAttribute('aria-invalid')).toBe('true');
  });

  it('emits the address once the account exists', async () => {
    const created = vi.fn();
    fixture.componentInstance.created.subscribe(created);
    fillAll();
    await submit();

    const request = http.expectOne('/api/sign-up');
    expect(request.request.body.email).toBe('neu@example.com');
    request.flush({ email: 'neu@example.com' }, { status: 201, statusText: 'Created' });

    expect(created).toHaveBeenCalledWith('neu@example.com');
  });

  it('says "sign in instead" under the address when it has an account already', async () => {
    fillAll();
    await submit();
    http.expectOne('/api/sign-up').flush({}, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(el().querySelector('#sign-up-email-error')?.textContent).toContain('Sign in');
    expect(input('email').getAttribute('aria-invalid')).toBe('true');
  });

  it.each([
    [400, 'does not meet the rules'],
    [503, 'not available here'],
    [502, 'could not be created'],
  ])('explains a %i in an alert', async (status, text) => {
    fillAll();
    await submit();
    http.expectOne('/api/sign-up').flush({}, { status, statusText: 'x' });
    await fixture.whenStable();

    expect(el().querySelector('[role="alert"]')?.textContent).toContain(text);
    expect(el().querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  });

  it.each([
    [410, 'gone'],
    [404, 'unknown'],
  ])('hands a %i for the link to the page', async (status, reason) => {
    const deadEnd = vi.fn();
    fixture.componentInstance.deadEnd.subscribe(deadEnd);
    fillAll();
    await submit();
    http.expectOne('/api/sign-up').flush({}, { status, statusText: 'x' });

    expect(deadEnd).toHaveBeenCalledWith(reason);
  });
});
