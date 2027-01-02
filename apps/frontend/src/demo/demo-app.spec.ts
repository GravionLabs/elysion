import { HashLocationStrategy, LocationStrategy, registerLocaleData } from '@angular/common';
import localeDe from '@angular/common/locales/de';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { LOCALE_ID } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { SessionService } from '../app/auth/session.service';
import { CanvasElementLoader } from '../app/board/canvas-element-loader';
import { SHELL_PARTS } from '../app/shared/shell-parts';
import { firstVisit } from './backend/seed';
import { MemoryDocuments } from './backend/testing';
import { DemoApp, LOAD_AGAIN, START_AGAIN } from './demo-app';
import { DEMO_DOCUMENTS, DEMO_STORE, demoBackend } from './demo-backend';
import { demoRoutes } from './demo-routes';
import { DemoSession } from './demo-session';
import { MemoryStore } from './store/memory-store';

describe('DemoApp', () => {
  let fixture: ComponentFixture<DemoApp>;
  let store: MemoryStore;
  let documents: MemoryDocuments;
  const startAgain = vi.fn();
  const loadAgain = vi.fn();
  const el = () => fixture.nativeElement as HTMLElement;
  const button = (label: string, within = '.demo-bar') =>
    [...el().querySelectorAll<HTMLButtonElement>(`${within} button`)].find(
      (candidate) => candidate.textContent?.trim() === label,
    )!;
  const press = async (target: HTMLElement) => {
    target.click();
    await fixture.whenStable();
  };
  const boardNames = () =>
    [...el().querySelectorAll('.boards .board-name')].map((name) => name.textContent?.trim());

  async function open(address: string, locale = 'en'): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([demoBackend])),
        provideRouter(demoRoutes, withComponentInputBinding()),
        { provide: LocationStrategy, useClass: HashLocationStrategy },
        { provide: LOCALE_ID, useValue: locale },
        { provide: DEMO_STORE, useValue: store },
        { provide: DEMO_DOCUMENTS, useValue: documents },
        { provide: SessionService, useClass: DemoSession },
        { provide: SHELL_PARTS, useValue: { accessTokens: false, logout: false, webhooks: false } },
        { provide: CanvasElementLoader, useValue: { load: () => Promise.resolve() } },
        { provide: START_AGAIN, useValue: startAgain },
        { provide: LOAD_AGAIN, useValue: loadAgain },
      ],
    });
    fixture = TestBed.createComponent(DemoApp);
    document.body.append(fixture.nativeElement as HTMLElement);
    await TestBed.inject(Router).navigateByUrl(address);
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(boardNames().length).toBeGreaterThan(0);
    });
  }

  beforeEach(() => {
    localStorage.clear();
    startAgain.mockReset();
    loadAgain.mockReset();
    documents = new MemoryDocuments();
    store = new MemoryStore(() => firstVisit(new Date()));
  });
  afterEach(() => localStorage.clear());

  it('shows the example boards to the person who is signed in from the start', async () => {
    await open('/');

    expect(boardNames()).toEqual([
      'Welcome to Elysion',
      'Sailboat retrospective',
      'Sprint planning',
      'Story mapping',
    ]);
    expect(el().querySelector('.user-name')?.textContent).toContain('Alex Example');
  });

  it.each(['/settings/tokens', '/admin', '/admin/users', '/deactivated'])(
    'leads from %s to the board list',
    async (address) => {
      await open(address);

      expect(TestBed.inject(Router).url).toBe('/');
    },
  );

  it('says that this is a demo and links to the documentation and the repository', async () => {
    await open('/');

    const bar = el().querySelector('.demo-bar')!;
    expect(bar.textContent).toContain('This is a demo. Everything stays in this browser.');
    expect([...bar.querySelectorAll('a')].map((link) => link.href)).toEqual([
      'https://gravionlabs.github.io/elysion/',
      'https://github.com/GravionLabs/elysion',
    ]);
  });

  it('speaks German in the German copy', async () => {
    registerLocaleData(localeDe);
    await open('/', 'de');

    expect(el().querySelector('.demo-bar')?.textContent).toContain(
      'Das ist eine Demo. Alles bleibt in diesem Browser.',
    );
    expect(button('Demo zurücksetzen')).toBeTruthy();
  });

  it('loads again when the board it shows was removed in another tab', async () => {
    await open('/');

    window.dispatchEvent(new CustomEvent('elysion-local-board-reset'));

    expect(loadAgain).toHaveBeenCalledOnce();
  });

  it('has the canvas ask for the voting again when the visitor comes back to the tab', async () => {
    await open('/');
    const canvas = Object.assign(document.createElement('elysion-canvas'), {
      refreshVoting: vi.fn().mockResolvedValue(undefined),
    });
    el().append(canvas);

    window.dispatchEvent(new Event('focus'));

    expect(canvas.refreshVoting).toHaveBeenCalledOnce();
  });

  describe('Reset demo', () => {
    const question = () => el().querySelector('[role="alertdialog"]');
    const stored = () => store.transaction('read', ({ boards }) => boards.length);

    beforeEach(async () => {
      await open('/');
      await store.transaction('write', ({ boards }) => void boards.pop());
    });

    it('asks first, and Cancel or Escape changes nothing', async () => {
      await press(button('Reset demo'));
      expect(question()?.textContent).toContain('This cannot be undone.');
      await press(button('Cancel'));
      expect(question()).toBeNull();
      expect(document.activeElement).toBe(button('Reset demo'));

      await press(button('Reset demo'));
      question()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await fixture.whenStable();
      expect(question()).toBeNull();

      expect(await stored()).toBe(3);
      expect(startAgain).not.toHaveBeenCalled();
    });

    it('brings back the first visit when it is confirmed', async () => {
      localStorage.setItem('elysion.theme', 'dark');
      await press(button('Reset demo'));
      await press(button('Reset demo', '.confirm'));

      await vi.waitFor(() => expect(startAgain).toHaveBeenCalledOnce());
      expect(await stored()).toBe(4);
      expect(localStorage.getItem('elysion.theme')).toBeNull();
    });

    it('opens the board list, and not its removed board again', async () => {
      // As the socket of this page does when its document is removed.
      vi.spyOn(documents, 'remove').mockImplementation(async () => {
        window.dispatchEvent(new CustomEvent('elysion-local-board-reset'));
      });
      await press(button('Reset demo'));
      await press(button('Reset demo', '.confirm'));

      await vi.waitFor(() => expect(startAgain).toHaveBeenCalledOnce());
      expect(documents.remove).toHaveBeenCalled();
      expect(loadAgain).not.toHaveBeenCalled();
    });

    it('says so when it fails, and can be tried again', async () => {
      vi.spyOn(store, 'clear').mockRejectedValueOnce(new Error('no'));
      await press(button('Reset demo'));
      await press(button('Reset demo', '.confirm'));
      await vi.waitFor(() =>
        expect(question()?.querySelector('[role="alert"]')?.textContent).toContain(
          'could not be reset',
        ),
      );
      expect(startAgain).not.toHaveBeenCalled();

      await press(button('Reset demo', '.confirm'));
      await vi.waitFor(() => expect(startAgain).toHaveBeenCalledOnce());
    });
  });
});
