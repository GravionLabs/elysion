import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider, type Locale } from '../i18n';
import { Toolbar, type ToolbarProps } from '../Toolbar';
import { DEFAULT_STAMP, STAMPS } from '../stamp';

const renderToolbar = (props: Partial<ToolbarProps> = {}, locale: Locale = 'en') => {
  const onStamp = vi.fn();
  const toolbar = (change: Partial<ToolbarProps> = {}) => (
    <I18nProvider locale={locale}>
      <Toolbar
        activeTool="selection"
        onSelect={() => {}}
        onStamp={onStamp}
        {...props}
        {...change}
      />
    </I18nProvider>
  );
  const { rerender } = render(toolbar());
  return { onStamp, update: (change: Partial<ToolbarProps>) => rerender(toolbar(change)) };
};
const main = () => screen.getByTestId('elysion-tool-stamp');
const openMenu = () => fireEvent.click(screen.getByTestId('elysion-stamp-choose'));
const choices = () => screen.getAllByRole('menuitemradio');
const named = (name: string) => STAMPS.find((stamp) => stamp.name === name)!;

describe('the stamp button', () => {
  it('shows the current stamp and starts with it', () => {
    const { onStamp } = renderToolbar({ stamp: named('Rocket') });

    expect(screen.getByRole('button', { name: 'Stamp' })).toBe(main());
    expect(main().textContent).toBe('🚀');
    expect(main().getAttribute('title')).toBe('Stamp (Rocket)');
    expect(main().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(main());
    expect(onStamp).toHaveBeenCalledWith(named('Rocket'));
  });

  it('is pressed while stamping, and a click then ends it', () => {
    const { onStamp } = renderToolbar({ stamping: true });

    expect(main().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(main());
    expect(onStamp).toHaveBeenCalledWith(null);
  });

  it('is not there for a viewer', () => {
    renderToolbar({ readOnly: true });

    expect(screen.queryByTestId('elysion-tool-stamp')).toBeNull();
    expect(screen.queryByTestId('elysion-stamp-choose')).toBeNull();
  });

  it('is disabled with the reason while the board is locked, and its open menu closes for good', () => {
    const { onStamp, update } = renderToolbar();
    openMenu();
    expect(screen.getByRole('menu')).toBeTruthy();

    update({ lockedReason: 'The voting “Pick” is open.' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(main().getAttribute('aria-disabled')).toBe('true');
    expect(main().getAttribute('title')).toBe('Stamp (Thumbs up): The voting “Pick” is open.');
    fireEvent.click(main());
    openMenu();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onStamp).not.toHaveBeenCalled();

    update({});
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('the menu of the stamps', () => {
  it.each([
    [
      'en',
      'Grinning face, Smiling face, Neutral face, Frowning face, Crying face, Thumbs up, Thumbs down, Heart, Star, Rocket, Fire, Idea, Party, Check mark, Question mark, Warning',
    ],
    [
      'de',
      'Grinsendes Gesicht, Lächelndes Gesicht, Neutrales Gesicht, Trauriges Gesicht, Weinendes Gesicht, Daumen hoch, Daumen runter, Herz, Stern, Rakete, Feuer, Idee, Konfetti, Häkchen, Fragezeichen, Warnung',
    ],
  ] as const)(
    'has every stamp with its name as tooltip and accessible name (%s)',
    (locale, all) => {
      renderToolbar({}, locale);
      openMenu();

      const names = all.split(', ');
      expect(choices().map((choice) => choice.getAttribute('aria-label'))).toEqual(names);
      expect(choices().map((choice) => choice.getAttribute('title'))).toEqual(names);
      expect(choices().map((choice) => choice.textContent)).toEqual(STAMPS.map((s) => s.emoji));
    },
  );

  it('starts stamping with the choice and closes', () => {
    const { onStamp } = renderToolbar();
    openMenu();

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Heart' }));

    expect(onStamp).toHaveBeenCalledWith(named('Heart'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moves with the keys from the current stamp, and Escape closes it', () => {
    renderToolbar({ stamp: DEFAULT_STAMP });
    openMenu();
    const focused = () => document.activeElement?.getAttribute('aria-label');
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

    expect(focused()).toBe('Thumbs up');
    for (const [key, name] of [
      ['ArrowRight', 'Thumbs down'],
      ['ArrowDown', 'Fire'],
      ['ArrowUp', 'Thumbs down'],
      ['End', 'Warning'],
      ['ArrowRight', 'Grinning face'],
      ['ArrowLeft', 'Warning'],
      ['Home', 'Grinning face'],
    ]) {
      press(key);
      expect(focused(), key).toBe(name);
    }
    press('Escape');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(focused()).toBe('Choose a stamp');
  });

  it('closes with a press elsewhere', () => {
    renderToolbar();
    openMenu();

    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole('menu')).toBeNull();
  });
});
