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
    fixture.componentRef.setInput('canShare', true);
    fixture.componentRef.setInput('timerRunning', false);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
  };

  const set = async (name: 'canShare' | 'timerRunning' | 'others', value: boolean) => {
    fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
  };
  /** Through the steps on the canvas, to the timer step. */
  const toTimer = async () => {
    await press('Start the introduction');
    await did('note-added', 'text-edited', 'view-moved', 'element-moved', 'connected');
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

  it('offers the introduction and begins with the first of six steps when it is started', async () => {
    expect(button('Not now')).toBeTruthy();

    await press('Start the introduction');

    expect(text()).toContain('Step 1 of 6');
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
    expect(announcer.textContent).toContain('Step 2 of 6');
    expect(document.activeElement).toBe(board);
    board.remove();
  });

  it('marks what is reached of a step with two conditions', async () => {
    await press('Start the introduction');
    await did('note-added', 'text-edited', 'element-moved');

    const reached = [...page().querySelectorAll('li')].map((li) => li.textContent?.trim());
    expect(reached[0]).toContain('(done)');
    expect(reached[1]).not.toContain('(done)');
    expect(text()).toContain('Step 3 of 6');
  });

  it('keeps the focus in the card when one of its buttons changes it', async () => {
    await press('Start the introduction');
    expect(region().contains(document.activeElement)).toBe(true);

    for (let step = 1; step <= 5; step++) await press('Skip');
    await press('Next');

    expect(text()).toContain('You have finished the introduction');
    expect(region().contains(document.activeElement)).toBe(true);
    await press('Done');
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
    expect(text()).toContain('Step 2 of 6');
  });

  describe('the timer step', () => {
    it('is done when a timer runs, and then offers to stop it', async () => {
      const stop = vi.fn();
      fixture.componentInstance.stopTimerRequested.subscribe(stop);
      await toTimer();
      expect(text()).toContain('Step 5 of 6');
      expect(button('Next')).toBeUndefined();

      await set('timerRunning', true);

      expect(live().textContent).toContain('Done: Start a timer');
      expect(button('Next')).toBeTruthy();
      await press('Stop the timer');
      expect(stop).toHaveBeenCalledOnce();
      expect(region().contains(document.activeElement)).toBe(true);

      // The canvas says the timer is gone: the step stays done.
      await set('timerRunning', false);
      expect(button('Stop the timer')).toBeUndefined();
      expect(button('Next')).toBeTruthy();
      expect(stop).toHaveBeenCalledOnce();
    });

    it.each(['Next', 'End'])('leaves the timer alone on %s', async (name) => {
      const stop = vi.fn();
      fixture.componentInstance.stopTimerRequested.subscribe(stop);
      await toTimer();
      await set('timerRunning', true);

      await press(name);

      expect(stop).not.toHaveBeenCalled();
    });

    it('offers only Next for a timer that ran when it began', async () => {
      await set('timerRunning', true);
      await toTimer();

      expect(text()).toContain('A timer is already running');
      expect(button('Stop the timer')).toBeUndefined();
      await press('Next');
      expect(text()).toContain('Step 6 of 6');
    });

    it('says before the step that the other people will see the timer', async () => {
      const note = 'The other people on this board will see the timer too.';
      await toTimer();
      expect(text()).not.toContain(note);

      await set('others', true);

      expect(text()).toContain(note);
    });
  });

  describe('the sharing step and the end', () => {
    it('rings Share in the sharing step and goes on with Next', async () => {
      await toTimer();
      await press('Skip');

      expect(text()).toContain('Invite others');
      expect(controlRect).toHaveBeenCalledWith('share');
      await press('Next');
      expect(text()).toContain('You have finished the introduction');
    });

    it('leaves the step out, and out of the count, for a person who may not share', async () => {
      await set('canShare', false);
      await toTimer();
      expect(text()).toContain('Step 5 of 5');

      await press('Skip');

      expect(text()).toContain('You have finished the introduction');
    });

    it('asks for a board of their own and closes', async () => {
      const newBoard = vi.fn();
      fixture.componentInstance.newBoardRequested.subscribe(newBoard);
      await toTimer();
      await press('Skip');
      await press('Next');

      await press('New board');

      expect(newBoard).toHaveBeenCalledOnce();
      expect(introduction.boardId()).toBeNull();
    });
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
      expect(text()).toContain('Step 3 of 6');
      await did('element-moved');
      expect(text()).toContain('Step 4 of 6');
    });

    it('takes nothing done on another board', async () => {
      await press('Start the introduction');
      introduction.did('b', 'note-added');
      await fixture.whenStable();
      expect(text()).toContain('Step 1 of 6');
    });

    it('does not come back after Not now', async () => {
      await press('Not now');
      reload();
      introduction.offer('a');
      expect(introduction.boardId()).toBeNull();
    });

    it('is over after the last step', async () => {
      await toTimer();
      expect(live().textContent).toContain('Done: Connect two notes');
      await press('Skip');
      await press('Next');
      expect(text()).toContain('You have finished the introduction');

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
      expect(text()).toContain('Step 2 of 6');
      await press('End');
      introduction.offer('a');
      expect(introduction.boardId()).toBeNull();
    });
  });
});
