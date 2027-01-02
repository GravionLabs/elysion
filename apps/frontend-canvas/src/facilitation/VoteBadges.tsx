import { useEffect, useRef, useSyncExternalStore } from 'react';
import { en, useI18n, type Messages } from '../i18n';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { toScene, toScreen, type View } from '../connection-points';
import type { ScenePoint } from '../connector';
import type { SceneStore } from '../scene-store';
import { type VotingSnapshot, voteTarget } from './voting';

/** A press that moves no further than this (screen pixels) before it is released is a click, not a drag. */
export const CLICK_TOLERANCE = 4;

/**
 * The dots of one element are this many pixels apart, and at most this many are drawn (the rest as "+n"). The spacing is
 * the width of a dot's clickable area (24 px, `voting.css`), so neighbours do not overlap; the drawn dot is 20 px.
 */
export const DOT_SPACING = 24;
const MAX_DOTS = 5;
/** Screen pixels: how far the dots' row keeps from the middle of an element vertically. Half a dot's clickable area. */
const DOT_RADIUS = DOT_SPACING / 2;
/** Screen pixels: how far the row of dots reaches left of its anchor: every dot and the "+n" (the widest case). */
const DOT_ROW_WIDTH = (MAX_DOTS + 1) * DOT_SPACING;
/**
 * Screen pixels: half the box of a count, measured in Chromium with Inter and voting.css. A count of three digits ('888')
 * is 51.3 px wide, so its half is 26 px; it is 36 px high.
 */
const COUNT_HALF_WIDTH = 26;
const COUNT_HALF_HEIGHT = 18;

export interface VoteBadgesProps {
  apiRef: { readonly current: ExcalidrawImperativeAPI | null };
  /** The canvas root: pointer positions are relative to it, and clicks are listened for on it. */
  rootRef: { readonly current: HTMLElement | null };
  /** Tells that the scene, the selection or the view changed. */
  store: SceneStore;
  voting: VotingSnapshot;
  /** The person clicked an element (or a dot of their own, `onRetract`) while a voting was open. */
  onVote: (elementId: string) => void;
  onRetract: (elementId: string) => void;
}

export function currentView(api: ExcalidrawImperativeAPI): View {
  const { scrollX, scrollY, zoom } = api.getAppState();
  return { scrollX, scrollY, zoom: zoom.value };
}

/** The top-right corner of an element, in scene coordinates, turned with the element. */
export function topRightCorner(element: ExcalidrawElement): ScenePoint {
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  const dx = element.width / 2;
  const dy = -element.height / 2;
  const cos = Math.cos(element.angle);
  const sin = Math.sin(element.angle);
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

/** The middle of an element, in scene coordinates. */
export function middleOf(element: ExcalidrawElement): ScenePoint {
  return { x: element.x + element.width / 2, y: element.y + element.height / 2 };
}

/**
 * Where a count sits: on the corner, and moved out along the diagonal when the element is so small that the count's box
 * would cover its middle. The anchor is the box's centre, in screen pixels, so the marks keep their size at every zoom.
 */
export function countAnchor(corner: ScenePoint, middle: ScenePoint): ScenePoint {
  const dx = corner.x - middle.x;
  const dy = corner.y - middle.y;
  // The box around the corner covers the middle exactly when the middle is inside it.
  if (Math.abs(dx) >= COUNT_HALF_WIDTH || Math.abs(dy) >= COUNT_HALF_HEIGHT) return corner;
  const distance = Math.hypot(dx, dy);
  const ux = distance === 0 ? Math.SQRT1_2 : dx / distance;
  const uy = distance === 0 ? -Math.SQRT1_2 : dy / distance;
  // The shortest reach along the direction at which the middle is outside the box.
  const reach = 1 / Math.max(Math.abs(ux) / COUNT_HALF_WIDTH, Math.abs(uy) / COUNT_HALF_HEIGHT);
  return { x: middle.x + ux * reach, y: middle.y + uy * reach };
}

/**
 * Where the dots of an element start: on the corner. The row runs to the left of it, DOT_RADIUS above and below. Only
 * when that row would cover the middle (an element too small for its marks) are the dots raised above the middle.
 */
export function dotsAnchor(corner: ScenePoint, middle: ScenePoint): ScenePoint {
  const dx = corner.x - middle.x;
  const dy = corner.y - middle.y;
  // The first dot's button reaches DOT_RADIUS right of the corner, the row DOT_ROW_WIDTH left of it.
  const rowCoversMiddle = dx > -DOT_RADIUS && dx < DOT_ROW_WIDTH && Math.abs(dy) < DOT_RADIUS;
  if (!rowCoversMiddle) return corner;
  return { x: corner.x, y: Math.min(corner.y, middle.y - DOT_RADIUS) };
}

/** How the person is told what is left: the hint under the votes. `limited`: only the framed elements take votes. */
export function hintText(left: number, total: number, t: Messages = en, limited = false): string {
  if (left <= 0) return t.votesNone;
  return limited ? t.votesLeftFramed(left, total) : t.votesLeft(left, total);
}

/**
 * Dot voting on the canvas (docs/specs/frontend.md, "Facilitation: voting"; viewers vote too, ADR 0029). While a session is open, each element
 * shows the person's **own** votes as small dots at its top-right corner (nobody else's), a click on an element,
 * without a drag and whatever the tool, casts a vote, and a click on one of the dots takes one back. Once the session is
 * closed, every element with votes shows a count. A layer of our own over the canvas, like the connection points: it
 * lets every pointer event through except those on the dots, and is no part of the scene (not synced, not exported).
 */
export function VoteBadges({ apiRef, rootRef, store, voting, onVote, onRetract }: VoteBadgesProps) {
  const { t } = useI18n();
  // Re-render whenever Excalidraw reports a change of the scene, the selection or the view.
  useSyncExternalStore(store.subscribe, store.get);
  // The listeners below are added once; they read the latest of these.
  const latest = useRef({ voting, onVote });
  latest.current = { voting, onVote };

  // The vote mode: a click (a press and a release at nearly the same place) on an element casts a vote.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let down: { x: number; y: number } | null = null;
    // The canvas, or a field name that is only text and lies on it (fields/FieldLabels.tsx).
    const onBoard = (target: EventTarget | null) =>
      target instanceof HTMLCanvasElement ||
      (target instanceof Element && target.closest('[data-field-label-text]') !== null);
    const onDown = (event: PointerEvent) => {
      down =
        event.button === 0 && onBoard(event.target) ? { x: event.clientX, y: event.clientY } : null;
    };
    const onUp = (event: PointerEvent) => {
      const pressed = down;
      down = null;
      const { voting: state } = latest.current;
      const api = apiRef.current;
      if (!pressed || !api || state.openSessionId === null) return;
      if (event.button !== 0 || !onBoard(event.target)) return;
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_TOLERANCE)
        return;
      // The tool does not matter: nobody can draw while a voting is open (voting-lock.ts), whatever was picked before.
      const box = root.getBoundingClientRect();
      const view = currentView(api);
      const point = toScene({ x: event.clientX - box.left, y: event.clientY - box.top }, view);
      const target = voteTarget(api.getSceneElements(), point, view.zoom, state.elementIds);
      if (target) latest.current.onVote(target.id);
    };
    root.addEventListener('pointerdown', onDown, true);
    root.addEventListener('pointerup', onUp, true);
    return () => {
      root.removeEventListener('pointerdown', onDown, true);
      root.removeEventListener('pointerup', onUp, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const api = apiRef.current;
  const session = voting.view;
  if (!api || !session) return null;
  const view = currentView(api);
  const elements = api.getSceneElements();
  const byId = new Map(elements.map((element) => [element.id, element]));
  const open = session.status === 'open' && voting.openSessionId === session.id;

  const corner = (element: ExcalidrawElement) => toScreen(topRightCorner(element), view);
  const middle = (element: ExcalidrawElement) => toScreen(middleOf(element), view);

  const dots = open
    ? Object.entries(voting.own).flatMap(([elementId, count]) => {
        const element = byId.get(elementId);
        return element && count > 0 ? [{ element, count }] : [];
      })
    : [];
  const counts = !open
    ? (session.tally ?? []).flatMap((entry) => {
        const element = byId.get(entry.elementId);
        return element ? [{ element, count: entry.count }] : [];
      })
    : [];
  const left = Math.max(0, session.votesPerPerson - session.myVotes);

  return (
    <>
      <div className="elysion-vote-badges" aria-hidden="true">
        {dots.map(({ element, count }) => {
          const at = dotsAnchor(corner(element), middle(element));
          const shown = Math.min(count, MAX_DOTS);
          return (
            <div
              key={element.id}
              className="elysion-vote-dots"
              data-vote-dots={element.id}
              style={{ left: at.x, top: at.y }}
            >
              {Array.from({ length: shown }, (_, index) => (
                <button
                  key={index}
                  type="button"
                  tabIndex={-1}
                  className="elysion-vote-dot"
                  data-vote-dot={element.id}
                  style={{ right: index * DOT_SPACING }}
                  onClick={() => onRetract(element.id)}
                />
              ))}
              {count > MAX_DOTS && (
                <span className="elysion-vote-more" style={{ right: MAX_DOTS * DOT_SPACING }}>
                  +{count - MAX_DOTS}
                </span>
              )}
            </div>
          );
        })}
        {counts.map(({ element, count }) => {
          const at = countAnchor(corner(element), middle(element));
          return (
            <div
              key={element.id}
              className="elysion-vote-count"
              data-vote-count={element.id}
              style={{ left: at.x, top: at.y }}
            >
              {count}
            </div>
          );
        })}
      </div>
      {open && (
        <div className="elysion-vote-hint" role="status">
          {hintText(left, session.votesPerPerson, t, voting.elementIds !== null)}
        </div>
      )}
    </>
  );
}
