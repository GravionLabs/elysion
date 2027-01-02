import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useI18n } from '../i18n';
import type { SceneStore } from '../scene-store';
import { fieldLabels } from './field-labels';

interface Props {
  /** Tells that the scene or the view changed. */
  store: SceneStore;
  /** Whether a label opens the dialog: not for a viewer and not during an open voting, there it is only text. */
  editable: boolean;
  /** A label was chosen: the element's id, and the label for the focus to come back to. */
  onOpen: (elementId: string, label: HTMLElement) => void;
}

/**
 * The names and meanings of the fields as small labels on the board (#1380, #1381). A layer of our own over the canvas, like the vote badges:
 * it lets every pointer event through except those on a label, and is no part of the scene (not synced, not exported).
 */
export function FieldLabels({ store, editable, onOpen }: Props) {
  const { t } = useI18n();
  const snapshot = useSyncExternalStore(store.subscribe, store.get);
  const labels = useMemo(
    // The store holds Excalidraw's elements; its type names only what the minimap reads of them.
    () =>
      snapshot
        ? fieldLabels(
            snapshot.elements as Parameters<typeof fieldLabels>[0],
            snapshot,
            t.fieldMeaningWords,
          )
        : [],
    [snapshot, t],
  );
  const layerRef = useRef<HTMLDivElement>(null);

  // The wheel over a label pans and zooms the board as it does beside it. Excalidraw takes a wheel of its canvas only,
  // and React's listener could not keep the page from zooming (it is passive).
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      layer.parentElement
        ?.querySelector('canvas.interactive')
        ?.dispatchEvent(new WheelEvent(event.type, event));
    };
    layer.addEventListener('wheel', onWheel, { passive: false });
    return () => layer.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div ref={layerRef} className="elysion-field-labels">
      {labels.map((label) => {
        const content = (
          <>
            <span className="elysion-field-label__name">{label.text}</span>
            {label.double && (
              <span className="elysion-field-label__double">
                <span aria-hidden="true">⧉ </span>
                {t.fieldLabelDouble}
              </span>
            )}
          </>
        );
        const shared = {
          className: 'elysion-field-label',
          title: label.text,
          style: { left: label.x, top: label.y, maxWidth: label.maxWidth },
        };
        return editable ? (
          <button
            key={label.id}
            type="button"
            {...shared}
            data-field-label={label.id}
            onClick={(event) => onOpen(label.id, event.currentTarget)}
          >
            {content}
          </button>
        ) : (
          // Marked for the vote mode: a press on it counts as one on the board (VoteBadges.tsx).
          <span key={label.id} {...shared} data-field-label={label.id} data-field-label-text="">
            {content}
          </span>
        );
      })}
    </div>
  );
}
