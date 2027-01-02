import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LOCALE_ID } from '@angular/core';
import { Location } from '@angular/common';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { BoardInfo } from '../board/board-api';
import type { CanvasElement } from '../board/canvas-element';
import type { RoomInfo } from '../board/room-api';
import type { TemplateInfo } from '../board/template-api';
import type { FakeSession } from '../auth/testing';
import { FAKE_USER, provideFakeSession } from '../auth/testing';
import { SessionService } from '../auth/session.service';
import { BoardList, boardInitials, boardTint, sortBoards } from './board-list';
import { RoomPdfExporter } from './room-pdf-export';
import { ThumbnailUploader } from '../board/thumbnail-uploader';
import { SampleBoard } from './sample-board';
import { TemplatePreviews } from './template-preview';

const board = (
  id: string,
  name: string,
  createdAt = '2026-10-05T10:00:00Z',
  roomId: string | null = null,
): BoardInfo => ({
  id,
  name,
  createdAt,
  roomId,
  path: `/board/${id}`,
});

const NO_CONTENT = { status: 204, statusText: 'No Content' };

const TEMPLATES: TemplateInfo[] = [
  {
    id: 't-retro',
    name: 'Retrospective',
    description: 'Three columns.',
    isBuiltIn: true,
    createdAt: '2026-10-06T00:00:00Z',
    group: 'retrospectives',
  },
  {
    id: 't-kanban',
    name: 'Kanban',
    description: 'To do, Doing, Done.',
    isBuiltIn: true,
    createdAt: '2026-10-06T00:00:00Z',
    group: 'basics',
  },
];

describe('boardInitials', () => {
  it.each([
    ['Sprint review', 'SR'],
    ['Retro', 'RE'],
    ['  q3   planning board ', 'QP'],
    ['x', 'X'],
    ['   ', '?'],
  ])('turns %j into %j', (name, initials) => {
    expect(boardInitials(name)).toBe(initials);
  });
});

describe('boardTint', () => {
  it('is stable for a board and always one of the node tokens', () => {
    expect(boardTint('b1')).toBe(boardTint('b1'));
    expect(boardTint('some-guid')).toMatch(/^var\(--c-node-[a-z]+\)$/);
  });

  it('differs between boards', () => {
    const tints = new Set(['a', 'b', 'c', 'd', 'e'].map(boardTint));
    expect(tints.size).toBeGreaterThan(1);
  });
});

describe('sortBoards', () => {
  const a = {
    ...board('a', 'beta', '2026-10-01T00:00:00Z'),
    lastOpenedAt: '2026-10-09T00:00:00Z',
  };
  const b = {
    ...board('b', 'Alpha', '2026-10-02T00:00:00Z'),
    isFavorite: true,
  };
  const c = {
    ...board('c', 'gamma', '2026-10-03T00:00:00Z'),
    lastOpenedAt: '2026-10-10T00:00:00Z',
  };
  const ids = (boards: BoardInfo[]) => boards.map((x) => x.id);

  it('puts the newest first', () => {
    expect(ids(sortBoards([a, b, c], 'newest', false))).toEqual(['c', 'b', 'a']);
  });

  it('sorts by name ignoring case', () => {
    expect(ids(sortBoards([c, a, b], 'name', false))).toEqual(['b', 'a', 'c']);
  });

  it('puts the last opened first and the never opened last', () => {
    expect(ids(sortBoards([a, b, c], 'opened', false))).toEqual(['c', 'a', 'b']);
  });

  it('puts the last changed first and counts a board without a time with its creation', () => {
    const saved = { ...a, contentUpdatedAt: '2026-10-08T00:00:00+00:00' };
    const savedBefore = { ...c, contentUpdatedAt: '2026-10-01T12:00:00+00:00' };

    // `b` was never saved and was made on 10-02.
    expect(ids(sortBoards([savedBefore, b, saved], 'changed', false))).toEqual(['a', 'b', 'c']);
  });

  it('floats the starred boards to the top when asked to', () => {
    expect(ids(sortBoards([a, b, c], 'newest', true))).toEqual(['b', 'c', 'a']);
  });
});

describe('BoardList', () => {
  let fixture: ComponentFixture<BoardList>;
  let http: HttpTestingController;
  let router: Router;
  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent ?? '';
  const click = async (selector: string) => {
    (el().querySelector(selector) as HTMLElement).click();
    await fixture.whenStable();
  };
  const type = async (value: string) => {
    const input = el().querySelector('input:not([type="search"])') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const submit = async () => {
    (el().querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [BoardList],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideFakeSession(),
        // The pictures need the canvas bundle, which the unit tests do not load; template-preview.spec.ts covers the real one.
        {
          provide: TemplatePreviews,
          useValue: {
            urlOf: (id: string) => Promise.resolve(`blob:preview-${id}`),
          },
        },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(BoardList);
    await fixture.whenStable();
  });

  afterEach(() => {
    http.match((r) => r.url.endsWith('/invitations')).forEach((r) => r.flush([]));
    // The first run asks for the sample board (#960); tests that do not look at it answer that there is none.
    http.match('/api/boards/sample').forEach((r) => r.flush(null, NO_CONTENT));
    // An empty overview asks for the templates; tests that do not look at them leave it open.
    http.match((r) => r.url.endsWith('/templates')).forEach((r) => r.flush([]));
    http.verify();
  });

  /** Answers the two requests the page makes when it loads: the boards and the rooms. */
  const respondWith = async (boards: BoardInfo[], rooms: RoomInfo[] = []) => {
    http.expectOne('/api/boards').flush(boards);
    http.expectOne('/api/rooms').flush(rooms);
    await fixture.whenStable();
  };

  it('says it is loading until the boards arrive', () => {
    expect(el().querySelector('.message[role="status"]')?.textContent).toContain('Loading boards');
    http.expectOne('/api/boards').flush([]);
    http.expectOne('/api/rooms').flush([]);
  });

  it('lists the boards in the order the API sent them, each linking to its board', async () => {
    await respondWith([board('b2', 'Sprint review'), board('b1', 'Retro')]);

    const cards = [...el().querySelectorAll('a.board-card')] as HTMLAnchorElement[];
    expect(cards.map((card) => card.querySelector('.board-name')?.textContent)).toEqual([
      'Sprint review',
      'Retro',
    ]);
    expect(cards.map((card) => card.getAttribute('href'))).toEqual(['/board/b2', '/board/b1']);
    expect(cards[0].textContent).toContain('Oct 5, 2026');
  });

  describe('the date on a card', () => {
    const dates = () => el().querySelector('ul.boards .board-date')?.textContent?.trim();
    const choose = async (sort: string) => {
      const select = el().querySelector('select[name="sort"]') as HTMLSelectElement;
      select.value = sort;
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };
    const used: BoardInfo = {
      ...board('b1', 'Retro', '2026-10-05T10:00:00Z'),
      contentUpdatedAt: '2026-10-08T10:00:00Z',
      lastOpenedAt: '2026-10-09T10:00:00Z',
    };

    it('says when the board was changed, whatever the order, and when it was opened in that order', async () => {
      await respondWith([used]);

      expect(dates()).toBe('Changed Oct 8, 2026');
      await choose('changed');
      expect(dates()).toBe('Changed Oct 8, 2026');
      await choose('opened');
      expect(dates()).toMatch(/^Opened Oct 9, 2026/);
    });

    it('says when the board was created while it was never saved', async () => {
      await respondWith([{ ...board('b1', 'Retro'), contentUpdatedAt: null }]);

      expect(dates()).toBe('Created Oct 5, 2026');
    });
  });

  it('jumps to the search with /', async () => {
    await respondWith([board('b1', 'Retro')]);
    document.body.appendChild(el());

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));

    expect(document.activeElement).toBe(el().querySelector('#board-search'));
    el().remove();
  });

  describe('a board card', () => {
    beforeEach(async () => {
      await respondWith([
        board('b2', 'Sprint review'),
        board('b1', 'Q3 planning with the whole team'),
      ]);
    });

    it('is one link with a preview, the name with a title, and the date', () => {
      const items = [...el().querySelectorAll('.board-item')];

      expect(items).toHaveLength(2);
      for (const item of items) {
        expect(item.querySelectorAll('a')).toHaveLength(1);
        expect(item.querySelector('a .board-preview')).not.toBeNull();
        expect(item.querySelector('a .board-date')?.textContent).toContain('Oct 5, 2026');
      }
      expect(items[0].querySelector('.board-preview')?.textContent?.trim()).toBe('SR');
      expect(items[1].querySelector('.board-name')?.getAttribute('title')).toBe(
        'Q3 planning with the whole team',
      );
    });

    it('keeps Duplicate and Delete as labelled icon buttons outside the link', () => {
      const item = el().querySelector('.board-item') as HTMLElement;
      const buttons = [...item.querySelectorAll('.board-actions button')];

      expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Duplicate the board Sprint review',
        'Delete the board Sprint review',
      ]);
      expect(buttons.every((b) => !b.closest('a'))).toBe(true);
    });
  });

  describe('the picture of a card (#729)', () => {
    it('shows the picture for a board that has one, and the initials for one that has none', async () => {
      await respondWith([
        {
          ...board('b2', 'Sprint review'),
          hasThumbnail: true,
          thumbnailUpdatedAt: '2026-10-10T10:00:00Z',
        },
        board('b1', 'Plain board'),
      ]);

      const [withPicture, without] = [...el().querySelectorAll('.board-item')];

      expect(withPicture.querySelector('app-board-thumbnail')).not.toBeNull();
      expect(without.querySelector('app-board-thumbnail')).toBeNull();
      expect(without.querySelector('.board-preview')?.textContent?.trim()).toBe('PB');
      // The picture is fetched once its card is in view (here at once: the test browser has no IntersectionObserver or shows all).
      for (const request of http.match((r) => r.url === '/api/boards/b2/thumbnail')) {
        request.flush(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
      }
    });
  });

  describe('the picture of the board just left (#1016)', () => {
    it('gives only the card of that board a picture when its upload finishes after the list loaded', async () => {
      await respondWith([
        board('b1', 'Just left'),
        {
          ...board('b2', 'Other'),
          hasThumbnail: true,
          thumbnailUpdatedAt: '2026-10-10T10:00:00Z',
        },
      ]);
      const answerPictures = () =>
        http
          .match((r) => r.url.endsWith('/thumbnail'))
          .map((r) => {
            r.flush(
              new Blob([new Uint8Array([137, 80, 78, 71])], {
                type: 'image/png',
              }),
            );
            return r.request.url;
          });
      answerPictures();
      const cards = () => [...el().querySelectorAll('.board-item')];
      expect(cards()[0].querySelector('app-board-thumbnail')).toBeNull();

      // The upload of the board just left finishes now.
      const picture = new Blob([new Uint8Array([137, 80, 78, 71])], {
        type: 'image/png',
      });
      const saving = TestBed.inject(ThumbnailUploader).save('b1', {
        exportThumbnail: async () => picture,
      } as unknown as CanvasElement);
      await new Promise((resolve) => setTimeout(resolve));
      http.expectOne('/api/boards/b1/thumbnail').flush(null);
      await saving;
      fixture.detectChanges();
      await fixture.whenStable();

      expect(cards()[0].querySelector('app-board-thumbnail')).not.toBeNull();
      // Only the card of that board asks for a picture; the other keeps its own.
      expect(answerPictures()).toEqual(['/api/boards/b1/thumbnail']);
    });

    it.each([
      ['has no picture yet', {}],
      [
        'has the picture before',
        { hasThumbnail: true, thumbnailUpdatedAt: '2026-10-10T10:00:00Z' },
      ],
    ])(
      'fetches the new picture when its upload finishes while the list is loading and the answer %s (#1214)',
      async (_, listed) => {
        const picture = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
        const saving = TestBed.inject(ThumbnailUploader).save('b1', {
          exportThumbnail: async () => picture,
        } as unknown as CanvasElement);
        await new Promise((resolve) => setTimeout(resolve));
        http.expectOne('/api/boards/b1/thumbnail').flush(null);
        await saving;

        await respondWith([{ ...board('b1', 'Just left'), ...listed }, board('b2', 'Other')]);

        const cards = [...el().querySelectorAll('.board-item')];
        expect(cards[0].querySelector('app-board-thumbnail')).not.toBeNull();
        expect(cards[1].querySelector('app-board-thumbnail')).toBeNull();
        const request = http.expectOne((r) => r.url === '/api/boards/b1/thumbnail');
        expect(request.request.params.get('v')).not.toBe('2026-10-10T10:00:00Z');
        request.flush(picture);
      },
    );
  });

  it('shows an empty state with a way to create the first board', async () => {
    await respondWith([]);

    expect(text()).toContain('No boards yet');
    expect(el().querySelector('.boards')).toBeNull();
    expect((el().querySelector('.create-first') as HTMLElement).textContent).toContain(
      'Create your first board',
    );
  });

  describe('the New board button in the header', () => {
    const headerButton = () =>
      el().querySelector<HTMLButtonElement>('.page-header button.new-board');

    it('is there while the boards load', () => {
      expect(headerButton()?.getAttribute('aria-label')).toBe('New board');
      http.expectOne('/api/boards').flush([]);
      http.expectOne('/api/rooms').flush([]);
    });

    it('is there in the empty state, which keeps a secondary button that does the same', async () => {
      await respondWith([]);
      expect(headerButton()).not.toBeNull();

      await click('.create-first');
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await fixture.whenStable();

      expect(el().querySelector('form')).not.toBeNull();
    });

    it('is there with boards and while the form is open, and opens the form', async () => {
      await respondWith([board('b1', 'Retro')]);
      expect(el().querySelector('.page-title .new-board')).toBeNull();

      await click('.page-header button.new-board');
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await fixture.whenStable();

      expect(el().querySelector('form')).not.toBeNull();
      expect(headerButton()).not.toBeNull();
    });

    it('is there when the boards could not be loaded', async () => {
      http.expectOne('/api/boards').flush('', { status: 502, statusText: 'Bad Gateway' });
      http.expectOne('/api/rooms').flush([]);
      await fixture.whenStable();

      expect(headerButton()).not.toBeNull();
    });

    it('leaves a form that is already open as it is', async () => {
      await respondWith([board('b1', 'Retro')]);
      await click('.new-board');
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await type('Typed name');

      await click('.new-board');

      expect((el().querySelector('input:not([type="search"])') as HTMLInputElement).value).toBe(
        'Typed name',
      );
    });
  });

  it('shows how many boards there are in the title row', async () => {
    await respondWith([board('b2', 'Sprint review'), board('b1', 'Retro')]);
    expect(el().querySelector('.board-count')?.textContent?.trim()).toBe('2 boards');
  });

  it('says "1 board" for a single board', async () => {
    await respondWith([board('b1', 'Retro')]);
    expect(el().querySelector('.board-count')?.textContent?.trim()).toBe('1 board');
  });

  it('shows an error with a retry when the boards cannot be loaded', async () => {
    http.expectOne('/api/boards').flush('', { status: 502, statusText: 'Bad Gateway' });
    http.expectOne('/api/rooms').flush([]);
    await fixture.whenStable();

    expect(el().querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');

    await click('.message.error button');
    await respondWith([board('b1', 'Retro')]);

    expect(text()).toContain('Retro');
    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  describe('arriving with a request for a new board (#1312)', () => {
    const arrive = async (state: Record<string, unknown>) => {
      TestBed.inject(Location).replaceState('/', '', state);
      fixture.destroy();
      http.match(() => true); // the requests of the page made before
      fixture = TestBed.createComponent(BoardList);
      await fixture.whenStable();
      await respondWith([]);
    };

    it('opens the New board dialog once', async () => {
      await arrive({ newBoard: true });

      expect(el().querySelector('[role="dialog"]')).not.toBeNull();
      expect((TestBed.inject(Location).getState() as Record<string, unknown>)['newBoard']).toBe(
        undefined,
      );
    });

    it('does not open it otherwise', async () => {
      await arrive({});

      expect(el().querySelector('[role="dialog"]')).toBeNull();
    });
  });

  describe('the focus after the New board dialog is closed', () => {
    const closeFrom = async (selector: string) => {
      await respondWith([]);
      http.match((r) => r.url.endsWith('/templates')).forEach((r) => r.flush(TEMPLATES));
      await fixture.whenStable();
      document.body.appendChild(el());
      (el().querySelector(selector) as HTMLElement).focus();
      await click(selector);
      http.match((r) => r.url.endsWith('/templates')).forEach((r) => r.flush(TEMPLATES));
      await click('.create [type="button"]');
    };

    afterEach(() => el().remove());

    it.each(['.new-board', '.create-first', '.empty-template'])(
      'goes back to what opened it: %s',
      async (selector) => {
        await closeFrom(selector);

        expect(document.activeElement).toBe(el().querySelector(selector));
      },
    );
  });

  describe('creating a board', () => {
    beforeEach(async () => {
      await respondWith([board('b1', 'Retro')]);
      await click('.new-board');
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await fixture.whenStable();
    });

    const radios = () => [...el().querySelectorAll('input[type="radio"]')] as HTMLInputElement[];
    const optionNames = () =>
      [...el().querySelectorAll('.template-option .template-name')].map((n) => n.textContent);

    it('lays the templates out as a radio group of tiles', () => {
      const group = el().querySelector('[role="radiogroup"]') as HTMLElement;

      expect(group.getAttribute('aria-label')).toBe('Start from');
      expect(group.querySelectorAll('label.template-option input[type="radio"]')).toHaveLength(3);
    });

    const headingOf = (element: Element) =>
      el()
        .querySelector(`#${element.closest('[role="group"]')?.getAttribute('aria-labelledby')}`)
        ?.textContent?.trim();

    it('puts the tiles into named groups of the one radio group, Blank first (#1367)', () => {
      const group = el().querySelector('[role="radiogroup"]') as HTMLElement;

      expect(radios().every((radio) => group.contains(radio) && radio.name === 'template')).toBe(
        true,
      );
      expect(radios().map(headingOf)).toEqual(['Basics', 'Basics', 'Retrospectives']);
      expect(optionNames()[0]).toBe('Blank');
    });

    it('chooses a template of another group with the keyboard', async () => {
      // The arrow keys of a browser check the next radio of the name, across the groups, and report a change.
      const retro = radios()[2];
      retro.checked = true;
      retro.dispatchEvent(new Event('change', { bubbles: true }));
      await fixture.whenStable();
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      await submit();
      http.expectOne('/api/boards').flush(board('b9', 'Untitled board'));
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith('/board/b9', { state: { templateId: 't-retro' } });
    });

    it('asks for a name in an inline field, preset to "Untitled board" and focused', () => {
      const input = el().querySelector('input:not([type="search"])') as HTMLInputElement;

      expect(input.value).toBe('Untitled board');
      expect(input.maxLength).toBe(120);
      expect(document.activeElement).toBe(input);
    });

    it('is a modal dialog that closes when the dimmed area around it is clicked', async () => {
      const dialog = el().querySelector('form[role="dialog"]') as HTMLElement;
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.getAttribute('aria-labelledby')).toBe('create-title');
      expect(dialog.closest('.backdrop')).not.toBeNull();

      dialog.click();
      await fixture.whenStable();
      expect(el().querySelector('form')).not.toBeNull();

      (el().querySelector('.backdrop') as HTMLElement).click();
      await fixture.whenStable();
      expect(el().querySelector('form')).toBeNull();
    });

    it('keeps Tab and Shift+Tab inside the dialog', async () => {
      document.body.appendChild(el());
      const input = el().querySelector('#board-name') as HTMLElement;
      const blank = radios()[0];
      const tab = (shiftKey = false) =>
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Tab',
            shiftKey,
            bubbles: true,
            cancelable: true,
          }),
        );

      // The templates are one stop, the last one: the chosen tile.
      blank.focus();
      tab();
      expect(document.activeElement).toBe(input);
      tab(true);
      expect(document.activeElement).toBe(blank);
      el().remove();
    });

    it('closes with Escape also when the focus has fallen to the page', async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await fixture.whenStable();

      expect(el().querySelector('form')).toBeNull();
    });

    it('closes on Escape from a template tile too', async () => {
      (radios()[1] as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await fixture.whenStable();

      expect(el().querySelector('form')).toBeNull();
    });

    it('creates the board with the typed name and opens it', async () => {
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      await type('  Q3 planning  ');
      await submit();

      const request = http.expectOne('/api/boards');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ name: 'Q3 planning' });
      expect(text()).toContain('Creating…');
      request.flush(board('b9', 'Q3 planning'));
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith('/board/b9');
    });

    it('offers Blank, selected, and the templates from the catalog with their descriptions', () => {
      expect(optionNames()).toEqual(['Blank', 'Kanban', 'Retrospective']);
      expect(radios().map((radio) => radio.checked)).toEqual([true, false, false]);
      expect(text()).toContain('Three columns.');
    });

    it('draws a preview picture on every template card; Blank, the first card, has an empty page (#953)', async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      const cards = [...el().querySelectorAll('label.template-option')];

      expect(cards[0].querySelector('.template-picture.blank')).not.toBeNull();
      expect(cards[0].querySelector('img')).toBeNull();
      expect(cards.slice(1).map((c) => c.querySelector('img')?.getAttribute('src'))).toEqual([
        'blob:preview-t-kanban',
        'blob:preview-t-retro',
      ]);
      // The picture is decoration: the name and description are the card's text.
      expect(cards[1].querySelector('.template-picture')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('creates a blank board without a template by default', async () => {
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      await submit();
      http.expectOne('/api/boards').flush(board('b9', 'Untitled board'));
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith('/board/b9');
    });

    it('hands the chosen template to the new board page', async () => {
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      radios()[1].click();
      await fixture.whenStable();
      await submit();
      http.expectOne('/api/boards').flush(board('b9', 'Untitled board'));
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith('/board/b9', {
        state: { templateId: 't-kanban' },
      });
    });

    it('starts blank again when the form is reopened', async () => {
      radios()[1].click();
      await fixture.whenStable();
      await click('button[type="button"].button:not(.primary)'); // Cancel
      await click('.new-board');

      expect(radios().map((radio) => radio.checked)).toEqual([true, false, false]);
    });

    it('does not create a board without a name', async () => {
      await type('   ');
      await submit();

      http.expectNone('/api/boards');
      expect(el().querySelector('[role="alert"]')?.textContent).toContain('Give the board a name');
      expect(el().querySelector('input:not([type="search"])')?.getAttribute('aria-invalid')).toBe(
        'true',
      );
    });

    it('keeps the form and says so when the board cannot be created, and lets the user retry', async () => {
      await submit();
      http.expectOne('/api/boards').flush('', { status: 502, statusText: 'Bad Gateway' });
      await fixture.whenStable();

      expect(el().querySelector('[role="alert"]')?.textContent).toContain('could not be created');
      expect((el().querySelector('input:not([type="search"])') as HTMLInputElement).value).toBe(
        'Untitled board',
      );
      expect((el().querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(
        false,
      );
    });

    it('closes the form on Cancel and on Escape without creating anything', async () => {
      await click('form button[type="button"]'); // Cancel in the form (not the user menu in the header)
      expect(el().querySelector('form')).toBeNull();

      await click('.new-board');
      (el().querySelector('input:not([type="search"])') as HTMLInputElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await fixture.whenStable();

      expect(el().querySelector('form')).toBeNull();
      http.expectNone('/api/boards');
    });
  });

  describe('recently opened and the templates of an empty overview (#952)', () => {
    const opened = (id: string, at: string, roomId: string | null = null): BoardInfo => ({
      ...board(id, `Board ${id}`, '2026-10-05T10:00:00Z', roomId),
      lastOpenedAt: at,
    });
    const recent = () =>
      [...el().querySelectorAll('.recent-card .board-name')].map((n) => n.textContent);

    /** `count` boards, all opened, `b<count>` last. */
    const many = (count: number, roomId: string | null = null) =>
      Array.from({ length: count }, (_, i) =>
        opened(`b${i + 1}`, `2026-10-${String(i + 1).padStart(2, '0')}T00:00:00Z`, roomId),
      );

    it('shows the last six opened boards, newest first', async () => {
      await respondWith([...many(12), board('never', 'Never opened')]);

      expect(el().querySelector('.recent h2')?.textContent).toBe('Recently opened');
      expect(recent()).toEqual([12, 11, 10, 9, 8, 7].map((n) => `Board b${n}`));
    });

    it('is hidden with 12 boards and shown with 13', async () => {
      await respondWith(many(12));
      expect(el().querySelector('.recent')).toBeNull();

      // A board made now joins the list.
      http.expectOne('/api/boards/sample').flush(board('new', 'Welcome'));
      await fixture.whenStable();
      expect(recent()).toHaveLength(6);

      (el().querySelector('button[aria-label="Delete the board Welcome"]') as HTMLElement).click();
      await fixture.whenStable();
      (el().querySelector('[role="alertdialog"] .danger') as HTMLElement).click();
      await fixture.whenStable();
      http.expectOne('/api/boards/new').flush(null, NO_CONTENT);
      await fixture.whenStable();
      expect(el().querySelector('.recent')).toBeNull();
    });

    it('counts the boards of the view, not all boards', async () => {
      fixture.componentRef.setInput('roomId', 'none');
      await fixture.whenStable();
      await respondWith([...many(12), board('roomed', 'In a room', undefined, 'r1')]);

      expect(el().querySelector('.recent')).toBeNull();
    });

    it('is hidden while a search is active', async () => {
      await respondWith(many(13));
      const search = el().querySelector('#board-search') as HTMLInputElement;

      search.value = 'Board b1';
      search.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(el().querySelector('.recent')).toBeNull();

      search.value = '';
      search.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(recent()).toHaveLength(6);
    });

    it('is hidden when no board was opened', async () => {
      await respondWith(Array.from({ length: 13 }, (_, i) => board(`b${i}`, `Board ${i}`)));

      expect(el().querySelector('.recent')).toBeNull();
    });

    it('is hidden when a room is selected', async () => {
      fixture.componentRef.setInput('roomId', 'r1');
      await fixture.whenStable();
      await respondWith(many(13, 'r1'), [
        { id: 'r1', name: 'Team', role: 'Owner', createdAt: '2026-10-01T00:00:00Z' },
      ]);

      expect(el().querySelector('.recent')).toBeNull();
    });

    it('offers the templates when there are no boards, and a pick opens the dialog with it', async () => {
      await respondWith([]);
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await fixture.whenStable();

      const tiles = [...el().querySelectorAll('.empty-template .template-name')];
      expect(tiles.map((n) => n.textContent)).toEqual(['Kanban', 'Retrospective']);

      (el().querySelectorAll('.empty-template')[1] as HTMLElement).click();
      await fixture.whenStable();

      const radios = [...el().querySelectorAll('input[type="radio"]')] as HTMLInputElement[];
      expect(radios.map((r) => r.checked)).toEqual([false, false, true]);
    });

    it('lists the templates of an empty overview in the same groups, without Blank (#1367)', async () => {
      await respondWith([]);
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await fixture.whenStable();

      const lists = [...el().querySelectorAll('.empty-templates')];
      expect(
        lists.map((list) => [
          el()
            .querySelector(`#${list.getAttribute('aria-labelledby')}`)
            ?.textContent?.trim(),
          [...list.querySelectorAll('.template-name')].map((n) => n.textContent),
        ]),
      ).toEqual([
        ['Basics', ['Kanban']],
        ['Retrospectives', ['Retrospective']],
      ]);
    });

    it('offers the templates after the last board is deleted', async () => {
      await respondWith([board('b1', 'Retro')]);
      http.expectNone('/api/templates?language=en');

      (el().querySelector('button[aria-label="Delete the board Retro"]') as HTMLElement).click();
      await fixture.whenStable();
      (el().querySelector('[role="alertdialog"] .danger') as HTMLElement).click();
      await fixture.whenStable();
      http.expectOne('/api/boards/b1').flush(null, { status: 204, statusText: 'No Content' });
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await fixture.whenStable();

      expect(el().querySelectorAll('.empty-template').length).toBe(2);
    });

    it('labels the sort select', async () => {
      await respondWith([board('b1', 'Retro')]);

      const select = el().querySelector('label.sort select.select') as HTMLSelectElement;
      expect(select.labels?.[0].textContent).toContain('Sort by');
    });
  });

  describe('a catalog that cannot be loaded', () => {
    it('still offers a blank board', async () => {
      await respondWith([board('b1', 'Retro')]);
      await click('.new-board');
      http
        .expectOne('/api/templates?language=en')
        .flush(null, { status: 502, statusText: 'Bad Gateway' });
      await fixture.whenStable();

      const names = [...el().querySelectorAll('.template-option .template-name')];
      expect(names.map((n) => n.textContent)).toEqual(['Blank']);
    });
  });

  describe('deleting a board', () => {
    beforeEach(async () => {
      http.expectOne('/api/boards/sample').flush(null, NO_CONTENT);
      await respondWith([board('b2', 'Sprint review'), board('b1', 'Retro')]);
    });

    const askToDelete = async (name: string) => {
      (el().querySelector(`button[aria-label="Delete the board ${name}"]`) as HTMLElement).click();
      await fixture.whenStable();
    };
    const confirm = () => el().querySelector<HTMLElement>('[role="alertdialog"]');
    const confirmButton = (selector: string) =>
      (confirm() as HTMLElement).querySelector(selector) as HTMLElement;
    const names = () =>
      [...el().querySelectorAll('.board-name')].map((name) => name.textContent?.trim());

    it('offers a labelled Delete next to every board, not inside its link', () => {
      const buttons = [...el().querySelectorAll('.delete-button')];

      expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Delete the board Sprint review',
        'Delete the board Retro',
      ]);
      expect(buttons.every((b) => !b.closest('a'))).toBe(true);
    });

    it('asks first, in the page, and names the board; nothing is sent yet', async () => {
      await askToDelete('Retro');

      expect(confirm()?.textContent).toContain('Delete “Retro”?');
      expect(confirm()?.textContent).toContain('cannot be undone');
      http.expectNone(() => true);
      expect(names()).toEqual(['Sprint review', 'Retro']);
    });

    it('deletes only the chosen board once confirmed', async () => {
      await askToDelete('Retro');

      confirmButton('.danger').click();
      await fixture.whenStable();
      const request = http.expectOne('/api/boards/b1');
      expect(request.request.method).toBe('DELETE');
      expect(confirm()?.textContent).toContain('Deleting…');
      request.flush(null, { status: 204, statusText: 'No Content' });
      await fixture.whenStable();

      expect(names()).toEqual(['Sprint review']);
      expect(confirm()).toBeNull();
    });

    it('does nothing on Cancel', async () => {
      await askToDelete('Retro');

      confirmButton('button:not(.danger)').click();
      await fixture.whenStable();

      http.expectNone(() => true);
      expect(confirm()).toBeNull();
      expect(names()).toEqual(['Sprint review', 'Retro']);
    });

    it('keeps the board and says so when deleting fails, and lets the user try again', async () => {
      await askToDelete('Retro');
      confirmButton('.danger').click();
      await fixture.whenStable();
      http.expectOne('/api/boards/b1').flush('', { status: 502, statusText: 'Bad Gateway' });
      await fixture.whenStable();

      expect(confirm()?.textContent).toContain('could not be deleted');
      expect(names()).toEqual(['Sprint review', 'Retro']);

      confirmButton('.danger').click();
      await fixture.whenStable();
      http.expectOne('/api/boards/b1').flush(null, { status: 204, statusText: 'No Content' });
      await fixture.whenStable();

      expect(names()).toEqual(['Sprint review']);
    });

    it('shows the empty state after the last board is deleted', async () => {
      await askToDelete('Retro');
      confirmButton('.danger').click();
      await fixture.whenStable();
      http.expectOne('/api/boards/b1').flush(null, { status: 204, statusText: 'No Content' });
      await fixture.whenStable();
      await askToDelete('Sprint review');
      confirmButton('.danger').click();
      await fixture.whenStable();
      http.expectOne('/api/boards/b2').flush(null, { status: 204, statusText: 'No Content' });
      await fixture.whenStable();

      expect(text()).toContain('No boards yet');
    });
  });

  describe('duplicating a board', () => {
    beforeEach(async () => {
      await respondWith([board('b2', 'Sprint review'), board('b1', 'Retro')]);
    });

    const duplicateButton = (name: string) =>
      el().querySelector(`button[aria-label="Duplicate the board ${name}"]`) as HTMLButtonElement;

    it('offers a labelled Duplicate next to every board, not inside its link', () => {
      const buttons = [...el().querySelectorAll('.duplicate-button')];

      expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Duplicate the board Sprint review',
        'Duplicate the board Retro',
      ]);
      expect(buttons.every((b) => !b.closest('a'))).toBe(true);
    });

    it('duplicates the chosen board and opens the copy', async () => {
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      duplicateButton('Retro').click();
      await fixture.whenStable();
      const request = http.expectOne('/api/boards/b1/duplicate');
      expect(request.request.method).toBe('POST');
      expect(duplicateButton('Retro').disabled).toBe(true); // no second click while it runs
      expect(duplicateButton('Sprint review').disabled).toBe(true);
      request.flush(board('b9', 'Retro (copy)'));
      await fixture.whenStable();

      expect(navigate).toHaveBeenCalledWith('/board/b9');
    });

    it('says so and stays on the list when duplicating fails, and allows another try', async () => {
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      duplicateButton('Retro').click();
      await fixture.whenStable();
      http
        .expectOne('/api/boards/b1/duplicate')
        .flush('', { status: 502, statusText: 'Bad Gateway' });
      await fixture.whenStable();

      expect(el().querySelector('.duplicate-error')?.textContent).toContain(
        'could not be duplicated',
      );
      expect(el().querySelector('.duplicate-error')?.textContent).toContain('Retro');
      expect(navigate).not.toHaveBeenCalled();
      expect(duplicateButton('Retro').disabled).toBe(false);

      duplicateButton('Retro').click();
      await fixture.whenStable();
      http.expectOne('/api/boards/b1/duplicate').flush(board('b9', 'Retro (copy)'));
      await fixture.whenStable();

      expect(el().querySelector('.duplicate-error')).toBeNull();
      expect(navigate).toHaveBeenCalledWith('/board/b9');
    });
  });

  describe('rooms', () => {
    const SPRINT: RoomInfo = {
      id: 'r1',
      name: 'Sprint',
      createdAt: '2026-10-01T00:00:00Z',
      role: 'Owner',
    };
    const CUSTOMER: RoomInfo = {
      id: 'r2',
      name: 'Customer X',
      createdAt: '2026-10-02T00:00:00Z',
      role: 'Viewer',
    };
    const IN_SPRINT = board('b1', 'Retro', '2026-10-05T10:00:00Z', 'r1');
    const IN_CUSTOMER = board('b2', 'Kickoff', '2026-10-05T10:00:00Z', 'r2');
    const LOOSE = board('b3', 'Loose board', '2026-10-05T10:00:00Z');

    const view = async (roomId: string | undefined) => {
      fixture.componentRef.setInput('roomId', roomId);
      await fixture.whenStable();
    };
    const names = () =>
      [...el().querySelectorAll('.board-name')].map((name) => name.textContent?.trim());
    const entries = () =>
      [...el().querySelectorAll('app-room-sidebar .entry')].map(
        (entry) =>
          `${entry.querySelector('.entry-name')?.textContent?.trim()} ${entry.querySelector('.entry-count')?.textContent?.trim()}`,
      );
    const typeInto = async (selector: string, value: string) => {
      const input = el().querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const submitForm = async (selector: string) => {
      (el().querySelector(selector) as HTMLFormElement).dispatchEvent(new Event('submit'));
      await fixture.whenStable();
    };
    const button = (label: string) =>
      [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    const clickButton = async (label: string) => {
      button(label)!.click();
      await fixture.whenStable();
    };

    beforeEach(async () => {
      await respondWith([IN_SPRINT, IN_CUSTOMER, LOOSE], [SPRINT, CUSTOMER]);
    });

    describe('the sidebar', () => {
      it('lists all boards, the boards in no room and the rooms, each with its count', () => {
        expect(entries()).toEqual([
          'All boards 3',
          'Favorites 0',
          'Not in a room 1',
          'Sprint 1',
          'Customer X 1',
        ]);
        expect(
          [...el().querySelectorAll('app-room-sidebar .entry')].map((a) => a.getAttribute('href')),
        ).toEqual(['/', '/favorites', '/rooms/none', '/rooms/r1', '/rooms/r2']);
      });

      it('marks the open view', async () => {
        await view('r1');

        const current = el().querySelector('app-room-sidebar [aria-current="page"]');
        expect(current?.textContent).toContain('Sprint');
        expect(el().querySelectorAll('app-room-sidebar [aria-current="page"]')).toHaveLength(1);
      });

      it('says there are no rooms yet and still offers New room', async () => {
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith([LOOSE], []);

        expect(el().querySelector('app-room-sidebar')?.textContent).toContain('No rooms yet');
        expect(button('+ New room')).toBeDefined();
      });

      it('keeps the boards when the rooms cannot be loaded, and offers to try again', async () => {
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        http.expectOne('/api/boards').flush([LOOSE]);
        http.expectOne('/api/rooms').flush('', { status: 502, statusText: 'Bad Gateway' });
        await fixture.whenStable();

        expect(names()).toEqual(['Loose board']);
        expect(el().querySelector('app-room-sidebar [role="alert"]')?.textContent).toContain(
          'could not be loaded',
        );

        (el().querySelector('app-room-sidebar .link') as HTMLElement).click();
        http.expectOne('/api/rooms').flush([SPRINT]);
        await fixture.whenStable();

        expect(entries()).toContain('Sprint 0');
      });
    });

    describe('the views', () => {
      it('shows every board in the all-boards view, with the room of each as a label', () => {
        expect(names()).toEqual(['Retro', 'Kickoff', 'Loose board']);
        expect([...el().querySelectorAll('.board-room')].map((l) => l.textContent)).toEqual([
          'Sprint',
          'Customer X',
        ]);
      });

      it('shows only the boards of a room, titled with its name and without the label', async () => {
        await view('r1');

        expect(names()).toEqual(['Retro']);
        expect(el().querySelector('h1')?.textContent).toBe('Sprint');
        expect(el().querySelector('.board-room')).toBeNull();
        expect(el().querySelector('.board-count')?.textContent?.trim()).toBe('1 board');
      });

      it('shows only the boards in no room at /rooms/none', async () => {
        await view('none');

        expect(names()).toEqual(['Loose board']);
        expect(el().querySelector('h1')?.textContent).toBe('Not in a room');
      });

      it('goes back to all boards without asking the backend again', async () => {
        await view('r1');
        await view(undefined);

        expect(names()).toEqual(['Retro', 'Kickoff', 'Loose board']);
        http.expectNone('/api/boards');
      });

      it("says so for a room that is not among the user's rooms", async () => {
        await view('nope');

        expect(el().querySelector('.room-missing')?.textContent).toContain('Room not found');
        expect(el().querySelector('.board-item')).toBeNull();
      });

      it('has an empty state for a room without boards, with a way to start one there', async () => {
        const empty: RoomInfo = { ...SPRINT, id: 'r3', name: 'Empty' };
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith([LOOSE], [empty]);
        await view('r3');

        expect(el().querySelector('.view-empty')?.textContent).toContain(
          'No boards in this room yet',
        );
        expect(el().querySelector('.create-first')?.textContent).toContain(
          'first board in this room',
        );
      });

      it('has an empty state for the boards in no room when every board is in a room', async () => {
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith([IN_SPRINT], [SPRINT]);
        await view('none');

        expect(el().querySelector('.view-empty')?.textContent).toContain(
          'Every board is in a room',
        );
      });
    });

    describe('New room', () => {
      let navigate: ReturnType<typeof vi.spyOn>;

      beforeEach(async () => {
        navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
        await clickButton('+ New room');
      });

      it('opens an inline field with the cursor in it', () => {
        expect(document.activeElement).toBe(el().querySelector('#room-name'));
      });

      it('creates the room, lists it by name and opens its view', async () => {
        await typeInto('#room-name', '  Alpha  ');
        await submitForm('app-room-sidebar form');

        const request = http.expectOne('/api/rooms');
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual({ name: 'Alpha' });
        request.flush({
          id: 'r9',
          name: 'Alpha',
          createdAt: '2026-10-07T00:00:00Z',
          role: 'Owner',
        });
        await fixture.whenStable();

        expect(entries().slice(3)).toEqual(['Alpha 0', 'Customer X 1', 'Sprint 1']);
        expect(navigate).toHaveBeenCalledWith(['/rooms', 'r9']);
        expect(el().querySelector('app-room-sidebar form')).toBeNull();
      });

      it('does not create a room without a name', async () => {
        await typeInto('#room-name', '   ');
        await submitForm('app-room-sidebar form');

        http.expectNone('/api/rooms');
        expect(el().querySelector('app-room-sidebar [role="alert"]')?.textContent).toContain(
          'Give the room a name',
        );
      });

      it("shows the backend's message and keeps the form when it refuses", async () => {
        await typeInto('#room-name', 'Alpha');
        await submitForm('app-room-sidebar form');
        http
          .expectOne('/api/rooms')
          .flush({ message: 'The name is taken.' }, { status: 400, statusText: 'Bad Request' });
        await fixture.whenStable();

        expect(el().querySelector('app-room-sidebar [role="alert"]')?.textContent).toContain(
          'The name is taken.',
        );
        expect((el().querySelector('#room-name') as HTMLInputElement).value).toBe('Alpha');
      });

      it('says in its own words that the room quota is reached', async () => {
        await typeInto('#room-name', 'Alpha');
        await submitForm('app-room-sidebar form');
        http
          .expectOne('/api/rooms')
          .flush(
            { message: 'You own 100 or more rooms.' },
            { status: 409, statusText: 'Conflict' },
          );
        await fixture.whenStable();

        expect(el().querySelector('app-room-sidebar [role="alert"]')?.textContent).toContain(
          'You already own as many rooms as you may.',
        );
      });

      it('closes on Escape and on Cancel without a request', async () => {
        (el().querySelector('#room-name') as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
        await fixture.whenStable();
        expect(el().querySelector('app-room-sidebar form')).toBeNull();

        await clickButton('+ New room');
        await clickButton('Cancel');
        expect(el().querySelector('app-room-sidebar form')).toBeNull();
        http.expectNone('/api/rooms');
      });
    });

    describe('renaming and deleting a room', () => {
      it('offers rename, members and delete to an owner', async () => {
        await view('r1');

        expect(button('Rename')).toBeDefined();
        expect(button('Members')).toBeDefined();
        expect(button('Delete room')).toBeDefined();
      });

      it('offers only rename to an editor', async () => {
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith([IN_SPRINT], [{ ...SPRINT, role: 'Editor' }]);
        await view('r1');

        expect(button('Rename')).toBeDefined();
        expect(button('Members')).toBeUndefined();
        expect(button('Delete room')).toBeUndefined();
      });

      it('renames the room: the field takes the name, Save sends it, the title follows', async () => {
        await view('r1');
        await clickButton('Rename');
        expect(document.activeElement).toBe(el().querySelector('#room-rename'));

        await typeInto('#room-rename', 'Sprint 42');
        await submitForm('form.rename');
        const request = http.expectOne('/api/rooms/r1');
        expect(request.request.method).toBe('PATCH');
        expect(request.request.body).toEqual({ name: 'Sprint 42' });
        request.flush({ ...SPRINT, name: 'Sprint 42' });
        await fixture.whenStable();

        expect(el().querySelector('h1')?.textContent).toBe('Sprint 42');
        expect(entries()).toContain('Sprint 42 1');
      });

      it('sends nothing for an unchanged name and cancels on Escape', async () => {
        await view('r1');
        await clickButton('Rename');
        await submitForm('form.rename');
        http.expectNone('/api/rooms/r1');
        expect(el().querySelector('form.rename')).toBeNull();

        await clickButton('Rename');
        (el().querySelector('#room-rename') as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
        await fixture.whenStable();
        expect(el().querySelector('form.rename')).toBeNull();
      });

      it('says why a rename failed and keeps the field', async () => {
        await view('r1');
        await clickButton('Rename');
        await typeInto('#room-rename', 'Other');
        await submitForm('form.rename');
        http.expectOne('/api/rooms/r1').flush('', { status: 403, statusText: 'Forbidden' });
        await fixture.whenStable();

        expect(el().querySelector('.room-error')?.textContent).toContain('owner of the room');
        expect(el().querySelector('form.rename')).not.toBeNull();
      });

      it('asks before deleting, says that the boards stay, and does nothing on Cancel', async () => {
        await view('r1');
        await clickButton('Delete room');

        const confirm = el().querySelector('[aria-label="Confirm room delete"]') as HTMLElement;
        expect(confirm.textContent).toContain('Delete the room “Sprint”');
        expect(confirm.textContent).toContain('1 board stays');
        http.expectNone('/api/rooms/r1');

        (confirm.querySelector('button:not(.danger)') as HTMLElement).click();
        await fixture.whenStable();
        expect(el().querySelector('[aria-label="Confirm room delete"]')).toBeNull();
      });

      it('deletes the room: the boards stay in no room and the list goes back to all boards', async () => {
        const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
        await view('r1');
        await clickButton('Delete room');

        (el().querySelector('[aria-label="Confirm room delete"] .danger') as HTMLElement).click();
        await fixture.whenStable();
        const request = http.expectOne('/api/rooms/r1');
        expect(request.request.method).toBe('DELETE');
        request.flush(null, { status: 204, statusText: 'No Content' });
        await fixture.whenStable();

        expect(navigate).toHaveBeenCalledWith('/');
        expect(entries()).toEqual([
          'All boards 3',
          'Favorites 0',
          'Not in a room 2',
          'Customer X 1',
        ]);
      });

      it('keeps the room and says so when deleting fails', async () => {
        await view('r1');
        await clickButton('Delete room');
        (el().querySelector('[aria-label="Confirm room delete"] .danger') as HTMLElement).click();
        await fixture.whenStable();
        http.expectOne('/api/rooms/r1').flush('', { status: 403, statusText: 'Forbidden' });
        await fixture.whenStable();

        expect(el().querySelector('[aria-label="Confirm room delete"]')?.textContent).toContain(
          'owner of the room',
        );
        expect(entries()).toContain('Sprint 1');
      });
    });

    describe('exporting a room as one PDF (#727)', () => {
      it('offers Export room in a room that has boards, also to a viewer, and not in the all-boards view', async () => {
        await view('r1');
        expect(button('Export room')).toBeTruthy();

        await view('r2');
        expect(button('Export room')).toBeTruthy(); // a viewer may read, so may export

        await view(undefined);
        expect(button('Export room')).toBeUndefined();
      });

      it('has no Export room for a room without boards', async () => {
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith([LOOSE], [SPRINT]);
        await view('r1');

        expect(button('Export room')).toBeUndefined();
      });

      it('asks first for a room of more than 20 boards and says how long it may take', async () => {
        const many = Array.from({ length: 21 }, (_, i) =>
          board(`m${i}`, `Board ${i}`, '2026-10-05T10:00:00Z', 'r1'),
        );
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith(many, [SPRINT]);
        await view('r1');
        const exportSpy = vi.spyOn(TestBed.inject(RoomPdfExporter), 'export');

        await clickButton('Export room');

        const confirm = el().querySelector(
          '[role="alertdialog"][aria-label="Confirm room export"]',
        );
        expect(confirm?.textContent).toContain('21 boards');
        expect(confirm?.textContent).toMatch(/about 2\s+minutes/);
        expect(exportSpy).not.toHaveBeenCalled(); // nothing runs until it is confirmed
      });

      it('goes on without asking for a smaller room, and shows the progress with a way to cancel', async () => {
        const exporter = TestBed.inject(RoomPdfExporter);
        let release!: () => void;
        const spy = vi.spyOn(exporter, 'export').mockImplementation(
          (_boards, _settings, options) =>
            new Promise((resolve) => {
              options.onProgress({ done: 0, total: 1, current: 'Retro' });
              release = () => resolve({ pdf: null, skipped: [] });
            }),
        );
        await view('r1');

        await clickButton('Export room');
        await fixture.whenStable();

        expect(el().querySelector('[role="alertdialog"]')).toBeNull();
        expect(
          el().querySelector('[role="dialog"][aria-label="Exporting the room"]')?.textContent,
        ).toContain('Retro');
        expect(button('Export room')!.disabled).toBe(true);
        expect(spy.mock.calls[0][0]).toEqual([{ id: 'b1', name: 'Retro' }]);

        await clickButton('Cancel');
        release();
        await fixture.whenStable();

        expect(el().querySelector('[aria-label="Exporting the room"]')).toBeNull();
      });
    });

    describe('the members of a room', () => {
      it('opens the share dialog for the room', async () => {
        await view('r1');
        await clickButton('Members');

        http.expectOne('/api/rooms/r1/members').flush([]);
        http.expectOne('/api/rooms/r1/groups').flush([]);
        await fixture.whenStable();
        expect(el().querySelector('app-share-dialog h2')?.textContent).toContain('Share this room');
      });
    });

    describe('a viewer of a room', () => {
      beforeEach(async () => {
        await view('r2');
      });

      it('sees the boards but no write action', () => {
        expect(names()).toEqual(['Kickoff']);
        expect(el().querySelector('.page-header .new-board')).toBeNull();
        expect(button('Rename')).toBeUndefined();
        expect(button('Members')).toBeUndefined();
        expect(button('Delete room')).toBeUndefined();
      });

      it('has no way to put boards in the room', async () => {
        await view(undefined);
        (
          el().querySelector(
            'button[aria-label="Move the board Loose board to a room"]',
          ) as HTMLElement
        ).click();
        await fixture.whenStable();

        const items = [...el().querySelectorAll('.move-item')].map((i) => i.textContent?.trim());
        expect(items).toEqual(['Move to Sprint']);
      });

      it('has no create-first button in an empty room', async () => {
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith([LOOSE], [CUSTOMER]);
        await view('r2');

        expect(el().querySelector('.view-empty')).not.toBeNull();
        expect(el().querySelector('.create-first')).toBeNull();
      });
    });

    describe('moving a board with the menu', () => {
      const openMenu = async (name: string) => {
        (
          el().querySelector(`button[aria-label="Move the board ${name} to a room"]`) as HTMLElement
        ).click();
        await fixture.whenStable();
      };
      const items = () =>
        [...el().querySelectorAll('.move-item')].map((i) => i.textContent?.trim());

      it('offers the rooms the user may write in, and "Remove from room" for a board that is in one', async () => {
        await openMenu('Retro');
        expect(items()).toEqual(['Remove from room']); // Sprint is its room, Customer X is read-only
        expect(el().querySelector('.move-button')?.getAttribute('aria-expanded')).toBe('true');

        await openMenu('Retro');
        await openMenu('Loose board');
        expect(items()).toEqual(['Move to Sprint']);
      });

      it('puts the board in the room and updates the counts', async () => {
        await openMenu('Loose board');
        (el().querySelector('.move-item') as HTMLElement).click();
        await fixture.whenStable();

        const request = http.expectOne('/api/boards/b3/room');
        expect(request.request.method).toBe('PUT');
        expect(request.request.body).toEqual({ roomId: 'r1' });
        request.flush({ ...LOOSE, roomId: 'r1' });
        await fixture.whenStable();

        expect(entries()).toEqual([
          'All boards 3',
          'Favorites 0',
          'Not in a room 0',
          'Sprint 2',
          'Customer X 1',
        ]);
        expect(el().querySelector('.move-menu')).toBeNull();
      });

      it('keeps the time of the last change, which the answer of a move does not carry', async () => {
        fixture.componentInstance['boards'].update((boards) =>
          boards.map((b) =>
            b.id === 'b3' ? { ...b, contentUpdatedAt: '2026-10-08T10:00:00Z' } : b,
          ),
        );
        await openMenu('Loose board');
        (el().querySelector('.move-item') as HTMLElement).click();
        await fixture.whenStable();

        http.expectOne('/api/boards/b3/room').flush({ ...LOOSE, roomId: 'r1' });
        await fixture.whenStable();

        expect(text()).toContain('Changed Oct 8, 2026');
      });

      it('takes the board out of its room', async () => {
        await openMenu('Retro');
        (el().querySelector('.move-item') as HTMLElement).click();
        await fixture.whenStable();

        const request = http.expectOne('/api/boards/b1/room');
        expect(request.request.body).toEqual({ roomId: null });
        request.flush({ ...IN_SPRINT, roomId: null });
        await fixture.whenStable();

        expect(entries()).toContain('Not in a room 2');
      });

      it('moves the board out of the open room view when it leaves the room', async () => {
        await view('r1');
        await openMenu('Retro');
        (el().querySelector('.move-item') as HTMLElement).click();
        http.expectOne('/api/boards/b1/room').flush({ ...IN_SPRINT, roomId: null });
        await fixture.whenStable();

        expect(el().querySelector('.board-item')).toBeNull();
        expect(el().querySelector('.view-empty')).not.toBeNull();
      });

      it('says why a move failed and leaves the board where it is', async () => {
        await openMenu('Loose board');
        (el().querySelector('.move-item') as HTMLElement).click();
        http.expectOne('/api/boards/b3/room').flush('', { status: 403, statusText: 'Forbidden' });
        await fixture.whenStable();

        expect(el().querySelector('.room-error')?.textContent).toContain(
          '“Loose board” could not be moved',
        );
        expect(entries()).toContain('Not in a room 1');
      });

      it('closes on Escape and on a click elsewhere', async () => {
        await openMenu('Loose board');
        (el().querySelector('.move-menu') as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        );
        await fixture.whenStable();
        expect(el().querySelector('.move-menu')).toBeNull();

        await openMenu('Loose board');
        document.body.click();
        await fixture.whenStable();
        expect(el().querySelector('.move-menu')).toBeNull();
      });
    });

    describe('moving a board by dragging it to the sidebar', () => {
      const drag = (kind: string, target: Element) => {
        const event = new Event(kind, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'dataTransfer', {
          value: { setData: () => undefined, effectAllowed: '' },
        });
        target.dispatchEvent(event);
        return event;
      };
      const card = (name: string) =>
        [...el().querySelectorAll('.board-item')].find((item) =>
          item.textContent?.includes(name),
        ) as HTMLElement;
      const entry = (name: string) =>
        [...el().querySelectorAll('app-room-sidebar .entry')].find((item) =>
          item.textContent?.includes(name),
        ) as HTMLElement;

      it('puts a dragged board in the room it is dropped on', async () => {
        drag('dragstart', card('Loose board'));
        await fixture.whenStable();
        expect(entry('Sprint').classList).toContain('can-drop');
        expect(entry('Customer X').classList).not.toContain('can-drop'); // read-only

        const over = drag('dragover', entry('Sprint'));
        expect(over.defaultPrevented).toBe(true);
        await fixture.whenStable();
        expect(entry('Sprint').classList).toContain('drop-target');

        drag('drop', entry('Sprint'));
        const request = http.expectOne('/api/boards/b3/room');
        expect(request.request.body).toEqual({ roomId: 'r1' });
        request.flush({ ...LOOSE, roomId: 'r1' });
        await fixture.whenStable();

        expect(entries()).toContain('Sprint 2');
      });

      it('takes a board out of its room when it is dropped on "Not in a room"', async () => {
        drag('dragstart', card('Retro'));
        await fixture.whenStable();
        drag('drop', entry('Not in a room'));

        const request = http.expectOne('/api/boards/b1/room');
        expect(request.request.body).toEqual({ roomId: null });
        request.flush({ ...IN_SPRINT, roomId: null });
        await fixture.whenStable();
      });

      it('does not accept a drop on a read-only room, or when nothing is dragged', async () => {
        const idle = drag('dragover', entry('Sprint'));
        expect(idle.defaultPrevented).toBe(false);

        drag('dragstart', card('Loose board'));
        await fixture.whenStable();
        const readOnly = drag('dragover', entry('Customer X'));
        expect(readOnly.defaultPrevented).toBe(false);
        drag('drop', entry('Customer X'));
        http.expectNone('/api/boards/b3/room');

        drag('dragend', card('Loose board'));
        await fixture.whenStable();
        expect(entry('Sprint').classList).not.toContain('can-drop');
      });

      it('does not start a drag for a board that has nowhere to go', async () => {
        fixture.destroy();
        fixture = TestBed.createComponent(BoardList);
        await fixture.whenStable();
        await respondWith([LOOSE], []); // no rooms: nothing to drop on
        const event = drag('dragstart', card('Loose board'));

        expect(event.defaultPrevented).toBe(true);
        expect(card('Loose board').getAttribute('draggable')).toBeNull();
      });
    });

    describe('New board in a room view', () => {
      let navigate: ReturnType<typeof vi.spyOn>;

      beforeEach(async () => {
        navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
        await view('r1');
        await click('.page-header .new-board');
        http.expectOne('/api/templates?language=en').flush(TEMPLATES);
        await fixture.whenStable();
      });

      it('says which room the board is for', () => {
        expect(el().querySelector('.create-room')?.textContent).toContain('In the room “Sprint”');
      });

      it('creates the board, puts it in the room and then opens it', async () => {
        await submit();
        http.expectOne('/api/boards').flush(board('b9', 'Untitled board'));
        await fixture.whenStable();

        const move = http.expectOne('/api/boards/b9/room');
        expect(move.request.method).toBe('PUT');
        expect(move.request.body).toEqual({ roomId: 'r1' });
        expect(navigate).not.toHaveBeenCalled();
        move.flush(board('b9', 'Untitled board', '2026-10-05T10:00:00Z', 'r1'));
        await fixture.whenStable();

        expect(navigate).toHaveBeenCalledWith('/board/b9');
      });

      it('hands the template on as before', async () => {
        (el().querySelectorAll('input[type="radio"]')[1] as HTMLInputElement).click();
        await fixture.whenStable();
        await submit();
        http.expectOne('/api/boards').flush(board('b9', 'Untitled board'));
        await fixture.whenStable();
        http.expectOne('/api/boards/b9/room').flush(board('b9', 'Untitled board', 'x', 'r1'));
        await fixture.whenStable();

        expect(navigate).toHaveBeenCalledWith('/board/b9', {
          state: { templateId: 't-kanban' },
        });
      });

      it('says so, stays on the list and reloads it when the board could not be put in the room', async () => {
        await submit();
        http.expectOne('/api/boards').flush(board('b9', 'Untitled board'));
        await fixture.whenStable();
        http.expectOne('/api/boards/b9/room').flush('', { status: 403, statusText: 'Forbidden' });
        await fixture.whenStable();

        expect(navigate).not.toHaveBeenCalled();
        expect(el().querySelector('.room-error')?.textContent).toContain(
          'created, but could not be put in the room “Sprint”',
        );
        expect(el().querySelector('form')).toBeNull();
        http.expectOne('/api/boards').flush([IN_SPRINT, board('b9', 'Untitled board'), LOOSE]);
        http.expectOne('/api/rooms').flush([SPRINT, CUSTOMER]);
      });
    });

    it('creates a board outside any room from the all-boards and the no-room views', async () => {
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      await view('none');
      await click('.page-header .new-board');
      http.expectOne('/api/templates?language=en').flush(TEMPLATES);
      await fixture.whenStable();
      expect(el().querySelector('.create-room')).toBeNull();

      await submit();
      http.expectOne('/api/boards').flush(board('b9', 'Untitled board'));
      await fixture.whenStable();

      http.expectNone('/api/boards/b9/room');
      expect(navigate).toHaveBeenCalledWith('/board/b9');
    });
  });

  describe('search, sort and favorites (#730)', () => {
    const boards: BoardInfo[] = [
      board('b1', 'Sprint Retro', '2026-10-01T00:00:00Z'),
      { ...board('b2', 'Roadmap', '2026-10-02T00:00:00Z'), isFavorite: true },
      board('b3', 'retro notes', '2026-10-03T00:00:00Z'),
    ];
    const names = () =>
      [...el().querySelectorAll('.board-name')].map((name) => name.textContent?.trim());
    const search = async (value: string) => {
      const input = el().querySelector('#board-search') as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };

    beforeEach(async () => {
      await respondWith(boards);
    });

    it('lists the starred board first in all boards', () => {
      expect(names()).toEqual(['Roadmap', 'retro notes', 'Sprint Retro']);
    });

    it('narrows the list to names that contain the search, ignoring case', async () => {
      await search(' RETRO ');

      expect(names()).toEqual(['retro notes', 'Sprint Retro']);
    });

    it('says so when nothing is found and clears the search from there', async () => {
      await search('zzz');
      expect(el().querySelector('.view-empty')?.textContent).toContain('No board found');

      await click('.view-empty .button');

      expect((el().querySelector('#board-search') as HTMLInputElement).value).toBe('');
      expect(names().length).toBe(3);
    });

    it('sorts by name and remembers the choice', async () => {
      const select = el().querySelector('.sort select') as HTMLSelectElement;
      select.value = 'name';
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();

      expect(names()).toEqual(['Roadmap', 'retro notes', 'Sprint Retro']);
      expect(localStorage.getItem('elysion.board-sort')).toBe('name');
    });

    it('shows only the starred boards in the Favorites view', async () => {
      fixture.componentRef.setInput('roomId', 'favorites');
      await fixture.whenStable();

      expect(el().querySelector('h1')?.textContent).toBe('Favorites');
      expect(names()).toEqual(['Roadmap']);
    });

    it('stars a board at once and sends it; the star goes back when saving fails', async () => {
      (el().querySelectorAll('.favorite-button')[1] as HTMLButtonElement).click(); // retro notes
      await fixture.whenStable();
      const put = http.expectOne('/api/boards/b3/favorite');
      expect(put.request.method).toBe('PUT');
      expect(el().querySelectorAll('.favorite-button.on').length).toBe(2);

      put.flush(null, { status: 500, statusText: 'Server Error' });
      await fixture.whenStable();

      expect(el().querySelectorAll('.favorite-button.on').length).toBe(1);
      expect(el().querySelector('.room-error')?.textContent).toContain('could not be saved');
    });

    it('takes the star away with DELETE', async () => {
      (el().querySelector('.favorite-button.on') as HTMLButtonElement).click();
      await fixture.whenStable();

      const request = http.expectOne('/api/boards/b2/favorite');
      expect(request.request.method).toBe('DELETE');
      request.flush(null, { status: 204, statusText: 'No Content' });
    });
  });

  describe('the sample board of the first run (#960)', () => {
    const SAMPLE = {
      ...board('s1', 'Welcome to Elysion'),
      starterTemplateId: 'welcome',
    };
    const hint = () => el().querySelector('aside.sample-hint');

    it('asks for it in the language of the interface, once while the app runs', async () => {
      const request = http.expectOne('/api/boards/sample');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ language: 'en' });
      request.flush(null, NO_CONTENT);
      await respondWith([]);

      const again = TestBed.createComponent(BoardList);
      await again.whenStable();
      http.expectNone('/api/boards/sample');
      http.match('/api/boards').forEach((r) => r.flush([]));
      http.match('/api/rooms').forEach((r) => r.flush([]));
    });

    it('shows a board made now in the list with a hint that links to it', async () => {
      await respondWith([]);
      http.expectOne('/api/boards/sample').flush(SAMPLE);
      await fixture.whenStable();

      const cards = [...el().querySelectorAll('a.board-card')];
      expect(cards.map((card) => card.getAttribute('href'))).toEqual(['/board/s1']);
      expect(hint()?.textContent).toContain('“Welcome to Elysion” shows sticky notes');
      expect(hint()?.querySelector('a')?.getAttribute('href')).toBe('/board/s1');
      expect(localStorage.getItem('elysion.sample-board-hint')).toBe('s1');
    });

    it('does not show the board twice when the list already has it', async () => {
      http.expectOne('/api/boards/sample').flush(SAMPLE);
      await respondWith([SAMPLE, board('b1', 'Retro')]);

      expect(el().querySelectorAll('a.board-card')).toHaveLength(2);
    });

    it('hides the hint for good when it is dismissed', async () => {
      http.expectOne('/api/boards/sample').flush(SAMPLE);
      await respondWith([SAMPLE]);

      await click('aside.sample-hint button');

      expect(hint()).toBeNull();
      expect(localStorage.getItem('elysion.sample-board-hint')).toBeNull();
      expect(el().querySelectorAll('a.board-card')).toHaveLength(1);
    });

    it('shows no hint when no sample board was made', async () => {
      http.expectOne('/api/boards/sample').flush(null, NO_CONTENT);
      await respondWith([board('b1', 'Retro')]);

      expect(hint()).toBeNull();
    });

    it('drops the hint when the sample board is gone', async () => {
      // A hint left from an earlier visit, for a board deleted since.
      localStorage.setItem('elysion.sample-board-hint', 'deleted');
      TestBed.inject(SampleBoard).hintBoardId.set('deleted');

      await respondWith([board('b1', 'Retro')]);

      expect(localStorage.getItem('elysion.sample-board-hint')).toBeNull();
      expect(hint()).toBeNull();
    });
  });

  describe('login', () => {
    it('shows the signed-in user in the header, with Log out', async () => {
      await respondWith([]);
      expect(el().querySelector('.page-header app-user-menu')?.textContent).toContain(
        FAKE_USER.name,
      );

      (el().querySelector('.page-header .user-button') as HTMLButtonElement).click();
      await fixture.whenStable();
      (
        [...el().querySelectorAll('.page-header [role="menuitem"]')].find(
          (item) => item.textContent?.trim() === 'Log out',
        ) as HTMLButtonElement
      ).click();

      expect((TestBed.inject(SessionService) as unknown as FakeSession).logoutCalls).toBe(1);
    });
  });
});

describe('BoardList in German', () => {
  it('shows the built-in templates of the New board dialog in German', async () => {
    await TestBed.configureTestingModule({
      imports: [BoardList],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideFakeSession(),
        { provide: LOCALE_ID, useValue: 'de' },
      ],
    }).compileComponents();
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BoardList);
    await fixture.whenStable();
    http.expectOne('/api/boards').flush([]);
    http.expectOne('/api/rooms').flush([]);
    await fixture.whenStable();
    (fixture.nativeElement.querySelector('.new-board') as HTMLElement).click();
    await fixture.whenStable();
    http.expectOne('/api/templates?language=de').flush([
      {
        id: '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02',
        name: 'Kanban',
        description: 'Die Spalten „Zu erledigen“, „In Arbeit“ und „Erledigt“.',
        isBuiltIn: true,
        createdAt: '',
      },
    ]);
    await fixture.whenStable();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Zu erledigen');
    http.match((r) => r.url.endsWith('/invitations')).forEach((r) => r.flush([]));
    http.match('/api/boards/sample').forEach((r) => r.flush(null, NO_CONTENT));
    http.verify();
  });
});
