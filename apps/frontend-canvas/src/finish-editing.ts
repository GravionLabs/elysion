import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';

/** Where the pointer was last, as the browser told it. */
export type LastPointer = Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerId' | 'pointerType'>;

/**
 * Ends what the person is in the middle of on the canvas and keeps it as it is: a text or the name of a frame that is being
 * typed, a drag or a stroke with the button still down, a line with several points. Excalidraw's view mode stops only what
 * begins after it, so this runs before the canvas is locked (#1306). Its dialogs that would add elements
 * and its context menu, which keeps the items it was opened with, are closed.
 * There is no public API for these, so each ends the way the person would end it.
 */
export function finishEditing(
  api: ExcalidrawImperativeAPI,
  root: HTMLElement,
  pointer: LastPointer | null,
): void {
  const state = api.getAppState();
  // Escape keeps the text. Not bubbling: the key is for the text only, not for who listens for Escape on the page.
  root
    .querySelector('textarea.excalidraw-wysiwyg')
    ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
  if (state.editingFrame && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  if (state.cursorButton === 'down' && pointer) {
    const { clientX, clientY, pointerId, pointerType } = pointer;
    window.dispatchEvent(
      new PointerEvent('pointerup', { clientX, clientY, pointerId, pointerType, button: 0 }),
    );
  }
  const { multiElement, editingLinearElement, openDialog, pasteDialog, contextMenu } =
    api.getAppState();
  if (multiElement || editingLinearElement) {
    root.querySelector('.excalidraw')?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
  }
  if (openDialog?.name === 'ttd') api.updateScene({ appState: { openDialog: null } });
  if (contextMenu) api.updateScene({ appState: { contextMenu: null } });
  if (pasteDialog.shown) {
    api.updateScene({ appState: { pasteDialog: { shown: false, data: null } } });
  }
}
