import type { BoardVotingApi, CanvasElement } from './canvas-element';
import { DOCUMENT, Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { DeferBlockState, TestBed } from '@angular/core/testing';
import { By, Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { TopBar } from '../topbar/top-bar';
import { ShareDialog } from '../share/share-dialog';
import type { FakeSession } from '../auth/testing';
import { FAKE_USER, provideFakeSession } from '../auth/testing';
import { SessionService } from '../auth/session.service';
import { ThemeService } from '../theme/theme.service';
import { DEFAULT_EXPORT_SETTINGS, toCanvasOptions } from '../topbar/export-settings';
import { ThumbnailUploader } from './thumbnail-uploader';
import { SampleBoard } from '../board-list/sample-board';
import { Board } from './board';
import { BOARD_WEB_SOCKET } from './board-web-socket';
import { CanvasElementLoader } from './canvas-element-loader';
import { PartLoading } from '../parts/part-loading';

describe('Board', () => {
  let component: Board;
  let fixture: ComponentFixture<Board>;
  let loader: { load: ReturnType<typeof vi.fn> };
  let http: HttpTestingController;

  beforeEach(async () => {
    localStorage.clear();
    loader = { load: vi.fn().mockResolvedValue(undefined) };

    await TestBed.configureTestingModule({
      imports: [Board],
      providers: [
        { provide: CanvasElementLoader, useValue: loader },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideFakeSession(),
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Board);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('the class the canvas connects with', () => {
    const socketOf = (of: ComponentFixture<Board>) =>
      (of.nativeElement.querySelector('elysion-canvas') as CanvasElement).webSocketImpl;

    it('is none by default, so the canvas connects to the realtime service', () => {
      expect(socketOf(fixture)).toBeUndefined();
    });

    it('is the one of the token', async () => {
      class OtherSocket extends WebSocket {}
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: CanvasElementLoader, useValue: loader },
          { provide: BOARD_WEB_SOCKET, useValue: OtherSocket },
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          provideFakeSession(),
        ],
      });
      fixture = TestBed.createComponent(Board);
      await fixture.whenStable();

      expect(socketOf(fixture)).toBe(OtherSocket);
    });
  });

  it('loads the canvas element script once', () => {
    expect(loader.load).toHaveBeenCalledOnce();
    expect(loader.load).toHaveBeenCalledWith(expect.stringContaining('elysion-canvas'));
  });

  describe('a part that cannot be loaded (#1241)', () => {
    const failed = () => TestBed.inject(PartLoading).failed();

    it('is reported for the canvas script, instead of an empty board without a word', async () => {
      loader.load.mockRejectedValue(new Error('gone'));
      const other = TestBed.createComponent(Board);
      await other.whenStable();

      expect(failed()).toBe(true);
      expect(other.componentInstance.status()).toBe('error');
    });

    it("is reported when the canvas says `partfailed`, and not for the canvas's other errors", () => {
      const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');

      el.dispatchEvent(new CustomEvent('error', { detail: { message: 'no connection' } }));
      expect(failed()).toBe(false);

      el.dispatchEvent(new CustomEvent('partfailed', { detail: {} }));
      expect(failed()).toBe(true);
    });

    it('is reported when the Share dialog cannot be loaded', async () => {
      expect(failed()).toBe(false);

      await (await fixture.getDeferBlocks()).at(-1)?.render(DeferBlockState.Error);

      expect(failed()).toBe(true);
    });

    it('is reported when the introduction cannot be loaded', async () => {
      await (await fixture.getDeferBlocks())[0]?.render(DeferBlockState.Error);

      expect(failed()).toBe(true);
    });
  });

  it('renders an elysion-canvas element with the board id attribute', () => {
    fixture.componentRef.setInput('boardId', 'board-42');
    fixture.detectChanges();

    const el = fixture.nativeElement.querySelector('elysion-canvas');
    expect(el).toBeTruthy();
    expect(el.getAttribute('board-id')).toBe('board-42');
  });

  it('renders an elysion-canvas element with the yjs server url attribute when set', () => {
    fixture.componentRef.setInput('yjsServerUrl', 'ws://localhost:3000/yjs');
    fixture.detectChanges();

    const el = fixture.nativeElement.querySelector('elysion-canvas');
    expect(el.getAttribute('yjs-server-url')).toBe('ws://localhost:3000/yjs');
  });

  it('passes the app theme to the canvas element and follows a change', () => {
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas');
    const theme = TestBed.inject(ThemeService);

    theme.set('light');
    fixture.detectChanges();
    expect(canvas().getAttribute('theme')).toBe('light');

    theme.set('dark');
    fixture.detectChanges();
    expect(canvas().getAttribute('theme')).toBe('dark');
  });

  /** The Import, Library, Export and Templates controls are in the board menu (#951). */
  const openBoardMenu = () => {
    (
      fixture.nativeElement.querySelector('app-board-menu > .menu-button') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
  };

  it('adopts a theme the user switched inside the canvas as the explicit choice', () => {
    const theme = TestBed.inject(ThemeService);
    theme.set('light');

    const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');
    el.dispatchEvent(new CustomEvent('themechange', { detail: { theme: 'dark' } }));
    fixture.detectChanges();

    expect(theme.theme()).toBe('dark');
    expect(localStorage.getItem('elysion.theme')).toBe('dark');
  });

  it('shows the sync status the canvas reports', () => {
    const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');
    const chip = () => fixture.nativeElement.querySelector('[role="status"]').textContent;

    expect(chip()).toContain('Connecting');

    el.dispatchEvent(new CustomEvent('status', { detail: { status: 'connected' } }));
    fixture.detectChanges();
    expect(chip()).toContain('Connected');

    el.dispatchEvent(new CustomEvent('status', { detail: { status: 'disconnected' } }));
    fixture.detectChanges();
    expect(chip()).toContain('Offline');
  });

  describe('an outage (#735)', () => {
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;
    const offline = (detail: object) =>
      canvas().dispatchEvent(new CustomEvent('offline', { detail }));
    const region = () => fixture.nativeElement.querySelector('app-offline-bar') as HTMLElement;
    const text = () => region().textContent?.replace(/\s+/g, ' ').trim() ?? '';

    it('shows the bar and Offline in the top bar, then how many changes were sent', async () => {
      canvas().dispatchEvent(new CustomEvent('status', { detail: { status: 'connected' } }));
      offline({ offline: true, since: Date.now() - 20_000, pending: 2, sent: 0 });
      canvas().dispatchEvent(new CustomEvent('status', { detail: { status: 'connecting' } }));
      await fixture.whenStable();

      expect(text()).toContain('Working offline');
      expect(text()).toContain('2 changes waiting.');
      expect(fixture.nativeElement.querySelector('.status').textContent).toContain('Offline');

      offline({ offline: false, since: null, pending: 0, sent: 2 });
      canvas().dispatchEvent(new CustomEvent('status', { detail: { status: 'connected' } }));
      await fixture.whenStable();

      expect(text()).toBe('Back online, 2 changes sent.');
      expect(fixture.nativeElement.querySelector('.status').textContent).toContain('Connected');
    });

    /** Whether the browser would ask before the tab is closed. */
    const asks = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('asks before the tab is closed only while changes are unsent and not stored on the device', async () => {
      const since = Date.now() - 20_000;
      expect(asks()).toBe(false);

      offline({ offline: true, since, pending: 0, stored: false, sent: 0 });
      expect(asks()).toBe(false);

      offline({ offline: true, since, pending: 1, stored: false, sent: 0 });
      expect(asks()).toBe(true);

      offline({ offline: true, since, pending: 1, stored: true, sent: 0 });
      expect(asks()).toBe(false);

      offline({ offline: true, since, pending: 2, stored: false, sent: 0 });
      offline({ offline: false, since: null, pending: 0, stored: false, sent: 2 });
      expect(asks()).toBe(false);
    });

    it('says whether the changes are stored on the device, as the canvas reports it', async () => {
      const since = Date.now() - 20_000;
      offline({ offline: true, since, pending: 1, stored: false, sent: 0 });
      await fixture.whenStable();
      expect(text()).toContain('kept only while this tab stays open');

      offline({ offline: true, since, pending: 1, stored: true, sent: 0 });
      await fixture.whenStable();
      expect(text()).toContain('saved on this device');
    });

    it('says nothing when the connection was back after a blink with nothing to send', async () => {
      offline({ offline: true, since: Date.now() - 1000, pending: 0, sent: 0 });
      offline({ offline: false, since: null, pending: 0, sent: 0 });
      await fixture.whenStable();

      expect(text()).toBe('');
    });

    it('downloads a copy of the board as an .excalidraw file when asked', async () => {
      const exportBoard = vi.fn().mockResolvedValue(new Blob(['x']));
      Object.assign(canvas(), { exportBoard });
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      offline({ offline: true, since: Date.now() - 6 * 60_000, pending: 1, sent: 0 });
      await fixture.whenStable();

      (region().querySelector('button') as HTMLButtonElement).click();
      await fixture.whenStable();

      expect(exportBoard).toHaveBeenCalledWith('excalidraw', expect.anything());
      click.mockRestore();
    });
  });

  describe('a tab that is too old (ADR 0037)', () => {
    const emit = (name: string, detail: object = {}) =>
      (fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement).dispatchEvent(
        new CustomEvent(name, { detail }),
      );
    const bar = (name: string) => fixture.nativeElement.querySelector(name) as HTMLElement;
    const text = (name: string) => bar(name).textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const button = (label: string) =>
      [...bar('app-outdated-bar').querySelectorAll('button')].find((b) =>
        b.textContent?.includes(label),
      )!;

    it('asks for a reload at once, in place of the offline bar and its promise', async () => {
      emit('status', { status: 'disconnected' });
      emit('offline', { offline: true, since: Date.now(), pending: 1, stored: true, sent: 0 });
      emit('outdated');
      await fixture.whenStable();
      expect(text('app-outdated-bar')).toContain('saved on this device and sent after the reload');

      emit('offline', {
        offline: true,
        since: Date.now() - 20_000,
        pending: 2,
        stored: true,
        sent: 0,
      });
      await fixture.whenStable();
      expect(text('app-offline-bar')).toBe('');
      const chip = bar('.status');
      expect(chip.textContent).toContain('Offline');
      expect(chip.title).toContain('reload the page');
    });

    it('offers a copy of the board when the changes are not stored', async () => {
      const exportBoard = vi.fn().mockResolvedValue(new Blob(['x']));
      Object.assign(bar('elysion-canvas'), { exportBoard });
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(() => undefined);
      emit('offline', { offline: true, since: Date.now(), pending: 1, stored: false, sent: 0 });
      emit('outdated');
      await fixture.whenStable();

      button('Download a copy').click();
      await fixture.whenStable();

      expect(exportBoard).toHaveBeenCalledWith('excalidraw', expect.anything());
      click.mockRestore();
    });

    it('does not carry the bar over to another board', async () => {
      emit('outdated');
      fixture.componentRef.setInput('boardId', 'another-board');
      await fixture.whenStable();

      expect(text('app-outdated-bar')).toBe('');
    });

    it('loads the page again with Reload', async () => {
      const reload = vi.fn();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [Board],
        providers: [
          { provide: CanvasElementLoader, useValue: loader },
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          provideFakeSession(),
        ],
      }).overrideComponent(Board, {
        // Only for the page itself: jsdom's own `location` cannot be replaced.
        add: { providers: [{ provide: DOCUMENT, useValue: { location: { reload } } }] },
      });
      fixture = TestBed.createComponent(Board);
      await fixture.whenStable();
      emit('outdated');
      await fixture.whenStable();

      button('Reload').click();

      expect(reload).toHaveBeenCalledOnce();
    });
  });

  describe('a save that keeps failing (#1119)', () => {
    const emit = (name: string, detail: object) => {
      const canvas = fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;
      canvas.dispatchEvent(new CustomEvent(name, { detail }));
    };
    const saving = (failing: boolean) => emit('savestate', { failing });
    const connection = (status: string) => emit('status', { status });
    const text = () =>
      (fixture.nativeElement.querySelector('app-save-state-bar') as HTMLElement).textContent
        ?.replace(/\s+/g, ' ')
        .trim() ?? '';
    const notStored = 'not being stored at the moment';

    beforeEach(() => connection('connected'));
    afterEach(() => vi.useRealTimers());

    it('says so for as long as it fails, then for a while that the changes are stored again', async () => {
      saving(true);
      await fixture.whenStable();
      expect(text()).toContain(notStored);

      vi.useFakeTimers();
      saving(false);
      fixture.detectChanges();
      expect(text()).toContain('stored again');
      expect(text()).not.toContain(notStored);

      vi.advanceTimersByTime(6000);
      fixture.detectChanges();
      expect(text()).toBe('');
    });

    it('keeps the message of a save that fails again right after it worked', () => {
      vi.useFakeTimers();
      saving(true);
      saving(false);
      saving(true);
      vi.advanceTimersByTime(6000);
      fixture.detectChanges();

      expect(text()).toContain(notStored);
    });

    it('leaves an outage to the offline bar and does not call it stored again', async () => {
      saving(true);
      // The order of the canvas: the status, its save state taken back, then the outage.
      connection('disconnected');
      saving(false);
      emit('offline', { offline: true, since: Date.now() - 20_000, pending: 0, sent: 0 });
      await fixture.whenStable();

      expect(text()).toBe('');
      expect(fixture.nativeElement.querySelector('app-offline-bar').textContent).toContain(
        'Working offline',
      );

      connection('connected');
      saving(true); // told again at the reconnect
      await fixture.whenStable();
      expect(text()).toContain(notStored);
    });

    it('says nothing when a save works that was not known to fail', async () => {
      saving(false);
      await fixture.whenStable();

      expect(text()).toBe('');
    });

    it('does not carry the message over to another board', async () => {
      saving(true);
      fixture.componentRef.setInput('boardId', 'another-board');
      await fixture.whenStable();

      expect(text()).toBe('');
    });
  });

  describe('the canvas panels of the top bar (#951)', () => {
    it('presses Alt+H and Alt+A on the body for the History and Agenda buttons', () => {
      const codes: string[] = [];
      const listener = (event: KeyboardEvent) => {
        if (event.altKey) codes.push(event.code);
      };
      window.addEventListener('keydown', listener, true);

      fixture.componentInstance.pressCanvasShortcut('KeyH');
      fixture.componentInstance.pressCanvasShortcut('KeyA');

      window.removeEventListener('keydown', listener, true);
      expect(codes).toEqual(['KeyH', 'KeyA']);
    });
  });

  describe('library', () => {
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;
    const button = () =>
      fixture.nativeElement.querySelector('.library-toggle') as HTMLButtonElement;

    it('asks the element to toggle the library when the button is clicked', () => {
      openBoardMenu();
      const toggleLibrary = vi.fn();
      Object.assign(canvas(), { toggleLibrary });

      button().click();

      expect(toggleLibrary).toHaveBeenCalledTimes(1);
    });

    it('does nothing, without an error, while the element has no toggleLibrary yet', () => {
      openBoardMenu();
      expect(() => button().click()).not.toThrow();
    });

    it('shows the library state the element reports', () => {
      openBoardMenu();
      expect(button().getAttribute('aria-pressed')).toBe('false');

      canvas().dispatchEvent(new CustomEvent('librarychange', { detail: { open: true } }));
      fixture.detectChanges();
      expect(button().getAttribute('aria-pressed')).toBe('true');

      canvas().dispatchEvent(new CustomEvent('librarychange', { detail: { open: false } }));
      fixture.detectChanges();
      expect(button().getAttribute('aria-pressed')).toBe('false');
    });
  });

  describe('export and import', () => {
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;
    const banner = () => fixture.nativeElement.querySelector('.board-banner') as HTMLElement | null;
    const downloads: { download: string }[] = [];

    beforeEach(() => {
      downloads.length = 0;
      vi.stubGlobal(
        'URL',
        Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }),
      );
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        downloads.push({ download: this.download });
      });
    });

    afterEach(() => vi.restoreAllMocks());

    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('downloads what the canvas exports, named after the board', async () => {
      const exportBoard = vi.fn().mockResolvedValue(new Blob(['x']));
      Object.assign(canvas(), { exportBoard });
      fixture.componentRef.setInput('boardId', 'team-retro');

      await component.exportBoard({
        format: 'svg',
        selectionOnly: false,
        settings: DEFAULT_EXPORT_SETTINGS,
      });

      expect(exportBoard).toHaveBeenCalledWith(
        'svg',
        toCanvasOptions(DEFAULT_EXPORT_SETTINGS, false),
      );
      expect(downloads).toEqual([{ download: 'team-retro.svg' }]);
    });

    it('passes the selection-only choice on and marks the file', async () => {
      const exportBoard = vi.fn().mockResolvedValue(new Blob(['x']));
      Object.assign(canvas(), { exportBoard });
      fixture.componentRef.setInput('boardId', 'team-retro');

      await component.exportBoard({
        format: 'png',
        selectionOnly: true,
        settings: DEFAULT_EXPORT_SETTINGS,
      });

      expect(exportBoard).toHaveBeenCalledWith(
        'png',
        toCanvasOptions(DEFAULT_EXPORT_SETTINGS, true),
      );
      expect(downloads[0].download).toBe('team-retro-selection.png');
    });

    it('downloads a PDF named after the board, for the selection too', async () => {
      const exportBoard = vi
        .fn()
        .mockResolvedValue(new Blob(['%PDF'], { type: 'application/pdf' }));
      Object.assign(canvas(), { exportBoard });
      fixture.componentRef.setInput('boardId', 'team-retro');

      await component.exportBoard({
        format: 'pdf',
        selectionOnly: false,
        settings: DEFAULT_EXPORT_SETTINGS,
      });
      await component.exportBoard({
        format: 'pdf',
        selectionOnly: true,
        settings: DEFAULT_EXPORT_SETTINGS,
      });

      expect(exportBoard.mock.calls).toEqual([
        ['pdf', toCanvasOptions(DEFAULT_EXPORT_SETTINGS, false)],
        ['pdf', toCanvasOptions(DEFAULT_EXPORT_SETTINGS, true)],
      ]);
      expect(downloads.map((d) => d.download)).toEqual([
        'team-retro.pdf',
        'team-retro-selection.pdf',
      ]);
    });

    it('shows "Preparing PDF…" while the PDF is made and is ready for another export after', async () => {
      openBoardMenu();
      let finish!: (blob: Blob) => void;
      Object.assign(canvas(), {
        exportBoard: vi.fn().mockReturnValue(new Promise<Blob>((resolve) => (finish = resolve))),
      });
      const button = () =>
        fixture.nativeElement.querySelector('app-export-menu button') as HTMLButtonElement;

      const done = component.exportBoard({
        format: 'pdf',
        selectionOnly: false,
        settings: DEFAULT_EXPORT_SETTINGS,
      });
      await settle();
      expect(button().textContent).toContain('Preparing PDF…');
      expect(downloads).toEqual([]);

      finish(new Blob(['%PDF']));
      await done;
      await settle();

      expect(fixture.nativeElement.querySelector('app-board-menu .panel')).toBeNull();
      openBoardMenu();
      await settle();
      expect(button().textContent).toContain('Export');
      expect(downloads).toHaveLength(1);
    });

    it('says the export failed and stops showing "Preparing" when the PDF cannot be made', async () => {
      openBoardMenu();
      Object.assign(canvas(), { exportBoard: vi.fn().mockRejectedValue(new Error('boom')) });

      await component.exportBoard({
        format: 'pdf',
        selectionOnly: false,
        settings: DEFAULT_EXPORT_SETTINGS,
      });
      await settle();

      expect(banner()?.textContent).toContain('export failed');
      expect(
        (fixture.nativeElement.querySelector('app-export-menu button') as HTMLElement).textContent,
      ).not.toContain('Preparing');
    });

    it('says so instead of downloading when there is nothing to export', async () => {
      Object.assign(canvas(), { exportBoard: vi.fn().mockResolvedValue(null) });

      await component.exportBoard({
        format: 'png',
        selectionOnly: false,
        settings: DEFAULT_EXPORT_SETTINGS,
      });
      await settle();

      expect(downloads).toEqual([]);
      expect(banner()?.textContent).toContain('nothing to export');
    });

    it('says when nothing is selected for a selection export', async () => {
      Object.assign(canvas(), { exportBoard: vi.fn().mockResolvedValue(null) });

      await component.exportBoard({
        format: 'png',
        selectionOnly: true,
        settings: DEFAULT_EXPORT_SETTINGS,
      });
      await settle();

      expect(banner()?.textContent).toContain('Nothing is selected');
    });

    it('reports a failing export and one before the canvas is ready', async () => {
      await component.exportBoard({
        format: 'png',
        selectionOnly: false,
        settings: DEFAULT_EXPORT_SETTINGS,
      });
      await settle();
      expect(banner()?.textContent).toContain('not ready');

      Object.assign(canvas(), { exportBoard: vi.fn().mockRejectedValue(new Error('boom')) });
      await component.exportBoard({
        format: 'png',
        selectionOnly: false,
        settings: DEFAULT_EXPORT_SETTINGS,
      });
      await settle();
      expect(banner()?.textContent).toContain('export failed');
    });

    it('tells the Export menu whether something is selected', async () => {
      openBoardMenu();
      const menuButton = () =>
        fixture.nativeElement.querySelector('app-export-menu button') as HTMLButtonElement;
      menuButton().click();
      await settle();
      const checkbox = () =>
        fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;
      expect(checkbox().disabled).toBe(true);

      canvas().dispatchEvent(new CustomEvent('selectioncount', { detail: { count: 3 } }));
      await settle();

      expect(checkbox().disabled).toBe(false);
    });

    describe('import', () => {
      const file = new File(['{}'], 'plan.excalidraw');

      it('asks before it replaces anything, and does nothing on cancel', async () => {
        const importFile = vi.fn();
        Object.assign(canvas(), { importFile });

        component.chooseImport(file);
        await settle();
        expect(banner()?.textContent).toContain(
          'Replace everything on this board with “plan.excalidraw”',
        );
        expect(importFile).not.toHaveBeenCalled();

        banner()!.querySelectorAll('button')[1].click(); // Cancel
        await settle();

        expect(importFile).not.toHaveBeenCalled();
        expect(banner()).toBeNull();
      });

      it('imports after the confirmation and reports how many elements came in', async () => {
        const importFile = vi.fn().mockResolvedValue(3);
        Object.assign(canvas(), { importFile });
        component.chooseImport(file);
        await settle();

        banner()!.querySelectorAll('button')[0].click(); // Replace
        await settle();

        expect(importFile).toHaveBeenCalledWith(file);
        expect(banner()?.textContent).toContain('Imported 3 elements from plan.excalidraw.');
      });

      it('uses the singular for one element', async () => {
        Object.assign(canvas(), { importFile: vi.fn().mockResolvedValue(1) });
        component.chooseImport(file);
        await component.confirmImport();
        await settle();

        expect(banner()?.textContent).toContain('Imported 1 element from');
      });

      it('shows the reason when the file cannot be imported', async () => {
        Object.assign(canvas(), {
          importFile: vi.fn().mockRejectedValue(new Error('This is not an Excalidraw file.')),
        });
        component.chooseImport(file);

        await component.confirmImport();
        await settle();

        expect(banner()?.textContent).toContain('This is not an Excalidraw file.');
      });

      it('can be dismissed', async () => {
        Object.assign(canvas(), { importFile: vi.fn().mockResolvedValue(2) });
        component.chooseImport(file);
        await component.confirmImport();
        await settle();

        (banner()!.querySelector('button') as HTMLButtonElement).click();
        await settle();

        expect(banner()).toBeNull();
      });
    });
  });

  describe('board name', () => {
    const id = '0197a8d2-1c3e-7a10-8000-000000000001';
    const title = () => fixture.nativeElement.querySelector('.board-title').textContent;

    it('shows the name of a stored board', async () => {
      fixture.componentRef.setInput('boardId', id);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(title()).toContain(id);

      http
        .expectOne(`/api/boards/${id}`)
        .flush({ id, name: 'Q3 planning', createdAt: '', path: '' });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(title()).toContain('Q3 planning');
    });

    it('keeps showing the id, and the canvas, when the BFF fails', async () => {
      fixture.componentRef.setInput('boardId', id);
      fixture.detectChanges();
      await fixture.whenStable();

      http.expectOne(`/api/boards/${id}`).flush('', { status: 502, statusText: 'Bad Gateway' });
      http.expectOne(`/api/boards/${id}/membership/me`).flush({ boardId: id, role: 'editor' });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(title()).toContain(id);
      expect(fixture.nativeElement.querySelector('elysion-canvas')).not.toBeNull();
    });

    it('does not ask the BFF about a room such as default', async () => {
      fixture.componentRef.setInput('boardId', 'default');
      fixture.detectChanges();
      await fixture.whenStable();

      http.expectNone(() => true);
      expect(title()).toContain('default');
    });

    describe('a board that does not exist', () => {
      const open = async () => {
        fixture.componentRef.setInput('boardId', id);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
      };
      const answer = async (status: number, body: object | string = '') => {
        http.expectOne(`/api/boards/${id}`).flush(body, { status, statusText: 'x' });
        await fixture.whenStable();
        fixture.detectChanges();
      };

      it('does not start the canvas for a stored board id until the BFF has answered', async () => {
        await open();

        expect(fixture.nativeElement.querySelector('elysion-canvas')).toBeNull();

        await answer(200, { id, name: 'Q3 planning', createdAt: '', path: '' });
        expect(fixture.nativeElement.querySelector('elysion-canvas')).toBeNull(); // the role is still to come

        http.expectOne(`/api/boards/${id}/membership/me`).flush({ boardId: id, role: 'editor' });
        await fixture.whenStable();
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('elysion-canvas')).not.toBeNull();
      });

      it('shows "Board not found" with a way back, and no canvas, on a 404', async () => {
        await open();
        await answer(404);

        const page = fixture.nativeElement as HTMLElement;
        expect(page.querySelector('h1')?.textContent).toContain('Board not found');
        expect(page.textContent).toContain('does not exist, or it was deleted');
        expect(page.querySelector('a.not-found-link')?.getAttribute('href')).toBe('/');
        expect(page.querySelector('elysion-canvas')).toBeNull();
        expect(page.querySelector('app-top-bar')).toBeNull();
        expect(TestBed.inject(Title).getTitle()).toBe('Board not found · Elysion');
      });

      it('starts the canvas at once for a room that is not a stored board', async () => {
        fixture.componentRef.setInput('boardId', 'team-retro');
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('elysion-canvas')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('h1')?.textContent).not.toContain('not found');
      });
    });

    describe('renaming', () => {
      const flushName = async (name: string) => {
        http.expectOne(`/api/boards/${id}`).flush({ id, name, createdAt: '', path: '' });
        await fixture.whenStable();
        fixture.detectChanges();
      };
      const rename = async (name: string) => {
        const bar = fixture.debugElement.query(By.directive(TopBar)).componentInstance as TopBar;
        bar.renameRequested.emit(name);
        await fixture.whenStable();
        fixture.detectChanges();
      };

      beforeEach(async () => {
        fixture.componentRef.setInput('boardId', id);
        fixture.detectChanges();
        await fixture.whenStable();
        await flushName('Q3 planning');
      });

      it('shows the new name at once and keeps it after the server confirms', async () => {
        await rename('Q4 planning');

        expect(title()).toContain('Q4 planning'); // before the PATCH is answered
        const request = http.expectOne(`/api/boards/${id}`);
        expect(request.request.method).toBe('PATCH');
        expect(request.request.body).toEqual({ name: 'Q4 planning' });
        request.flush({ id, name: 'Q4 planning', createdAt: '', path: '' });
        await fixture.whenStable();
        fixture.detectChanges();

        expect(title()).toContain('Q4 planning');
        expect(fixture.nativeElement.querySelector('.board-banner')).toBeNull();
      });

      it('shows the name the server stored, which is trimmed', async () => {
        await rename('Q4 planning');

        http
          .expectOne(`/api/boards/${id}`)
          .flush({ id, name: 'Q4 planning (stored)', createdAt: '', path: '' });
        await fixture.whenStable();
        fixture.detectChanges();

        expect(title()).toContain('Q4 planning (stored)');
      });

      it('puts the old name back and says so when saving fails', async () => {
        await rename('Q4 planning');

        http.expectOne(`/api/boards/${id}`).flush('', { status: 502, statusText: 'Bad Gateway' });
        await fixture.whenStable();
        fixture.detectChanges();

        expect(title()).toContain('Q3 planning');
        expect(fixture.nativeElement.querySelector('.board-banner')?.textContent).toContain(
          'could not be renamed',
        );
      });

      it('goes back to the name before, not to the loaded one, when a second rename fails', async () => {
        await rename('Q4 planning');
        http
          .expectOne(`/api/boards/${id}`)
          .flush({ id, name: 'Q4 planning', createdAt: '', path: '' });
        await rename('Q5 planning');

        http.expectOne(`/api/boards/${id}`).flush('', { status: 400, statusText: 'Bad Request' });
        await fixture.whenStable();
        fixture.detectChanges();

        expect(title()).toContain('Q4 planning');
      });

      it('names the browser tab after the board', async () => {
        expect(TestBed.inject(Title).getTitle()).toBe('Q3 planning · Elysion');

        await rename('Q4 planning');
        http
          .expectOne(`/api/boards/${id}`)
          .flush({ id, name: 'Q4 planning', createdAt: '', path: '' });
        await fixture.whenStable();

        expect(TestBed.inject(Title).getTitle()).toBe('Q4 planning · Elysion');
      });

      it('offers the rename only for a stored board', async () => {
        expect(fixture.nativeElement.querySelector('.title-button')).not.toBeNull();

        fixture.componentRef.setInput('boardId', 'default');
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('.title-button')).toBeNull();
        expect(TestBed.inject(Title).getTitle()).toBe('Elysion');
      });
    });
  });

  it('omits the yjs server url attribute when not set', () => {
    const el = fixture.nativeElement.querySelector('elysion-canvas');
    expect(el.hasAttribute('yjs-server-url')).toBe(false);
  });

  it('moves to ready status when the element dispatches ready', () => {
    expect(component.status()).toBe('loading');

    const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');
    el.dispatchEvent(new CustomEvent('ready'));

    expect(component.status()).toBe('ready');
  });

  it('moves to error status when the element dispatches error', () => {
    const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');
    el.dispatchEvent(new CustomEvent('error'));

    expect(component.status()).toBe('error');
  });

  it('shows what the canvas wants the person to know in the banner, without moving to error status', () => {
    const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');
    el.dispatchEvent(new CustomEvent('ready'));
    el.dispatchEvent(
      new CustomEvent('notice', { detail: { message: 'This board is full: 20,000 elements.' } }),
    );
    fixture.detectChanges();

    expect(component.status()).toBe('ready');
    expect(fixture.nativeElement.querySelector('.board-banner')?.textContent).toContain(
      'This board is full',
    );
  });

  it('goes to the board that "Open as new board" made (#847)', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');

    el.dispatchEvent(new CustomEvent('openboard', { detail: { id: 'n1', path: '/board/n1' } }));

    expect(navigate).toHaveBeenCalledWith('/board/n1');
  });

  it('does not follow a path that is not a board', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const el: HTMLElement = fixture.nativeElement.querySelector('elysion-canvas');

    el.dispatchEvent(
      new CustomEvent('openboard', { detail: { id: 'x', path: 'https://evil.example' } }),
    );

    expect(navigate).not.toHaveBeenCalled();
  });

  it('moves to error status when the canvas script fails to load', async () => {
    loader.load = vi.fn().mockRejectedValue(new Error('network error'));
    const failingFixture = TestBed.createComponent(Board);
    const failingComponent = failingFixture.componentInstance;
    await failingFixture.whenStable();

    expect(failingComponent.status()).toBe('error');
  });
  describe('presence', () => {
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;
    const avatars = () => [...fixture.nativeElement.querySelectorAll('app-top-bar .avatar')];
    const present = (users: unknown) =>
      canvas().dispatchEvent(new CustomEvent('presence', { detail: { users } }));

    it('shows the people of a presence event in the top bar, and no one once they have left', async () => {
      fixture.detectChanges();
      expect(avatars()).toHaveLength(0);

      present([{ id: 'a', name: 'Ada Lovelace', color: '#14b8a6' }]);
      await fixture.whenStable();
      expect(avatars().map((avatar) => avatar.textContent.trim())).toEqual(['AL']);

      present([]);
      await fixture.whenStable();
      expect(avatars()).toHaveLength(0);
    });

    it('ignores entries that are not users', async () => {
      fixture.detectChanges();

      present([{ id: 'a', name: 'Ada', color: 'red' }, 'x']);
      await fixture.whenStable();

      expect(avatars()).toHaveLength(0);
    });
  });

  describe('following and presenting (#848)', () => {
    type FollowCanvas = HTMLElement & {
      follow?: ReturnType<typeof vi.fn>;
      startPresenting?: ReturnType<typeof vi.fn>;
      stopPresenting?: ReturnType<typeof vi.fn>;
      summonEveryone?: ReturnType<typeof vi.fn>;
    };
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as FollowCanvas;
    const bar = () => fixture.nativeElement.querySelector('app-top-bar') as HTMLElement;
    const present = (users: unknown) =>
      canvas().dispatchEvent(new CustomEvent('presence', { detail: { users } }));

    it('follows the person whose avatar was clicked, through the canvas', async () => {
      fixture.detectChanges();
      canvas().follow = vi.fn().mockResolvedValue(undefined);
      present([{ id: 'ada', name: 'Ada Lovelace', color: '#14b8a6' }]);
      await fixture.whenStable();

      (bar().querySelector('.presence button.avatar') as HTMLButtonElement).click();

      expect(canvas().follow).toHaveBeenCalledWith('ada');
    });

    it("shows the canvas's refusal in the banner", async () => {
      fixture.detectChanges();
      canvas().follow = vi.fn().mockRejectedValue(new Error('That person is not on the board.'));
      present([{ id: 'ada', name: 'Ada Lovelace', color: '#14b8a6' }]);
      await fixture.whenStable();

      (bar().querySelector('.presence button.avatar') as HTMLButtonElement).click();
      await fixture.whenStable();

      expect(component.notice()).toBe('That person is not on the board.');
    });

    it('presents, ends and brings everyone through the canvas from the Present menu', async () => {
      fixture.detectChanges();
      Object.assign(canvas(), {
        startPresenting: vi.fn().mockResolvedValue(undefined),
        stopPresenting: vi.fn().mockResolvedValue(undefined),
        summonEveryone: vi.fn().mockResolvedValue(undefined),
      });
      const click = async (label: string) => {
        (bar().querySelector('app-present-menu button') as HTMLButtonElement).click();
        fixture.detectChanges();
        const items = [...bar().querySelectorAll('app-present-menu [role="menuitem"]')];
        (items.find((i) => i.textContent?.includes(label)) as HTMLButtonElement).click();
        await fixture.whenStable();
      };

      await click('Start presenting');
      await click('Bring everyone to me');
      canvas().dispatchEvent(
        new CustomEvent('follow', {
          detail: {
            following: null,
            presenter: { id: 'kc-1', name: 'Ada', color: '#14b8a6', me: true },
            steppedOut: false,
          },
        }),
      );
      fixture.detectChanges();
      await click('Stop presenting');

      expect(canvas().startPresenting).toHaveBeenCalledTimes(1);
      expect(canvas().summonEveryone).toHaveBeenCalledTimes(1);
      expect(canvas().stopPresenting).toHaveBeenCalledTimes(1);
    });
  });

  describe('connection failures', () => {
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;

    it('goes back to ready once the connection is up again', () => {
      fixture.detectChanges();
      canvas().dispatchEvent(new CustomEvent('ready'));
      canvas().dispatchEvent(new CustomEvent('error', { detail: { message: 'down' } }));
      expect(component.status()).toBe('error');

      canvas().dispatchEvent(new CustomEvent('status', { detail: { status: 'connected' } }));

      expect(component.status()).toBe('ready');
    });
  });

  describe('login', () => {
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;
    const session = () => TestBed.inject(SessionService) as unknown as FakeSession;

    it("passes the signed-in user's name and color to the canvas for presence", () => {
      fixture.detectChanges();

      expect(canvas().getAttribute('user-name')).toBe(FAKE_USER.name);
      expect(canvas().getAttribute('user-color')).toBe(FAKE_USER.color);
    });

    it('sets no name or color for the canvas without a user (it keeps its generated guest identity)', () => {
      session().user.set(null);
      fixture.detectChanges();

      expect(canvas().hasAttribute('user-name')).toBe(false);
      expect(canvas().hasAttribute('user-color')).toBe(false);
    });

    it('shows the user in the top bar and logs out from there', () => {
      fixture.detectChanges();
      const menu = fixture.nativeElement.querySelector('app-top-bar app-user-menu');
      expect(menu.textContent).toContain(FAKE_USER.name);

      fixture.debugElement.query(By.directive(TopBar)).componentInstance.logoutRequested.emit();

      expect(session().logoutCalls).toBe(1);
    });
  });

  describe('images (#702)', () => {
    const canvas = () =>
      fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement & {
        fileStore?: { put(file: Blob, id: string): Promise<void>; get(id: string): Promise<Blob> };
      };
    const STORED = '0197a8d2-1c3e-7a10-8000-000000000001';
    /** Opens a stored board: its canvas starts once the board and the caller's role are known. */
    const openStored = async () => {
      fixture.componentRef.setInput('boardId', STORED);
      fixture.detectChanges();
      await fixture.whenStable();
      http
        .expectOne(`/api/boards/${STORED}`)
        .flush({ id: STORED, name: 'Retro', createdAt: '', path: '' });
      await fixture.whenStable();
      http
        .expectOne(`/api/boards/${STORED}/membership/me`)
        .flush({ boardId: STORED, role: 'editor' });
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('gives a stored board the images tool and the file store, backed by the BFF', async () => {
      await openStored();

      expect(canvas().hasAttribute('images-enabled')).toBe(true);
      const loaded = canvas().fileStore!.get('abcdef0123456789abcdef0123456789abcdef01');
      http
        .expectOne(`/api/boards/${STORED}/files/abcdef0123456789abcdef0123456789abcdef01`)
        .flush(new Blob(['x'], { type: 'image/png' }));
      expect((await loaded).type).toBe('image/png');
    });

    it('keeps the images tool off for a room that has no board record: the files would have nowhere to go', () => {
      fixture.componentRef.setInput('boardId', 'team-retro');
      fixture.detectChanges();

      expect(canvas().hasAttribute('images-enabled')).toBe(false);
    });

    it('shows why an image could not be stored, in the banner', async () => {
      await openStored();

      canvas().dispatchEvent(
        new CustomEvent('fileerror', { detail: { message: 'The image is too large.' } }),
      );

      expect(component.notice()).toBe('The image is too large.');
    });
  });

  describe('the token for the realtime connection', () => {
    const canvas = () =>
      fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement & {
        tokenProvider?: () => Promise<string | null>;
      };
    const flushLookup = () =>
      http.match((req) => req.url.startsWith('/api/boards/')).forEach((r) => r.flush({}));

    beforeEach(() => {
      fixture.componentRef.setInput('boardId', 'team-retro');
      fixture.detectChanges();
    });

    it('is given to the canvas as a property, so it can ask again for every connection', () => {
      expect(typeof canvas().tokenProvider).toBe('function');
    });

    it('asks the BFF for a token for this board and hands it over', async () => {
      const token = canvas().tokenProvider!();

      const request = http.expectOne('/api/realtime/token');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ boardId: 'team-retro' });
      request.flush({ token: 'ws-token-1', expiresAt: '2026-10-05T12:01:00Z' });

      expect(await token).toBe('ws-token-1');
      expect(component.notice()).toBeNull();
      flushLookup();
    });

    it('fetches a new token on every call: one token would be useless at the next reconnect', async () => {
      const first = canvas().tokenProvider!();
      http.expectOne('/api/realtime/token').flush({ token: 'one', expiresAt: 'x' });
      const second = canvas().tokenProvider!();
      http.expectOne('/api/realtime/token').flush({ token: 'two', expiresAt: 'x' });

      expect([await first, await second]).toEqual(['one', 'two']);
      flushLookup();
    });

    it('uses the board that is open now, also after the page was given another id', async () => {
      fixture.componentRef.setInput('boardId', 'other-board');
      fixture.detectChanges();
      flushLookup();

      const token = canvas().tokenProvider!();
      const request = http.expectOne('/api/realtime/token');
      expect(request.request.body).toEqual({ boardId: 'other-board' });
      request.flush({ token: 't', expiresAt: 'x' });
      await token;
    });

    it('says so, and tells the canvas not to connect, when the user has no access (403)', async () => {
      const token = canvas().tokenProvider!();

      http.expectOne('/api/realtime/token').flush(null, { status: 403, statusText: 'Forbidden' });

      expect(await token).toBeNull();
      expect(component.notice()).toBe('You no longer have access to this board.');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.board-banner')?.textContent).toContain(
        'You no longer have access to this board.',
      );
      flushLookup();
    });

    it('passes any other failure on for the canvas to retry, without telling the user they lost access', async () => {
      const token = canvas().tokenProvider!().catch((e: unknown) => e);

      http.expectOne('/api/realtime/token').flush(null, { status: 502, statusText: 'Bad Gateway' });

      expect(await token).toMatchObject({ status: 502 });
      expect(component.notice()).toBeNull();
      flushLookup();
    });
  });

  describe('the shared timer', () => {
    it('counts it on the server clock, from the token answer, and gives the canvas the difference', async () => {
      const element = () =>
        fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement & {
          tokenProvider: () => Promise<string | null>;
          clockOffsetMs?: number;
        };
      expect(element().clockOffsetMs).toBe(0);
      // A clock that stands still: a millisecond between the answer and its receipt would otherwise show as 05:01.
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      onTestFinished(() => clock.mockRestore());

      const token = element().tokenProvider();
      http.expectOne('/api/realtime/token').flush({
        token: 't',
        expiresAt: 'x',
        serverTime: now + 30_000,
      });
      await token;
      element().dispatchEvent(
        new CustomEvent('timer', {
          detail: {
            state: {
              durationMs: 5 * 60_000,
              startedAt: now + 30_000,
              pausedAt: null,
              remainingAtPauseMs: null,
              startedBy: { id: 'u', name: 'Ada' },
            },
          },
        }),
      );
      fixture.detectChanges();

      expect(element().clockOffsetMs).toBe(30_000);
      // Uncorrected it would show 05:30.
      expect(
        fixture.nativeElement.querySelector('[role="timer"] .clock')?.textContent?.trim(),
      ).toBe('05:00');
    });

    type TimerCanvas = HTMLElement & {
      startTimer?: ReturnType<typeof vi.fn>;
      pauseTimer?: ReturnType<typeof vi.fn>;
      resumeTimer?: ReturnType<typeof vi.fn>;
      extendTimer?: ReturnType<typeof vi.fn>;
      stopTimer?: ReturnType<typeof vi.fn>;
    };
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as TimerCanvas;
    const bar = () => fixture.nativeElement.querySelector('app-top-bar') as HTMLElement;
    const state = {
      durationMs: 5 * 60_000,
      startedAt: Date.now(),
      pausedAt: null,
      remainingAtPauseMs: null,
      startedBy: { id: 'kc-1', name: 'Ada' },
    };
    const announce = (timer: unknown) => {
      canvas().dispatchEvent(new CustomEvent('timer', { detail: { state: timer } }));
      fixture.detectChanges();
    };
    const control = (label: string) =>
      bar().querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;

    it('tells the canvas who the user is, for the timer to remember who started it', () => {
      expect(canvas().getAttribute('user-id')).toBe(FAKE_USER.id);
    });

    it('shows the countdown the canvas announces, and removes it when the timer is gone', () => {
      expect(bar().querySelector('[role="timer"]')).toBeNull();

      announce(state);
      expect(bar().querySelector('[role="timer"] .clock')?.textContent?.trim()).toMatch(
        /^0[45]:\d\d$/,
      );

      announce(null);
      expect(bar().querySelector('[role="timer"]')).toBeNull();
    });

    it('starts a timer through the canvas from the Timer menu', () => {
      canvas().startTimer = vi.fn().mockResolvedValue(undefined);
      (bar().querySelector('app-timer-menu .menu-button') as HTMLButtonElement).click();
      fixture.detectChanges();
      (bar().querySelectorAll('.preset')[1] as HTMLElement).click(); // 2 min
      fixture.detectChanges();
      (bar().querySelector('.start') as HTMLElement).click();

      expect(canvas().startTimer).toHaveBeenCalledWith(2 * 60_000);
    });

    it('passes pause, resume, +1 min and stop on to the canvas', () => {
      Object.assign(canvas(), {
        pauseTimer: vi.fn().mockResolvedValue(undefined),
        resumeTimer: vi.fn().mockResolvedValue(undefined),
        extendTimer: vi.fn().mockResolvedValue(undefined),
        stopTimer: vi.fn().mockResolvedValue(undefined),
      });
      announce(state);

      control('Pause the timer').click();
      control('+1: add one minute to the timer').click();
      control('Stop the timer').click();
      announce({ ...state, pausedAt: state.startedAt, remainingAtPauseMs: 1000 });
      control('Resume the timer').click();

      expect(canvas().pauseTimer).toHaveBeenCalledTimes(1);
      expect(canvas().extendTimer).toHaveBeenCalledWith(60_000);
      expect(canvas().stopTimer).toHaveBeenCalledTimes(1);
      expect(canvas().resumeTimer).toHaveBeenCalledTimes(1);
    });

    it('says why the canvas refused, in the banner', async () => {
      canvas().stopTimer = vi.fn().mockRejectedValue(new Error('This board is read-only.'));
      announce(state);

      control('Stop the timer').click();
      await fixture.whenStable();

      expect(component.notice()).toBe('This board is read-only.');
    });

    it('says so, without an error, while the canvas has no timer methods yet', async () => {
      announce(state);

      expect(() => control('Stop the timer').click()).not.toThrow();
      await fixture.whenStable();

      expect(component.notice()).toBe('The canvas is not ready yet.');
    });
  });

  describe('dot voting', () => {
    type VotingCanvas = HTMLElement & {
      startVoting?: ReturnType<typeof vi.fn>;
      endVoting?: ReturnType<typeof vi.fn>;
      clearVotingResults?: ReturnType<typeof vi.fn>;
      scrollToElement?: ReturnType<typeof vi.fn>;
    };
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as VotingCanvas;
    const bar = () => fixture.nativeElement.querySelector('app-top-bar') as HTMLElement;
    const open = {
      id: 's1',
      name: 'Best idea',
      votesPerPerson: 5,
      status: 'open',
      named: false,
      startedBy: { id: 'kc-1', name: 'Ada' },
      myVotes: 1,
    };
    const closed = {
      ...open,
      status: 'closed',
      tally: [{ elementId: 'e1', count: 3, label: 'Ship it' }],
    };
    const announce = (session: unknown) => {
      canvas().dispatchEvent(new CustomEvent('voting', { detail: { session } }));
      fixture.detectChanges();
    };
    const menu = () => bar().querySelector('app-voting-menu') as HTMLElement;

    it('shows an editor a Voting button, then the votes left while a voting is open', () => {
      expect(menu().querySelector('.menu-button')?.textContent).toContain('Voting');

      announce(open);
      expect(menu().querySelector('.menu-button')?.textContent).toContain('4 left');

      announce(null);
      expect(menu().querySelector('.menu-button')?.textContent).not.toContain('left');
    });

    it('starts a voting through the canvas from the menu', () => {
      canvas().startVoting = vi.fn().mockResolvedValue(undefined);
      (menu().querySelector('.menu-button') as HTMLButtonElement).click();
      fixture.detectChanges();
      (menu().querySelectorAll('.preset')[0] as HTMLElement).click(); // 3 votes
      fixture.detectChanges();
      (menu().querySelector('button[type="submit"]') as HTMLElement).click();

      expect(canvas().startVoting).toHaveBeenCalledWith({
        name: 'Voting',
        votesPerPerson: 3,
        named: false,
      });
    });

    it('says in the form how many of the selected elements the voting is about', () => {
      (menu().querySelector('.menu-button') as HTMLButtonElement).click();
      const select = (detail: object) => {
        canvas().dispatchEvent(new CustomEvent('selectioncount', { detail }));
        fixture.detectChanges();
        return menu().querySelector('.scope-text')?.textContent?.trim();
      };

      expect(select({ count: 4, votable: 3 })).toBe('3 selected elements');
      expect(select({ count: 1, votable: 0 })).toBe('Everything on the board');
      expect(select({ count: 3 })).toBe('Everything on the board'); // a canvas that does not say
    });

    it('ends the voting and clears the results through the canvas', () => {
      Object.assign(canvas(), {
        endVoting: vi.fn().mockResolvedValue(undefined),
        clearVotingResults: vi.fn().mockResolvedValue(undefined),
      });
      announce(open);
      (menu().querySelector('.menu-button') as HTMLButtonElement).click();
      fixture.detectChanges();
      (menu().querySelector('.end') as HTMLElement).click();
      expect(canvas().endVoting).toHaveBeenCalledTimes(1);

      announce(closed); // the results open by themselves
      (menu().querySelector('.clear') as HTMLElement).click();
      fixture.detectChanges();
      (menu().querySelector('.clear') as HTMLElement).click();
      expect(canvas().clearVotingResults).toHaveBeenCalledTimes(1);
    });

    it('shows the results by themselves when the voting is closed, whoever closed it', () => {
      announce(open);
      expect(menu().querySelector('.results-dialog')).toBeNull();

      announce(closed);

      expect(menu().querySelector('.results-dialog')).toBeTruthy();
    });

    it('scrolls the canvas to the element of a clicked result', () => {
      canvas().scrollToElement = vi.fn().mockResolvedValue(undefined);
      announce(closed);
      (menu().querySelector('.menu-button') as HTMLButtonElement).click();
      fixture.detectChanges();

      (menu().querySelector('.result') as HTMLElement).click();

      expect(canvas().scrollToElement).toHaveBeenCalledWith('e1');
    });

    it('says why the canvas refused, in the banner', async () => {
      canvas().endVoting = vi.fn().mockRejectedValue(new Error('This board is read-only.'));
      announce(open);
      (menu().querySelector('.menu-button') as HTMLButtonElement).click();
      fixture.detectChanges();

      (menu().querySelector('.end') as HTMLElement).click();
      await fixture.whenStable();

      expect(component.notice()).toBe('This board is read-only.');
    });
  });

  describe('roles', () => {
    const uuid = '0197a8d2-1c3e-7a10-8000-000000000001';
    const canvas = () =>
      fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement | null;
    const bar = () => fixture.nativeElement.querySelector('app-top-bar') as HTMLElement;

    /** Opens a stored board and answers what the BFF is asked: the board, and the user's role on it. */
    const openAs = async (role: string | null) => {
      fixture.componentRef.setInput('boardId', uuid);
      fixture.detectChanges();
      await fixture.whenStable();
      http
        .expectOne(`/api/boards/${uuid}`)
        .flush({ id: uuid, name: 'Retro', createdAt: '', path: '' });
      const request = http.expectOne(`/api/boards/${uuid}/membership/me`);
      if (role === null) {
        request.flush(null, { status: 404, statusText: 'Not Found' });
      } else {
        request.flush({ boardId: uuid, role });
      }
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it("tells the canvas the user's id in the business backend, to know mentions of them", async () => {
      fixture.componentRef.setInput('boardId', uuid);
      fixture.detectChanges();
      await fixture.whenStable();
      http
        .expectOne(`/api/boards/${uuid}`)
        .flush({ id: uuid, name: 'Retro', createdAt: '', path: '' });
      http
        .expectOne(`/api/boards/${uuid}/membership/me`)
        .flush({ boardId: uuid, role: 'editor', userId: 'm-1' });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(canvas()!.getAttribute('member-id')).toBe('m-1');
    });

    it('gives the canvas no member id without one, or without a membership', async () => {
      await openAs('editor');
      expect(canvas()!.hasAttribute('member-id')).toBe(false);

      fixture.componentRef.setInput('boardId', 'default');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(canvas()!.hasAttribute('member-id')).toBe(false);
    });

    it('gives an owner the Share button, and the dialog when it is pressed', async () => {
      await openAs('owner');
      expect(bar().querySelector('.share-button')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('app-share-dialog')).toBeNull();
      // The dialog's code is a deferred block (#710): it has not been loaded until the button is pressed.
      // The other block is the introduction.
      expect(await fixture.getDeferBlocks()).toHaveLength(2);

      (bar().querySelector('.share-button') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
      await (await fixture.getDeferBlocks()).at(-1)?.render(DeferBlockState.Complete);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('app-share-dialog')).toBeTruthy();
      http.expectOne(`/api/boards/${uuid}/members`).flush([]);

      fixture.debugElement.query(By.directive(ShareDialog)).componentInstance.closed.emit();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-share-dialog')).toBeNull();
    });

    type Directory = () => Promise<Array<{ id: string; name: string }>>;

    it('lets an owner moderate the comments and offers the members for @ (#733)', async () => {
      await openAs('owner');
      expect(canvas()!.hasAttribute('can-moderate')).toBe(true);

      const asked = (canvas() as unknown as { mentionDirectory: Directory }).mentionDirectory();
      http
        .expectOne(`/api/boards/${uuid}/members`)
        .flush([{ userId: 'm1', displayName: 'Bob', email: null, role: 'Editor' }]);

      expect(await asked).toEqual([{ id: 'm1', name: 'Bob' }]);
    });

    it('offers no member list to an editor or a viewer, and no moderation (#733)', async () => {
      await openAs('viewer');
      expect(canvas()!.hasAttribute('can-moderate')).toBe(false);

      const people = await (
        canvas() as unknown as { mentionDirectory: Directory }
      ).mentionDirectory();

      expect(people).toEqual([]);
      http.expectNone(`/api/boards/${uuid}/members`);
    });

    type Search = (query: string) => Promise<Array<{ id: string; name: string }>>;

    it('lets even a viewer find people for @ through the people search (#733)', async () => {
      await openAs('viewer');
      const search = (canvas() as unknown as { mentionSearch: Search }).mentionSearch;

      const asked = search(' no ');
      const request = http.expectOne((r) => r.url === '/api/users');
      expect(request.request.params.get('query')).toBe('no');
      request.flush([{ id: 'u9', displayName: 'Nora', email: 'nora@example.com' }]);

      expect(await asked).toEqual([{ id: 'u9', name: 'Nora' }]);
    });

    it('does not search for one character, and an error is an empty list (#733)', async () => {
      await openAs('editor');
      const search = (canvas() as unknown as { mentionSearch: Search }).mentionSearch;

      expect(await search('n')).toEqual([]);
      http.expectNone((r) => r.url === '/api/users');

      const asked = search('no');
      http
        .expectOne((r) => r.url === '/api/users')
        .flush(null, { status: 500, statusText: 'Error' });
      expect(await asked).toEqual([]);
    });

    it('gives an editor no Share button and a canvas that is not read-only', async () => {
      await openAs('editor');
      openBoardMenu();

      expect(bar().querySelector('.share-button')).toBeNull();
      expect(canvas()!.hasAttribute('readonly')).toBe(false);
      expect(bar().querySelector('.import-button')).toBeTruthy();
    });

    it('gives a viewer a read-only canvas and no Import, Library or Share', async () => {
      await openAs('viewer');

      expect(canvas()!.hasAttribute('readonly')).toBe(true);
      expect(bar().querySelector('.import-button')).toBeNull();
      expect(bar().querySelector('.library-toggle')).toBeNull();
      expect(bar().querySelector('.share-button')).toBeNull();
    });

    it('shows a viewer the timer and no way to start or change it', async () => {
      await openAs('viewer');
      canvas()!.dispatchEvent(
        new CustomEvent('timer', {
          detail: {
            state: {
              durationMs: 60_000,
              startedAt: Date.now(),
              pausedAt: null,
              remainingAtPauseMs: null,
              startedBy: { id: 'someone', name: 'Bea' },
            },
          },
        }),
      );
      fixture.detectChanges();

      expect(bar().querySelector('[role="timer"]')).toBeTruthy();
      for (const label of [
        'Pause the timer',
        '+1: add one minute to the timer',
        'Stop the timer',
      ]) {
        expect(bar().querySelector(`button[aria-label="${label}"]`)).toBeNull();
      }
      canvas()!.dispatchEvent(new CustomEvent('timer', { detail: { state: null } }));
      fixture.detectChanges();
      expect(bar().querySelector('app-timer-menu .menu-button')).toBeNull();
    });

    it('shows a viewer the state of a voting and its results, and nothing to start or change', async () => {
      await openAs('viewer');
      const announce = (session: unknown) => {
        canvas()!.dispatchEvent(new CustomEvent('voting', { detail: { session } }));
        fixture.detectChanges();
      };
      const menu = () => bar().querySelector('app-voting-menu') as HTMLElement;
      expect(menu().querySelector('.menu-button')).toBeNull(); // nothing without a voting

      announce({
        id: 's1',
        name: 'Pick',
        votesPerPerson: 3,
        status: 'open',
        named: false,
        startedBy: { id: 'someone', name: 'Bea' },
        myVotes: 0,
      });
      expect(menu().querySelector('.chip')?.textContent).toContain('Voting: Pick · 3 left');
      expect(menu().querySelector('.menu-button')).toBeNull();

      announce({
        id: 's1',
        name: 'Pick',
        votesPerPerson: 3,
        status: 'closed',
        named: false,
        startedBy: { id: 'someone', name: 'Bea' },
        myVotes: 0,
        tally: [{ elementId: 'e1', count: 2, label: 'Ship it' }],
      });
      fixture.detectChanges();
      expect(menu().querySelector('.result')).toBeTruthy(); // opened by themselves
      expect(menu().querySelector('.clear')).toBeNull();
      expect(menu().querySelector('form')).toBeNull();
    });

    it('gives an editor the Timer menu', async () => {
      await openAs('editor');

      expect(bar().querySelector('app-timer-menu .menu-button')).toBeTruthy();
    });

    it("does not start the canvas before the role is known, so a viewer never gets an editor's canvas first", async () => {
      fixture.componentRef.setInput('boardId', uuid);
      fixture.detectChanges();
      await fixture.whenStable();
      http
        .expectOne(`/api/boards/${uuid}`)
        .flush({ id: uuid, name: 'Retro', createdAt: '', path: '' });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(canvas()).toBeNull();

      http.expectOne(`/api/boards/${uuid}/membership/me`).flush({ boardId: uuid, role: 'viewer' });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(canvas()!.hasAttribute('readonly')).toBe(true);
    });

    describe('the picture of the card (#729)', () => {
      let start: ReturnType<typeof vi.spyOn>;
      const ready = () => canvas()!.dispatchEvent(new CustomEvent('ready'));

      beforeEach(() => {
        start = vi
          .spyOn(TestBed.inject(ThumbnailUploader), 'start')
          .mockReturnValue({ rendered: Promise.resolve(), done: Promise.resolve(true) });
      });

      it('is drawn when the router asks to leave, which it may do', async () => {
        await openAs('editor');
        ready();

        expect(await component.prepareToLeave()).toBe(true);

        expect(start).toHaveBeenCalledOnce();
        expect(start.mock.calls[0]![0]).toBe(uuid);
      });

      it('lets the person leave even when the canvas does not answer', async () => {
        start.mockReturnValue({
          rendered: new Promise(() => undefined),
          done: new Promise(() => undefined),
        });
        await openAs('editor');
        ready();

        expect(await component.prepareToLeave(20)).toBe(true);
      });

      it('is drawn when the tab is hidden or closed, and not when it is shown', async () => {
        await openAs('owner');
        ready();

        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: 'visible',
        });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(start).not.toHaveBeenCalled();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(start).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event('pagehide'));
        expect(start).toHaveBeenCalledTimes(2);
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          value: 'visible',
        });
      });

      it('is never drawn for a viewer', async () => {
        await openAs('viewer');
        ready();

        expect(await component.prepareToLeave()).toBe(true);

        expect(start).not.toHaveBeenCalled();
      });

      it('is not drawn before the canvas is ready, and not for a room that is no stored board', async () => {
        await openAs('editor');
        expect(await component.prepareToLeave()).toBe(true);
        expect(start).not.toHaveBeenCalled();

        fixture = TestBed.createComponent(Board);
        fixture.componentRef.setInput('boardId', 'default');
        fixture.detectChanges();
        await fixture.whenStable();
        canvas()!.dispatchEvent(new CustomEvent('ready'));
        expect(await fixture.componentInstance.prepareToLeave()).toBe(true);
        expect(start).not.toHaveBeenCalled();
      });
    });

    it('treats a user without a role like an editor in the interface: the backend refuses what they may not do', async () => {
      await openAs(null);

      expect(canvas()!.hasAttribute('readonly')).toBe(false);
      expect(bar().querySelector('.share-button')).toBeNull();
    });

    describe('a role that changes while the board is open (#1076)', () => {
      const report = async (role: string) => {
        canvas()!.dispatchEvent(new CustomEvent('role', { detail: { role } }));
        await fixture.whenStable();
        fixture.detectChanges();
      };

      it('makes the canvas of a new viewer read-only and says why, and editable again', async () => {
        await openAs('editor');
        const started = canvas();

        await report('viewer');

        expect(canvas()).toBe(started);
        expect(canvas()!.hasAttribute('readonly')).toBe(true);
        expect(component.notice()).toBe(
          'Your role changed: you are now a viewer and can no longer edit this board.',
        );

        await report('editor');

        expect(canvas()!.hasAttribute('readonly')).toBe(false);
        expect(component.notice()).toBe('Your role changed: you can now edit this board.');
      });

      it('takes Share from an owner who is made an editor, and closes the open dialog', async () => {
        await openAs('owner');
        component.openShare();

        await report('editor');

        expect(bar().querySelector('.share-button')).toBeNull();
        expect(canvas()!.hasAttribute('can-moderate')).toBe(false);
        expect(component.shareOpen()).toBe(false);
        expect(component.notice()).toBe(
          'Your role changed: you are now an editor and can no longer share this board.',
        );

        await report('owner');

        expect(bar().querySelector('.share-button')).toBeTruthy();
        expect(component.shareOpen()).toBe(false);
        expect(component.notice()).toBe('Your role changed: you are now an owner of this board.');
      });

      it('says nothing when the role is the one the page has', async () => {
        await openAs('editor');

        await report('editor');

        expect(component.notice()).toBeNull();
      });

      it('leaves a board without a role as it is', async () => {
        fixture.componentRef.setInput('boardId', 'default');
        await fixture.whenStable();
        fixture.detectChanges();

        await report('viewer');

        expect(canvas()!.hasAttribute('readonly')).toBe(false);
        expect(component.notice()).toBeNull();
      });

      it('is forgotten when another board is shown', async () => {
        await openAs('editor');
        await report('viewer');
        const other = '0197a8d2-1c3e-7a10-8000-000000000002';

        fixture.componentRef.setInput('boardId', other);
        fixture.detectChanges();
        await fixture.whenStable();
        http
          .expectOne(`/api/boards/${other}`)
          .flush({ id: other, name: 'Plan', createdAt: '', path: '' });
        http
          .expectOne(`/api/boards/${other}/membership/me`)
          .flush({ boardId: other, role: 'editor' });
        await fixture.whenStable();
        fixture.detectChanges();

        expect(component.role()).toBe('editor');
        expect(canvas()!.hasAttribute('readonly')).toBe(false);
      });
    });

    describe('a role that cannot be read', () => {
      const membership = `/api/boards/${uuid}/membership/me`;
      const banner = () =>
        fixture.nativeElement.querySelector('.role-unreadable') as HTMLElement | null;
      const retry = () => banner()!.querySelector('button') as HTMLButtonElement;
      const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
      };
      const fail = async () => {
        http.expectOne(membership).flush(null, { status: 502, statusText: 'Bad Gateway' });
        await settle();
      };
      const open = async () => {
        fixture.componentRef.setInput('boardId', uuid);
        fixture.detectChanges();
        await fixture.whenStable();
        http
          .expectOne(`/api/boards/${uuid}`)
          .flush({ id: uuid, name: 'Retro', createdAt: '', path: '' });
        await fail();
      };

      it('leaves the board not editable and says so, until a retry answers', async () => {
        await open();

        expect(canvas()!.hasAttribute('readonly')).toBe(true);
        expect(banner()!.getAttribute('role')).toBe('alert');
        expect(banner()!.textContent).toContain('could not be read');
        expect(bar().querySelector('.title-button')).toBeNull();
        const started = canvas();

        retry().click();
        await settle();

        // While it is asked again the board stays as it is, and a second press asks nothing more.
        expect(canvas()).toBe(started);
        expect(canvas()!.hasAttribute('readonly')).toBe(true);
        expect(retry().disabled).toBe(true);
        component.retryRole();
        http.expectOne(membership).flush({ boardId: uuid, role: 'editor' });
        await settle();

        expect(canvas()).toBe(started);
        expect(canvas()!.hasAttribute('readonly')).toBe(false);
        expect(banner()).toBeNull();
        expect(bar().querySelector('.title-button')).toBeTruthy();
      });

      it('can be retried again after a retry that fails too', async () => {
        await open();

        retry().click();
        await fail();

        expect(canvas()!.hasAttribute('readonly')).toBe(true);
        expect(retry().disabled).toBe(false);
        retry().click();
        http.expectOne(membership).flush({ boardId: uuid, role: 'viewer' });
        await settle();

        expect(banner()).toBeNull();
        expect(canvas()!.hasAttribute('readonly')).toBe(true);
      });

      it('is forgotten when another board is shown', async () => {
        await open();

        fixture.componentRef.setInput('boardId', 'default');
        await settle();

        expect(banner()).toBeNull();
        expect(canvas()!.hasAttribute('readonly')).toBe(false);
      });
    });

    it('asks nothing for a room that is no stored board', async () => {
      fixture.componentRef.setInput('boardId', 'default');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      http.expectNone('/api/boards/default/membership/me');
      expect(canvas()).toBeTruthy();
    });
  });

  describe('a template chosen when the board was created', () => {
    const uuid = '0197a8d2-1c3e-7a10-8000-000000000002';
    const SCENE = '{"type":"excalidraw","version":2,"elements":[]}';
    let importFile: ReturnType<typeof vi.fn>;

    /** Opens a new stored board the way the board list does: the template travels in the history state. */
    const openNewBoard = async (
      state: unknown = { templateId: 't1' },
      role = 'owner',
      starterTemplateId: string | null = null,
    ) => {
      TestBed.inject(Location).replaceState('/', '', state);
      fixture = TestBed.createComponent(Board);
      component = fixture.componentInstance;
      fixture.componentRef.setInput('boardId', uuid);
      fixture.detectChanges();
      await fixture.whenStable();
      http
        .expectOne(`/api/boards/${uuid}`)
        .flush({ id: uuid, name: 'New', createdAt: '', path: '', starterTemplateId });
      http.expectOne(`/api/boards/${uuid}/membership/me`).flush({ boardId: uuid, role });
      await fixture.whenStable();
      fixture.detectChanges();
      const canvas: HTMLElement & { importFile?: unknown } =
        fixture.nativeElement.querySelector('elysion-canvas');
      importFile = vi.fn().mockResolvedValue(3);
      canvas.importFile = importFile;
      return canvas;
    };

    const connect = async (canvas: HTMLElement) => {
      canvas.dispatchEvent(new CustomEvent('ready'));
      canvas.dispatchEvent(new CustomEvent('status', { detail: { status: 'connected' } }));
      fixture.detectChanges();
      await fixture.whenStable();
    };

    it('writes the template into the canvas once it is connected, and only once', async () => {
      const canvas = await openNewBoard();

      await connect(canvas);
      http.expectOne('/api/templates/t1?language=en').flush({ id: 't1', scene: SCENE });
      await fixture.whenStable();

      expect(importFile).toHaveBeenCalledOnce();
      const blob = importFile.mock.calls[0][0] as Blob;
      expect(await blob.text()).toBe(SCENE);

      // A reconnect does not apply it again, and a reload finds no marker in the history any more.
      canvas.dispatchEvent(new CustomEvent('status', { detail: { status: 'disconnected' } }));
      await connect(canvas);
      http.expectNone('/api/templates/t1?language=en');
      expect(importFile).toHaveBeenCalledOnce();
      expect(
        (TestBed.inject(Location).getState() as Record<string, unknown>)['templateId'],
      ).toBeUndefined();
    });

    it('waits for the connection', async () => {
      await openNewBoard();

      http.expectNone('/api/templates/t1?language=en');
      expect(importFile).not.toHaveBeenCalled();
    });

    it('does nothing for a board opened without a template, as everybody else does', async () => {
      const canvas = await openNewBoard({});

      await connect(canvas);

      http.expectNone('/api/templates/t1?language=en');
      expect(importFile).not.toHaveBeenCalled();
    });

    describe('the starter template of the sample board (#960)', () => {
      const take = `/api/boards/${uuid}/starter-template`;

      it('takes it off the board once connected and writes it into the canvas', async () => {
        const canvas = await openNewBoard({}, 'owner', 't1');

        http.expectNone(take);
        await connect(canvas);
        const request = http.expectOne(take);
        expect(request.request.method).toBe('DELETE');
        request.flush({ templateId: 't1' });
        await fixture.whenStable();
        fixture.detectChanges();
        http.expectOne('/api/templates/t1?language=en').flush({ id: 't1', scene: SCENE });
        await fixture.whenStable();

        expect(importFile).toHaveBeenCalledOnce();
        expect(await (importFile.mock.calls[0][0] as Blob).text()).toBe(SCENE);
        canvas.dispatchEvent(new CustomEvent('status', { detail: { status: 'disconnected' } }));
        await connect(canvas);
        http.expectNone(take);
      });

      it('applies nothing when somebody else took it first', async () => {
        const canvas = await openNewBoard({}, 'editor', 't1');

        await connect(canvas);
        http.expectOne(take).flush(null, { status: 204, statusText: 'No Content' });
        await fixture.whenStable();

        http.expectNone('/api/templates/t1?language=en');
        expect(importFile).not.toHaveBeenCalled();
      });

      it('is left to a writer: a viewer does not ask for it', async () => {
        const canvas = await openNewBoard({}, 'viewer', 't1');

        await connect(canvas);

        http.expectNone(take);
      });
    });

    describe('the introduction on the sample board (#1311)', () => {
      const shown = () => fixture.componentInstance.introductionShown();
      /** Renders the card, which is loaded when it is first shown. */
      const card = async () => {
        await (await fixture.getDeferBlocks())[0]?.render(DeferBlockState.Complete);
        await fixture.whenStable();
        return fixture.nativeElement.querySelector('app-introduction-card') as HTMLElement | null;
      };
      const button = (name: string) =>
        [...fixture.nativeElement.querySelectorAll('app-introduction-card button')].find(
          (b: HTMLButtonElement) => b.textContent?.trim() === name,
        ) as HTMLButtonElement;

      it('is offered to an editor while the board has its starter template, and still after it was taken', async () => {
        await openNewBoard({}, 'editor', 't1');
        expect((await card())?.textContent).toContain('Start the introduction');

        fixture.destroy();
        await openNewBoard({}, 'editor', null);
        expect(shown()).toBe(true);
      });

      it("is offered on the board of the board list's hint", async () => {
        TestBed.inject(SampleBoard).hintBoardId.set(uuid);
        await openNewBoard({}, 'owner', null);
        expect(shown()).toBe(true);
      });

      it('is not offered on any other board', async () => {
        TestBed.inject(SampleBoard).hintBoardId.set('another');
        await openNewBoard({}, 'owner', null);
        expect(shown()).toBe(false);
      });

      it('is never shown to a viewer, not even when the role changes during it', async () => {
        await openNewBoard({}, 'viewer', 't1');
        expect(shown()).toBe(false);
        expect(localStorage.getItem('elysion.introduction')).toBeNull();

        fixture.destroy();
        const canvas = await openNewBoard({}, 'editor', 't1');
        expect(shown()).toBe(true);
        canvas.dispatchEvent(new CustomEvent('role', { detail: { role: 'viewer' } }));
        expect(shown()).toBe(false);
      });

      it('stops the timer and goes to a new board when the card asks for it', async () => {
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
        const canvas = await openNewBoard({}, 'owner', 't1');
        const stopTimer = vi.fn().mockResolvedValue(undefined);
        Object.assign(canvas, { stopTimer });
        await card();
        button('Start the introduction').click();
        for (const kind of [
          'note-added',
          'text-edited',
          'view-moved',
          'element-moved',
          'connected',
        ]) {
          canvas.dispatchEvent(new CustomEvent('useraction', { detail: { kind } }));
        }
        const timer = (state: object | null) =>
          canvas.dispatchEvent(new CustomEvent('timer', { detail: { state } }));
        timer(null);
        await fixture.whenStable();
        timer({
          durationMs: 60_000,
          startedAt: Date.now(),
          pausedAt: null,
          remainingAtPauseMs: null,
          startedBy: { id: 'u', name: 'Ada' },
        });
        await fixture.whenStable();

        button('Stop the timer').click();
        expect(stopTimer).toHaveBeenCalledOnce();

        button('Next').click();
        await fixture.whenStable();
        button('Skip').click(); // the voting step
        await fixture.whenStable();
        button('Next').click(); // the sharing step
        await fixture.whenStable();
        button('New board').click();
        expect(navigate).toHaveBeenCalledWith('/', { state: { newBoard: true } });
      });

      it('goes on with what the canvas says the person did', async () => {
        const canvas = await openNewBoard({}, 'owner', 't1');
        await card();
        button('Start the introduction').click();
        canvas.dispatchEvent(new CustomEvent('useraction', { detail: { kind: 'note-added' } }));
        await fixture.whenStable();

        expect((await card())?.textContent).toContain('Step 2 of 7');
      });

      it('starts from the canvas menu on an own board, from any state', async () => {
        const canvas = await openNewBoard({}, 'editor', null);
        expect(canvas.hasAttribute('introduction')).toBe(true);
        expect(shown()).toBe(false);
        const choose = async () => {
          canvas.dispatchEvent(new CustomEvent('introduction', { detail: {} }));
          await fixture.whenStable();
          return (await card())?.textContent;
        };

        expect(await choose()).toContain('Step 1 of 6');
        canvas.dispatchEvent(new CustomEvent('useraction', { detail: { kind: 'note-added' } }));
        await fixture.whenStable();
        expect((await card())?.textContent).toContain('Step 2 of 6');
        expect(await choose()).toContain('Step 1 of 6'); // while it runs
        button('End').click();
        await fixture.whenStable();
        expect(shown()).toBe(false);
        expect(await choose()).toContain('Step 1 of 6'); // after an end
      });

      it('does not ask a canvas of a viewer for the menu item, nor start for one', async () => {
        const canvas = await openNewBoard({}, 'viewer', null);
        expect(canvas.hasAttribute('introduction')).toBe(false);
        canvas.dispatchEvent(new CustomEvent('introduction', { detail: {} }));
        expect(localStorage.getItem('elysion.introduction')).toBeNull();
      });

      describe('in the voting step', () => {
        const session = (change: object = {}) => ({
          id: 'v1',
          name: 'Voting',
          votesPerPerson: 5,
          status: 'open',
          named: false,
          startedBy: { id: 'u', name: 'Ada' },
          myVotes: 0,
          ...change,
        });
        let canvas: HTMLElement;
        let endVoting: ReturnType<typeof vi.fn>;
        const voting = async (detail: object | null) => {
          canvas.dispatchEvent(new CustomEvent('voting', { detail: { session: detail } }));
          await fixture.whenStable();
        };
        /** The canvas asks the server for the voting, as it does after every connection. */
        const ask = async (answer: object | null) => {
          const { votingApi } = canvas as unknown as { votingApi: BoardVotingApi };
          const asked = votingApi.get();
          http.expectOne((request) => request.url.endsWith('/voting')).flush(answer);
          await asked;
          await fixture.whenStable();
        };
        const text = async () => (await card())?.textContent?.replace(/\s+/g, ' ');

        beforeEach(async () => {
          localStorage.setItem(
            'elysion.introduction',
            JSON.stringify({ boardId: uuid, stepId: 'voting', status: 'running', reached: [] }),
          );
          canvas = await openNewBoard({}, 'owner', 't1');
          endVoting = vi.fn().mockResolvedValue(undefined);
          Object.assign(canvas, { endVoting });
          await card();
          await voting(null); // what the canvas says before it has asked
        });

        it('ends the voting that was started in it when the card asks for it', async () => {
          await ask(null);
          await voting(session());
          button('Skip').click();
          await fixture.whenStable();

          button('End the voting').click();

          expect(endVoting).toHaveBeenCalledOnce();
        });

        it('leaves another voting alone that took its place meanwhile', async () => {
          await ask(null);
          await voting(session());
          button('Skip').click();
          await fixture.whenStable();

          // Before the card is told.
          canvas.dispatchEvent(
            new CustomEvent('voting', { detail: { session: session({ id: 'v2' }) } }),
          );
          button('End the voting').click();

          expect(endVoting).not.toHaveBeenCalled();
        });

        it('takes a voting that the server already had as found, not as started', async () => {
          await ask(session());
          await voting(session());

          expect(await text()).toContain('already has a voting');
        });

        it('does not take the nothing of a new connection for the end of the voting', async () => {
          await ask(null);
          await voting(session());
          canvas.dispatchEvent(new CustomEvent('status', { detail: { status: 'disconnected' } }));
          await voting(null);
          expect(await text()).toContain('Give a vote');

          await ask(null);
          expect(await text()).toContain('Done: Try a voting');
        });
      });
    });

    it('tells the user when the template cannot be applied', async () => {
      const canvas = await openNewBoard();

      await connect(canvas);
      http
        .expectOne('/api/templates/t1?language=en')
        .flush(null, { status: 502, statusText: 'Bad Gateway' });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(importFile).not.toHaveBeenCalled();
      expect(fixture.nativeElement.textContent).toContain('The template could not be applied');
    });
  });

  describe('adding a template to the board', () => {
    const SCENE = '{"type":"excalidraw","version":2,"elements":[]}';
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;

    const kanban = { id: 't1', name: 'Kanban' };
    let insertFile: ReturnType<typeof vi.fn>;
    let importFile: ReturnType<typeof vi.fn>;
    let isEmpty: ReturnType<typeof vi.fn>;
    let focus: ReturnType<typeof vi.fn>;

    const stub = () => {
      insertFile = vi.fn().mockResolvedValue(6);
      importFile = vi.fn().mockResolvedValue(6);
      isEmpty = vi.fn().mockReturnValue(false);
      focus = vi.fn();
      Object.assign(canvas(), { insertFile, importFile, isEmpty, focus });
    };
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    const choose = async (template = kanban) => {
      const done = component.addTemplate(template);
      http
        .expectOne(`/api/templates/${template.id}?language=en`)
        .flush({ id: template.id, scene: SCENE });
      await done;
      await settle();
    };
    const dialog = () =>
      fixture.nativeElement.querySelector('[role="alertdialog"]') as HTMLElement | null;
    const button = (name: string) =>
      [...dialog()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
    const text = async (call: unknown[]) => (call[0] as Blob).text();

    it('adds the template to an empty board without a question', async () => {
      stub();
      isEmpty.mockReturnValue(true);

      await choose();

      expect(dialog()).toBeNull();
      expect(insertFile).toHaveBeenCalledOnce();
      expect(insertFile.mock.calls[0]).toHaveLength(1);
      expect(await text(insertFile.mock.calls[0])).toBe(SCENE);
    });

    it('asks on a board with content, naming the template, and changes nothing before the answer', async () => {
      stub();

      await choose();

      expect(dialog()!.getAttribute('aria-label')).toBe('Add a template');
      expect(dialog()!.textContent).toContain('“Kanban”');
      expect(dialog()!.textContent).toContain('replaces the content and the agenda of the board');
      expect([...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
        'Add beside',
        'Replace board',
        'Cancel',
      ]);
      expect(document.activeElement).toBe(button('Add beside'));
      expect(insertFile).not.toHaveBeenCalled();
      expect(importFile).not.toHaveBeenCalled();
    });

    it('adds beside the content on "Add beside"', async () => {
      stub();
      await choose();

      button('Add beside').click();
      await settle();

      expect(insertFile).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), { beside: true });
      expect(await text(insertFile.mock.calls[0])).toBe(SCENE);
      expect(importFile).not.toHaveBeenCalled();
      expect(focus).toHaveBeenCalled();
      expect(dialog()).toBeNull();
    });

    it('replaces the board and its agenda on "Replace board"', async () => {
      stub();
      await choose();

      button('Replace board').click();
      await settle();

      expect(importFile).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), {
        replaceAgenda: true,
      });
      expect(await text(importFile.mock.calls[0])).toBe(SCENE);
      expect(insertFile).not.toHaveBeenCalled();
      expect(dialog()).toBeNull();
    });

    for (const [how, cancel] of [
      ['Cancel', () => button('Cancel').click()],
      [
        'Escape',
        () =>
          button('Add beside').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
          ),
      ],
    ] as const) {
      it(`changes nothing on ${how} and gives the focus back to the board`, async () => {
        stub();
        await choose();

        cancel();
        await settle();

        expect(dialog()).toBeNull();
        expect(insertFile).not.toHaveBeenCalled();
        expect(importFile).not.toHaveBeenCalled();
        expect(focus).toHaveBeenCalledOnce();
      });
    }

    it('shows why an answer was refused, as during an open voting', async () => {
      stub();
      const refusal = 'The voting “Next” is open. The board can be changed again when it ends.';
      insertFile.mockRejectedValue(new Error(refusal));
      importFile.mockRejectedValue(new Error(refusal));

      for (const answer of ['beside', 'replace'] as const) {
        await choose();
        await component.answerTemplate(answer);
        expect(component.notice()).toBe(refusal);
      }
    });

    it('asks only one question at a time: the latest of a template and a file', async () => {
      stub();
      await choose();

      component.chooseImport(new File(['{}'], 'plan.excalidraw'));
      await settle();
      expect(component.pendingTemplate()).toBeNull();

      await choose();
      expect(component.pendingImport()).toBeNull();
      expect(fixture.nativeElement.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    });

    it('drops the question when another board is shown', async () => {
      stub();
      await choose();

      fixture.componentRef.setInput('boardId', 'another');

      expect(component.pendingTemplate()).toBeNull();
    });

    it('says so when the canvas is not ready, without asking for the template', async () => {
      await component.addTemplate(kanban);

      http.expectNone('/api/templates/t1?language=en');
      expect(component.notice()).toBe('The canvas is not ready yet.');
    });

    it('says so when the template cannot be fetched', async () => {
      stub();

      const done = component.addTemplate(kanban);
      http
        .expectOne('/api/templates/t1?language=en')
        .flush(null, { status: 502, statusText: 'Bad Gateway' });
      await done;

      expect(component.notice()).toBe('The template could not be added.');
    });
  });

  describe('saving the board as a template', () => {
    const SCENE = '{"type":"excalidraw","version":2,"elements":[{}]}';
    const canvas = () => fixture.nativeElement.querySelector('elysion-canvas') as HTMLElement;
    const form = () => fixture.nativeElement.querySelector('form.save-template') as HTMLFormElement;
    const field = (name: string) => form().querySelector(`[name="${name}"]`) as HTMLInputElement;
    const type = async (name: string, value: string) => {
      field(name).value = value;
      field(name).dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const submit = async () => {
      form().dispatchEvent(new Event('submit'));
      await fixture.whenStable();
    };
    let exportBoard: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      exportBoard = vi.fn().mockResolvedValue(new Blob([SCENE]));
      (canvas() as unknown as { exportBoard: unknown }).exportBoard = exportBoard;
    });

    const open = async (selectionOnly = false) => {
      component.startSaveTemplate(selectionOnly);
      fixture.detectChanges();
      await fixture.whenStable();
    };

    it('asks for a name and a description, and starts with the board or selection', async () => {
      await open();
      expect(form()).toBeTruthy();
      expect(field('template-name').value).toBe('Board');

      component.cancelSaveTemplate();
      await open(true);
      expect(field('template-name').value).toBe('Selection');
    });

    it('exports the scene and stores it as the user template', async () => {
      await open();
      await type('template-name', '  Planning  ');
      await type('template-description', 'A start');

      await submit();
      const request = http.expectOne('/api/templates');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({
        name: 'Planning',
        description: 'A start',
        scene: SCENE,
      });
      request.flush({ id: 't9' });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(exportBoard).toHaveBeenCalledWith('excalidraw', { selectionOnly: false });
      expect(form()).toBeNull();
      expect(component.notice()).toBe('Saved the template “Planning”.');
    });

    it('saves only the selection when asked to', async () => {
      await open(true);

      await submit();
      http.expectOne('/api/templates').flush({ id: 't9' });
      await fixture.whenStable();

      expect(exportBoard).toHaveBeenCalledWith('excalidraw', { selectionOnly: true });
    });

    it('does not save without a name', async () => {
      await open();
      await type('template-name', '   ');

      await submit();
      fixture.detectChanges();

      http.expectNone('/api/templates');
      expect(form().textContent).toContain('Give the template a name.');
    });

    it('says so when there is nothing to save, and closes the form', async () => {
      exportBoard.mockResolvedValue(null);
      await open(true);

      await submit();
      fixture.detectChanges();

      http.expectNone('/api/templates');
      expect(component.notice()).toBe('Nothing is selected.');
      expect(form()).toBeNull();
    });

    it('keeps the form with what was typed when saving fails, and allows a retry', async () => {
      await open();
      await type('template-name', 'Planning');

      await submit();
      http.expectOne('/api/templates').flush(null, { status: 502, statusText: 'Bad Gateway' });
      await fixture.whenStable();
      fixture.detectChanges();

      expect(form().textContent).toContain('could not be saved');
      expect(field('template-name').value).toBe('Planning');
      await submit();
      http.expectOne('/api/templates').flush({ id: 't9' });
    });
  });
});
