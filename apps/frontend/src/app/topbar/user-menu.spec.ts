import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Account } from '../auth/account';
import { LanguageService } from '../shared/language';
import { SHELL_PARTS } from '../shared/shell-parts';
import { ThemeService } from '../theme/theme.service';
import { UserMenu } from './user-menu';

describe('UserMenu', () => {
  let fixture: ComponentFixture<UserMenu>;
  const el = () => fixture.nativeElement as HTMLElement;
  const button = () => el().querySelector('.user-button') as HTMLButtonElement;
  const menu = () => el().querySelector('[role="menu"]');
  let logouts: number;
  const use = vi.fn();

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [UserMenu],
      providers: [
        provideRouter([
          { path: 'admin', children: [] },
          { path: 'settings/tokens', children: [] },
        ]),
        { provide: LanguageService, useValue: { current: 'en', use } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(UserMenu);
    fixture.componentRef.setInput('user', {
      id: 'kc-1',
      name: 'ada lovelace',
      email: 'ada@example.com',
      color: '#14b8a6',
    });
    logouts = 0;
    fixture.componentInstance.logoutRequested.subscribe(() => (logouts += 1));
    await fixture.whenStable();
  });

  it("shows the name and an avatar with the initials in the user's color", () => {
    expect(el().querySelector('.user-name')?.textContent).toContain('ada lovelace');
    const avatar = el().querySelector('.user-avatar') as HTMLElement;
    expect(avatar.textContent?.trim()).toBe('AL');
    expect(avatar.style.backgroundColor).toBe('rgb(20, 184, 166)');
  });

  it('is closed at first and opens with the button, showing the email and Log out', async () => {
    expect(menu()).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');

    button().click();
    await fixture.whenStable();

    expect(menu()).toBeTruthy();
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(menu()?.textContent).toContain('ada@example.com');
    expect(menu()?.textContent).toContain('Log out');
  });

  it('asks to log out and closes', async () => {
    button().click();
    await fixture.whenStable();

    (
      [...el().querySelectorAll('[role="menuitem"]')].find(
        (item) => item.textContent?.trim() === 'Log out',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();

    expect(logouts).toBe(1);
    expect(menu()).toBeNull();
  });

  it('closes on Escape and on a click outside, not on a click inside', async () => {
    button().click();
    await fixture.whenStable();
    menu()!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    expect(menu()).toBeTruthy();

    document.body.click();
    await fixture.whenStable();
    expect(menu()).toBeNull();

    button().click();
    await fixture.whenStable();
    el().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(menu()).toBeNull();
  });

  it('leaves out the email line when there is none', async () => {
    fixture.componentRef.setInput('user', {
      id: 'kc-1',
      name: 'ada',
      email: null,
      color: '#14b8a6',
    });
    button().click();
    await fixture.whenStable();

    expect(el().querySelector('.menu-email')).toBeNull();
  });

  it('uses a question mark when the name has no letters to take', async () => {
    fixture.componentRef.setInput('user', {
      id: 'kc-1',
      name: '  ',
      email: null,
      color: '#14b8a6',
    });
    await fixture.whenStable();

    expect(el().querySelector('.user-avatar')?.textContent?.trim()).toBe('?');
  });

  /** The radio items of the group with this accessible name. */
  const groupItems = (label: string) => {
    const group = [...el().querySelectorAll('[role="group"]')].find(
      (candidate) =>
        el()
          .querySelector(`#${candidate.getAttribute('aria-labelledby')}`)
          ?.textContent?.trim() === label,
    );
    return [...group!.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
  };
  const checked = (items: HTMLButtonElement[]) =>
    items.map((item) => item.getAttribute('aria-checked'));

  it('offers Light, Dark and System as the group Theme, with System marked without a choice', async () => {
    button().click();
    await fixture.whenStable();

    const items = groupItems('Theme');
    expect(items.map((item) => item.textContent?.trim())).toEqual(['Light', 'Dark', 'System']);
    expect(checked(items)).toEqual(['false', 'false', 'true']);
  });

  it('applies the clicked theme, marks it and keeps the menu open; System forgets it', async () => {
    const theme = TestBed.inject(ThemeService);
    button().click();
    await fixture.whenStable();
    const items = groupItems('Theme');

    items[1].click();
    await fixture.whenStable();
    expect(theme.choice()).toBe('dark');
    expect(checked(items)).toEqual(['false', 'true', 'false']);

    items[2].click();
    await fixture.whenStable();
    expect(theme.choice()).toBe('system');
    expect(localStorage.getItem('elysion.theme')).toBeNull();
    expect(checked(items)).toEqual(['false', 'false', 'true']);
  });

  it('offers the languages, marks the one in use and switches to the other', async () => {
    button().click();
    await fixture.whenStable();

    const items = groupItems('Language');
    expect(items.map((item) => item.textContent?.trim())).toEqual(['English', 'Deutsch']);
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual(['true', 'false']);

    items[1].click();
    expect(use).toHaveBeenCalledWith('de');
  });

  it('offers the access tokens to everybody, and closes the menu when followed (#851)', async () => {
    TestBed.inject(Account).isAdministrator.set(false);
    button().click();
    await fixture.whenStable();

    const entry = el().querySelector('a[href="/settings/tokens"]') as HTMLAnchorElement;
    expect(entry.textContent?.trim()).toBe('Access tokens');
    expect(entry.getAttribute('role')).toBe('menuitem');

    entry.click();
    await fixture.whenStable();
    expect(menu()).toBeNull();
  });

  it.each([
    { off: 'accessTokens', left: ['Log out'] },
    { off: 'logout', left: ['Access tokens'] },
  ])('leaves out what the shell parts switch off ($off)', async ({ off, left }) => {
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: SHELL_PARTS,
          useValue: { accessTokens: true, logout: true, webhooks: true, [off]: false },
        },
      ],
    });
    const other = TestBed.createComponent(UserMenu);
    other.componentRef.setInput('user', { id: 'u', name: 'ada', email: null, color: '#14b8a6' });
    await other.whenStable();
    const host = other.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('.user-button')!.click();
    await other.whenStable();

    const items = [...host.querySelectorAll('[role="menuitem"]')];
    expect(items.map((item) => item.textContent?.trim())).toEqual(left);
  });

  describe('the way to the administration (ADR 0027)', () => {
    const entry = () => el().querySelector('a[href="/admin"]');

    it('is offered to an administrator, and closes the menu when followed', async () => {
      TestBed.inject(Account).isAdministrator.set(true);
      button().click();
      await fixture.whenStable();

      expect(entry()?.textContent?.trim()).toBe('Administration');
      expect(entry()?.getAttribute('role')).toBe('menuitem');

      (entry() as HTMLAnchorElement).click();
      await fixture.whenStable();
      expect(menu()).toBeNull();
    });

    it.each([false, null])('is not offered when the person is not one (%s)', async (flag) => {
      TestBed.inject(Account).isAdministrator.set(flag);
      button().click();
      await fixture.whenStable();

      expect(entry()).toBeNull();
    });
  });
});
