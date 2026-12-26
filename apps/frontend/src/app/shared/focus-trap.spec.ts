import { keepFocusInside, tabbable } from './focus-trap';

describe('the focus trap of a dialog', () => {
  let dialog: HTMLElement;
  const byId = (id: string) => document.getElementById(id) as HTMLElement;
  const ids = (backwards = false) => tabbable(dialog, backwards).map((element) => element.id);

  /** Presses Tab with the focus on `from`; returns whether the browser was kept from moving it itself. */
  const tab = (from: string | null, shiftKey = false): boolean => {
    if (from) byId(from).focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
    keepFocusInside(event, dialog);
    return event.defaultPrevented;
  };
  const focused = () => document.activeElement?.id;

  beforeEach(() => {
    document.body.innerHTML = `
      <button id="behind">behind</button>
      <div id="dialog" tabindex="-1">
        <button id="first">first</button>
        <button id="off" disabled>disabled</button>
        <div hidden><input id="hidden" /></div>
        <fieldset disabled><input id="fieldset" /></fieldset>
        <button id="skipped" tabindex="-1">not a tab stop</button>
        <input id="one" type="radio" name="t" />
        <input id="two" type="radio" name="t" checked />
        <input id="a" type="radio" name="u" />
        <input id="b" type="radio" name="u" />
      </div>
      <button id="after">after</button>`;
    dialog = byId('dialog');
  });

  afterEach(() => (document.body.innerHTML = ''));

  it('stops at what can be used, and once at a group of radio buttons', () => {
    expect(ids()).toEqual(['first', 'two', 'a']);
    expect(ids(true)).toEqual(['first', 'two', 'b']);
  });

  it('goes forward and back, from the last to the first and the other way round', () => {
    expect(tab('first')).toBe(true);
    expect(focused()).toBe('two');
    tab('a');
    expect(focused()).toBe('first');
    tab('first', true);
    expect(focused()).toBe('b');
    tab(null, true);
    expect(focused()).toBe('two');
  });

  it('leaves a radio group as a whole', () => {
    tab('b');
    expect(focused()).toBe('first');
    tab('one', true);
    expect(focused()).toBe('first');
  });

  it('starts from the dialog itself and from a control that is no tab stop', () => {
    tab('dialog');
    expect(focused()).toBe('first');
    tab('dialog', true);
    expect(focused()).toBe('b');
    tab('skipped');
    expect(focused()).toBe('two');
  });

  it('brings back a focus that is outside, on the page or behind the dialog', () => {
    tab('behind');
    expect(focused()).toBe('first');
    (document.activeElement as HTMLElement).blur();
    tab(null, true);
    expect(focused()).toBe('b');
  });

  it('keeps the focus on a dialog with nothing to use', () => {
    dialog.innerHTML = '<p>nothing</p>';
    expect(tab('behind')).toBe(true);
    expect(focused()).toBe('dialog');
  });

  it('leaves other keys and Ctrl+Tab to the browser', () => {
    for (const init of [{ key: 'a' }, { key: 'Tab', ctrlKey: true }]) {
      const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
      keepFocusInside(event, dialog);
      expect(event.defaultPrevented).toBe(false);
    }
  });
});
