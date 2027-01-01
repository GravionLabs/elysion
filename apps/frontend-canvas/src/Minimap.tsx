import { useEffect, useReducer, useRef, useSyncExternalStore } from 'react';
import { useI18n } from './i18n';
import {
  computeLayout,
  followViewport,
  minimapToScene,
  toMinimapRect,
  type MinimapLayout,
  type SceneSnapshot,
} from './minimap-geometry';
import type { SceneStore } from './scene-store';

/**
 * The canvas inside the border. The width is what `toolbar.css` leaves it at a root font size of
 * 16px; the canvas is measured, so this one only stands in where nothing is laid out.
 */
export const MINIMAP_SIZE = { width: 198, height: 120 } as const;

/** The width follows Excalidraw's panel, which is set in rem, so it is read from the page. */
const sizeOf = (canvas: HTMLCanvasElement) => ({
  width: canvas.clientWidth || MINIMAP_SIZE.width,
  height: MINIMAP_SIZE.height,
});

export interface MinimapProps {
  store: SceneStore;
  /** Called with the scene point the user picked; the host scrolls it to the center of the canvas. */
  onPan: (center: { x: number; y: number }) => void;
}

function draw(canvas: HTMLCanvasElement, snapshot: SceneSnapshot, layout: MinimapLayout): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  const dpr = window.devicePixelRatio || 1;
  const size = sizeOf(canvas);
  canvas.width = size.width * dpr;
  canvas.height = size.height * dpr;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, size.width, size.height);

  const css = getComputedStyle(canvas);
  const subtle = css.getPropertyValue('--c-text-subtle').trim() || '#6b7086';
  const primary = css.getPropertyValue('--c-primary').trim() || '#6366f1';
  const primarySoft = css.getPropertyValue('--c-primary-soft').trim() || 'rgba(99,102,241,0.08)';

  context.fillStyle = subtle;
  context.globalAlpha = 0.45;
  for (const element of snapshot.elements) {
    const rect = toMinimapRect(element, layout);
    context.fillRect(rect.x, rect.y, Math.max(rect.width, 2), Math.max(rect.height, 2));
  }

  context.globalAlpha = 1;
  const { viewport } = layout;
  context.fillStyle = primarySoft;
  context.fillRect(viewport.x, viewport.y, viewport.width, viewport.height);
  context.strokeStyle = primary;
  context.lineWidth = 1.5;
  context.strokeRect(viewport.x, viewport.y, viewport.width, viewport.height);
}

/** An overview of the whole scene with the visible area marked, like ariadne's minimap. */
export function Minimap({ store, onPan }: MinimapProps) {
  const { t } = useI18n();
  const snapshot = useSyncExternalStore(store.subscribe, store.get);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // While dragging, the mapping is frozen: the layout includes the viewport, so it would otherwise
  // rescale under the pointer whenever the view leaves the content.
  const frozenLayout = useRef<MinimapLayout | null>(null);
  // Bumped when the frozen layout is released, so the minimap re-fits even if no scene change follows.
  const [layoutVersion, refit] = useReducer((version: number) => version + 1, 0);
  const hasContent = !!snapshot && snapshot.elements.length > 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !snapshot || !hasContent) return;
    const frame = requestAnimationFrame(() =>
      draw(
        canvas,
        snapshot,
        frozenLayout.current
          ? followViewport(frozenLayout.current, snapshot)
          : computeLayout(snapshot, sizeOf(canvas)),
      ),
    );
    return () => cancelAnimationFrame(frame);
    // `layoutVersion` is not read in the effect: bumping it is how a released drag asks for a re-fit.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [snapshot, hasContent, layoutVersion]);

  if (!snapshot || !hasContent) return null;

  const panTo = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const layout = frozenLayout.current;
    if (!layout) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    // The pointer stays captured outside the minimap; clamp it so dragging out stops at the edge
    // instead of flying the view away from the content.
    const size = sizeOf(event.currentTarget);
    const x = Math.min(Math.max(event.clientX - bounds.left, 0), size.width);
    const y = Math.min(Math.max(event.clientY - bounds.top, 0), size.height);
    onPan(minimapToScene({ x, y }, layout));
  };

  const release = () => {
    if (!frozenLayout.current) return;
    frozenLayout.current = null;
    refit();
  };

  return (
    <div className="elysion-minimap" role="group" aria-label={t.minimap}>
      <canvas
        ref={canvasRef}
        width={MINIMAP_SIZE.width}
        height={MINIMAP_SIZE.height}
        title={t.minimapTitle}
        onPointerDown={(event) => {
          frozenLayout.current = computeLayout(snapshot, sizeOf(event.currentTarget));
          event.currentTarget.setPointerCapture?.(event.pointerId);
          panTo(event);
        }}
        onPointerMove={(event) => {
          if (frozenLayout.current) panTo(event);
        }}
        onPointerUp={release}
        onPointerCancel={release}
      />
    </div>
  );
}
