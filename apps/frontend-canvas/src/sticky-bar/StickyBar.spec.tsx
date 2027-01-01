import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider, type Locale } from '../i18n';
import { SceneStore } from '../scene-store';
import { seenColor } from '../sticky-dark';
import { STICKY_COLORS, createStickyNote, paperColor, type StickyColor } from '../sticky-note';
import { StickyBar } from './StickyBar';

const [yellow, , red] = STICKY_COLORS;

function show({
  colors = [yellow],
  state = {},
  theme = 'light',
  locale = 'en',
}: {
  colors?: StickyColor[];
  state?: object;
  theme?: 'light' | 'dark';
  locale?: Locale;
} = {}) {
  const notes = colors.map((color, i) => createStickyNote(color, { x: 300 + i * 250, y: 300 }));
  const api = {
    getSceneElements: () => notes.flat(),
    getAppState: () => ({
      selectedElementIds: Object.fromEntries(notes.map(([card]) => [card.id, true])),
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 },
      width: 1000,
      height: 700,
      ...state,
    }),
  } as unknown as ExcalidrawImperativeAPI;
  const onColor = vi.fn();
  const onMore = vi.fn();
  const root = document.createElement('div');
  root.innerHTML = '<div class="excalidraw" tabindex="0"></div>';
  document.body.append(root);
  render(
    <I18nProvider locale={locale}>
      <StickyBar
        apiRef={{ current: api }}
        rootRef={{ current: root }}
        store={new SceneStore()}
        theme={theme}
        onColor={onColor}
        onMore={onMore}
      />
    </I18nProvider>,
  );
  return { onColor, onMore, root };
}

const pressed = () =>
  screen
    .queryAllByRole('button', { pressed: true })
    .map((button) => button.getAttribute('aria-label'));

describe('StickyBar', () => {
  it('has the eight colors and More options, and reports what was chosen', () => {
    const { onColor, onMore } = show();
    const bar = screen.getByRole('toolbar', { name: 'Note color' });
    expect(within(bar).getAllByRole('button')).toHaveLength(9);
    fireEvent.click(within(bar).getByRole('button', { name: 'Red' }));
    expect(onColor).toHaveBeenCalledWith(red);
    fireEvent.click(within(bar).getByRole('button', { name: 'More options' }));
    expect(onMore).toHaveBeenCalledOnce();
  });

  it('is named in German', () => {
    show({ locale: 'de' });
    const bar = screen.getByRole('toolbar', { name: 'Farbe der Notiz' });
    expect(within(bar).getByRole('button', { name: 'Rot' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: 'Weitere Optionen' })).toBeTruthy();
  });

  it('marks the color all notes share, and none when they differ', () => {
    show({ colors: [red, red] });
    expect(pressed()).toEqual(['Red']);
  });

  it('marks none for different colors', () => {
    show({ colors: [red, yellow] });
    expect(pressed()).toEqual([]);
  });

  it('shows the colors as they are seen in the dark theme', () => {
    show({ theme: 'dark' });
    const paper = screen.getByRole('button', { name: 'Yellow' }).querySelector('path');
    expect(paper?.getAttribute('fill')).toBe(seenColor(paperColor(yellow), 'dark'));
  });

  it.each([
    'selectedElementsAreBeingDragged',
    'resizingElement',
    'isResizing',
    'isRotating',
    'editingTextElement',
    'newElement',
  ])('is not shown while %s', (key) => {
    show({ state: { [key]: true } });
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('moves with the arrow keys, Home and End, and Escape goes back to the canvas', () => {
    const { root } = show();
    const button = (name: string) => screen.getByRole('button', { name });
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    button('Yellow').focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(button('Orange'));
    press('ArrowLeft');
    press('ArrowLeft');
    expect(document.activeElement).toBe(button('More options'));
    press('Home');
    expect(document.activeElement).toBe(button('Yellow'));
    press('End');
    expect(document.activeElement).toBe(button('More options'));
    press('Escape');
    expect(document.activeElement).toBe(root.querySelector('.excalidraw'));
  });

  it('takes no focus from the canvas with the mouse', () => {
    show();
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Red' }))).toBe(false);
  });
});
