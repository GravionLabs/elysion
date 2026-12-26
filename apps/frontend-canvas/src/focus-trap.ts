/**
 * Tab and Shift+Tab inside a modal dialog. The shell has the same in `apps/frontend/src/app/shared/focus-trap.ts`: change both.
 */

const CANDIDATES =
  'a[href], button, input, select, textarea, summary, [contenteditable="true"], [tabindex]';

function isRadio(element: Element | null): element is HTMLInputElement {
  return element instanceof HTMLInputElement && element.type === 'radio' && element.name !== '';
}

function sameRadioGroup(a: Element, b: Element | null): boolean {
  return isRadio(a) && isRadio(b) && a.name === b.name && a.form === b.form;
}

/**
 * The controls in `container` that Tab stops at, in document order: not the disabled or hidden ones, and of a group of radio
 * buttons only the chosen one (when none is chosen, the first going forward and the last going back).
 */
export function tabbable(container: HTMLElement, backwards = false): HTMLElement[] {
  const all = [...container.querySelectorAll<HTMLElement>(CANDIDATES)].filter(
    (element) =>
      element.getAttribute('tabindex') !== '-1' &&
      !element.matches(':disabled, input[type="hidden"]') &&
      !element.closest('[hidden], [inert], fieldset[disabled]') &&
      // Hidden by CSS; not every DOM has this.
      (element.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
  const ordered = backwards ? [...all].reverse() : all;
  const stops = ordered.filter((element) => {
    if (!isRadio(element) || element.checked) return true;
    const group = ordered.filter((other) => sameRadioGroup(element, other));
    return !group.some((other) => (other as HTMLInputElement).checked) && group[0] === element;
  });
  return backwards ? stops.reverse() : stops;
}

/**
 * Moves the focus to the next control of `container` for a Tab key press, from the last one to the first and back. The focus
 * is moved here and not left to the browser: the browser would leave the dialog after its last control, and some skip
 * buttons. A focus that is not in the dialog (the control that had it was removed or disabled) comes back into it.
 */
export function keepFocusInside(event: KeyboardEvent, container: HTMLElement): void {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const backwards = event.shiftKey;
  const items = tabbable(container, backwards);
  if (backwards) items.reverse();
  if (items.length === 0) {
    container.focus();
    return;
  }
  const active = document.activeElement;
  const wanted = backwards ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  const next =
    active && container.contains(active)
      ? items.find(
          (item) =>
            item !== active &&
            !sameRadioGroup(item, active) &&
            (active.compareDocumentPosition(item) & wanted) !== 0 &&
            // Going back from the container itself, what it contains counts as following it.
            (active !== container || !backwards),
        )
      : undefined;
  (next ?? items[0]).focus();
}
