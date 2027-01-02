import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n';
import type { SceneSnapshot } from '../minimap-geometry';
import { SceneStore } from '../scene-store';
import { FieldLabels } from './FieldLabels';

afterEach(cleanup);

const snapshot = (scrollX = 0, names = ['Goal', 'goal', 'Risks']): SceneSnapshot => ({
  elements: names.map((name, i) => ({
    id: `e${i}`,
    type: 'rectangle',
    x: 10,
    y: 10 + i * 100,
    width: 100,
    height: 60,
    angle: 0,
    customData: { elysionSlot: name },
  })) as SceneSnapshot['elements'],
  scrollX,
  scrollY: 0,
  zoom: 1,
  width: 800,
  height: 600,
});

function draw(editable: boolean, locale: 'en' | 'de' = 'en') {
  const store = new SceneStore();
  store.set(snapshot());
  const onOpen = vi.fn<(id: string, label: HTMLElement) => void>();
  const view = render(
    <I18nProvider locale={locale}>
      <FieldLabels store={store} editable={editable} onOpen={onOpen} />
    </I18nProvider>,
  );
  return { store, onOpen, ...view };
}

describe('FieldLabels', () => {
  it('shows each name with the whole text in tooltip and accessible name, and marks doubles', () => {
    draw(true);

    const risks = screen.getByRole('button', { name: 'Risks' });
    expect(risks.getAttribute('title')).toBe('Risks');
    expect(risks.textContent).not.toContain('double');
    const goals = screen.getAllByRole('button', { name: /^Goal\s*double$/i });
    expect(goals.map((goal) => goal.textContent)).toEqual(['Goal⧉ double', 'goal⧉ double']);
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });

  it('says double in German', () => {
    draw(true, 'de');
    expect(screen.getByRole('button', { name: /^Goal\s*doppelt$/ })).toBeTruthy();
  });

  it('follows the view', () => {
    const { store } = draw(true);
    const label = () => screen.getByRole('button', { name: 'Risks' });
    expect(label().style.left).toBe('10px');

    act(() => store.set(snapshot(30)));

    expect(label().style.left).toBe('40px');
  });

  it('opens the element with a click, and is a button so that Enter does the same', () => {
    const { onOpen } = draw(true);
    const label = screen.getByRole('button', { name: 'Risks' });

    fireEvent.click(label);

    expect(onOpen).toHaveBeenCalledExactlyOnceWith('e2', label);
    expect(label.tagName).toBe('BUTTON');
    expect(label.getAttribute('type')).toBe('button');
    expect(label.tabIndex).toBe(0);
  });

  it('is only text when it cannot be edited', () => {
    const { onOpen, container } = draw(false);

    expect(screen.queryByRole('button')).toBeNull();
    const label = screen.getByTitle('Risks');
    fireEvent.click(label);
    expect(onOpen).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[data-field-label-text]')).toHaveLength(3);
  });

  it('hands a wheel over a label on to the canvas', () => {
    const store = new SceneStore();
    store.set(snapshot());
    const { container } = render(
      <div>
        <canvas className="interactive" />
        <FieldLabels store={store} editable onOpen={() => undefined} />
      </div>,
    );
    const onWheel = vi.fn<(event: Event) => void>();
    container.querySelector('canvas')!.addEventListener('wheel', onWheel);

    const taken = !fireEvent.wheel(screen.getByTitle('Risks'), { deltaY: 40, ctrlKey: true });

    expect(taken).toBe(true);
    expect(onWheel).toHaveBeenCalledOnce();
    expect(onWheel.mock.calls[0][0]).toMatchObject({ deltaY: 40, ctrlKey: true });
  });

  it('shows a meaning in the language of the app', () => {
    const store = new SceneStore();
    store.set({
      ...snapshot(0, ['']),
      elements: snapshot(0, ['']).elements.map((element) => ({
        ...element,
        customData: { elysionMeaning: { kind: 'past-action', part: 'effect', number: 3 } },
      })) as SceneSnapshot['elements'],
    });
    render(
      <I18nProvider locale="de">
        <FieldLabels store={store} editable onOpen={() => {}} />
      </I18nProvider>,
    );

    expect(screen.getByRole('button').textContent).toBe('Frühere Maßnahme 3: Wirkung');
  });
});
