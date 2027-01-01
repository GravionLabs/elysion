/**
 * Where a control of the toolbar is, for the host (`controlRect` of the element). The names are part of the contract; they
 * are the `data-control` attributes of Toolbar.tsx, and several elements with one name are one control.
 */
export type ControlName = 'sticky' | 'connect' | 'zoom' | 'comments' | 'help';

/** The place of a control in the window, or `null` when it is not shown. */
export function controlRect(root: HTMLElement, name: ControlName): DOMRect | null {
  const boxes = [...root.querySelectorAll<HTMLElement>('[data-control]')]
    .filter((element) => element.dataset['control'] === name)
    .map((element) => element.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0); // `display: none` has no size
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.right));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  return new DOMRect(left, top, right - left, bottom - top);
}
