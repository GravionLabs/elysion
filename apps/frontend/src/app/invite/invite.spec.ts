import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { Router, provideRouter } from '@angular/router';
import { provideFakeSession } from '../auth/testing';
import { Invite } from './invite';

describe('Invite, signed in', () => {
  let fixture: ComponentFixture<Invite>;
  let http: HttpTestingController;
  let router: Router;
  let location: Location;
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [Invite],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideFakeSession(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    vi.spyOn(location, 'replaceState');
    fixture = TestBed.createComponent(Invite);
    fixture.componentRef.setInput('token', 'secret-token');
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('uses the link, takes the token out of the address and opens the board', async () => {
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    expect(location.replaceState).toHaveBeenCalledWith('/invite');
    expect(el().textContent).toContain('Joining');

    const request = http.expectOne('/api/invitations/secret-token/accept');
    expect(request.request.method).toBe('POST');
    request.flush({ kind: 'board', id: 'b1', role: 'Viewer' });

    expect(navigate).toHaveBeenCalledWith('/board/b1', { replaceUrl: true });
  });

  it('opens a room for a room link', async () => {
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    http
      .expectOne('/api/invitations/secret-token/accept')
      .flush({ kind: 'room', id: 'r1', role: 'Editor' });

    expect(navigate).toHaveBeenCalledWith('/rooms/r1', { replaceUrl: true });
  });

  it.each([
    [410, 'does not work any more'],
    [404, 'is not valid'],
    [500, 'could not be used'],
  ])('says so for a %i, with a way back to the boards', async (status, text) => {
    http
      .expectOne('/api/invitations/secret-token/accept')
      .flush({ title: 'x' }, { status, statusText: 'x' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el().querySelector('h1')?.textContent).toContain(text);
    expect(el().querySelector('[role="alert"]')).not.toBeNull();
    expect(el().querySelector('a')?.getAttribute('href')).toBe('/');
  });

  it('uses the link once, however often the input is set', async () => {
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    fixture.componentRef.setInput('token', 'other');
    await fixture.whenStable();

    http
      .expectOne('/api/invitations/secret-token/accept')
      .flush({ kind: 'board', id: 'b', role: 'Viewer' });
    http.expectNone('/api/invitations/other/accept');
  });
});

describe('Invite, not signed in (#957)', () => {
  let fixture: ComponentFixture<Invite>;
  let http: HttpTestingController;
  let router: Router;
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el().querySelectorAll<HTMLElement>('button, a')].find((b) => b.textContent?.includes(text));

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [Invite],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideFakeSession(null),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(Invite);
    fixture.componentRef.setInput('token', 'secret-token');
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('does not use the link, and offers to sign in or to create an account', () => {
    http.expectNone('/api/invitations/secret-token/accept');
    expect(el().querySelector('h1')?.textContent).toContain('invited');
    expect(button('Sign in')?.getAttribute('href')).toBe('/invite/secret-token/sign-in');
    expect(button('Create an account')).toBeDefined();
  });

  it('shows the form, and after the account is made signs in with its address as the hint', async () => {
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    button('Create an account')!.click();
    await fixture.whenStable();

    const form = el().querySelector('form')!;
    const fill = (name: string, value: string) => {
      const input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    fill('firstName', 'Nora');
    fill('lastName', 'Neu');
    fill('email', 'neu@example.com');
    fill('password', 'correct horse');
    form.dispatchEvent(new Event('submit'));

    const request = http.expectOne('/api/sign-up');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      invitation: 'secret-token',
      firstName: 'Nora',
      lastName: 'Neu',
      email: 'neu@example.com',
      password: 'correct horse',
    });
    request.flush({ email: 'neu@example.com' }, { status: 201, statusText: 'Created' });

    expect(navigate).toHaveBeenCalledWith('/invite/secret-token/sign-in?email=neu%40example.com');
  });

  it('says so when the link does not work any more', async () => {
    button('Create an account')!.click();
    await fixture.whenStable();
    const form = el().querySelector('form')!;
    for (const [name, value] of [
      ['firstName', 'Nora'],
      ['lastName', 'Neu'],
      ['email', 'neu@example.com'],
      ['password', 'correct horse'],
    ]) {
      const input = form.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    form.dispatchEvent(new Event('submit'));
    http.expectOne('/api/sign-up').flush({}, { status: 410, statusText: 'Gone' });
    await fixture.whenStable();

    expect(el().querySelector('h1')?.textContent).toContain('does not work any more');
  });
});
