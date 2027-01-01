import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { INTRODUCTION_KEY, Introduction } from './introduction';
import { IntroductionCard } from './introduction-card';

describe('IntroductionCard', () => {
  let fixture: ComponentFixture<IntroductionCard>;
  let introduction: Introduction;
  let controlRect: ReturnType<typeof vi.fn>;

  const page = () => fixture.nativeElement as HTMLElement;
  const text = () => page().textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const region = () => page().querySelector('[role="region"]') as HTMLElement;
  const live = () => page().querySelector('[aria-live="polite"]') as HTMLElement;
  const ring = () => page().querySelector<HTMLElement>('.spot');
  const button = (name: string) =>
    [...page().querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
  const press = async (name: string) => {
    button(name).focus();
    button(name).click();
    await fixture.whenStable();
  };
  const escapeIn = async (target: Element) => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
  };
  const did = async (...kinds: Parameters<Introduction['did']>[1][]) => {
    for (const kind of kinds) introduction.did('a', kind);
    await fixture.whenStable();
  };

  const create = async () => {
    fixture = TestBed.createComponent(IntroductionCard);
    fixture.componentRef.setInput('controlRect', controlRect);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    localStorage.clear();
    controlRect = vi.fn().mockReturnValue(null);
    introduction = TestBed.inject(Introduction);
    introduction.offer('a');
    await create();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('offers the introduction and begins with the first of four steps when it is started', async () => {
    expect(button('Not now')).toBeTruthy();

    await press('Start the introduction');

    expect(text()).toContain('Step 1 of 4');
    expect(text()).toContain('Add a sticky note');
  });

  it('announces that a step is done and the next one, and leaves the focus where it is', async () => {
    await press('Start the introduction');
    const board = document.createElement('button');
    document.body.append(board);
    board.focus();
    const announcer = live();

    await did('note-added');

    expect(live()).toBe(announcer);
    expect(announcer.textContent).toContain('Done: Add a sticky note');
    expect(announcer.textContent).toContain('Step 2 of 4');
    expect(document.activeElement).toBe(board);
    board.remove();
  });

  it('marks what is reached of a step with two conditions', async () => {
    await press('Start the introduction');
    await did('note-added', 'text-edited', 'element-moved');

    const reached = [...page().querySelectorAll('li')].map((li) => li.textContent?.trim());
    expect(reached[0]).toContain('(done)');
    expect(reached[1]).not.toContain('(done)');
    expect(text()).toContain('Step 3 of 4');
  });

  it('keeps the focus in the card when one of its buttons changes it', async () => {
    await press('Start the introduction');
    expect(region().contains(document.activeElement)).toBe(true);

    for (let step = 1; step <= 4; step++) await press('Skip');

    expect(text()).toContain('That was the introduction');
    expect(region().contains(document.activeElement)).toBe(true);
    await press('Close');
    expect(introduction.boardId()).toBeNull();
  });

  it('ends with Escape in the card only, and keeps that key from the canvas', async () => {
    const onDocument = vi.fn();
    document.addEventListener('keydown', onDocument);
    await press('Start the introduction');

    await escapeIn(document.body);
    expect(introduction.boardId()).toBe('a');
    expect(onDocument).toHaveBeenCalledOnce();

    await escapeIn(button('Skip'));
    expect(introduction.boardId()).toBeNull();
    expect(onDocument).toHaveBeenCalledOnce();
    document.removeEventListener('keydown', onDocument);
  });

  it('puts a ring around the control of the step, and none when it is not shown', async () => {
    controlRect.mockImplementation((name) =>
      name === 'sticky' ? { left: 10, top: 20, width: 30, height: 40 } : null,
    );
    await press('Start the introduction');
    expect(ring()?.style.cssText).toBe('left: 10px; top: 20px; width: 30px; height: 40px;');

    controlRect.mockReturnValue(null);
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
    expect(ring()).toBeNull();
    expect(text()).toContain('Choose Sticky note in the toolbar');

    await did('note-added');
    expect(text()).toContain('Step 2 of 4');
  });

  describe('in this browser', () => {
    /** The app is loaded again. */
    const reload = () => {
      fixture.destroy();
      TestBed.resetTestingModule();
      introduction = TestBed.inject(Introduction);
    };

    it('goes on at the same step after a reload, with what was reached of it', async () => {
      await press('Start the introduction');
      await did('note-added', 'text-edited', 'view-moved');

      reload();
      await create();
      expect(text()).toContain('Step 3 of 4');
      await did('element-moved');
      expect(text()).toContain('Step 4 of 4');
    });

    it('takes nothing done on another board', async () => {
      await press('Start the introduction');
      introduction.did('b', 'note-added');
      await fixture.whenStable();
      expect(text()).toContain('Step 1 of 4');
    });

    it('does not come back after Not now', async () => {
      await press('Not now');
      reload();
      introduction.offer('a');
      expect(introduction.boardId()).toBeNull();
    });

    it('says the last step is done once, and is over then', async () => {
      await press('Start the introduction');
      await did('note-added', 'text-edited', 'view-moved', 'element-moved', 'connected');
      expect(live().textContent).toContain('Done: Connect two notes');
      expect(text()).toContain('That was the introduction');

      // The board is left without closing the card.
      fixture.destroy();
      expect(introduction.boardId()).toBeNull();
      introduction.offer('a');
      expect(introduction.boardId()).toBeNull();
    });

    it('is over as well when another tab ended it', async () => {
      const stored = JSON.parse(localStorage.getItem(INTRODUCTION_KEY)!) as object;
      localStorage.setItem(INTRODUCTION_KEY, JSON.stringify({ ...stored, status: 'ended' }));

      introduction.offer('b');

      expect(introduction.boardId()).toBeNull();
    });

    it('works without storage until the page is loaded again', async () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('full');
      });

      await press('Start the introduction');
      await did('note-added');
      expect(text()).toContain('Step 2 of 4');
      await press('End');
      introduction.offer('a');
      expect(introduction.boardId()).toBeNull();
    });
  });
});
