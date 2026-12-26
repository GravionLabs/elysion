import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
} from '@angular/core';
import { keepFocusInside, tabbable } from '../shared/focus-trap';

let nextId = 0;

/**
 * A modal panel of the admin pages (the detail of a person or a group, a confirmation): a dialog with a heading, focus that goes
 * into it and comes back to the button that opened it, Tab that stays inside, and Escape or a click outside that close it.
 */
@Component({
  selector: 'app-admin-dialog',
  styleUrl: './admin-shared.scss',
  templateUrl: './admin-dialog.html',
})
export class AdminDialog {
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly heading = input.required<string>();
  readonly closed = output();

  protected readonly titleId = `admin-dialog-title-${nextId++}`;

  constructor() {
    // The button that opened the dialog gets the focus back when it is gone (WCAG 2.4.3).
    const opener = document.activeElement;
    inject(DestroyRef).onDestroy(() => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      }
    });
    // The focus goes in once the content is there: to the first field or button after the close button.
    queueMicrotask(() => {
      const panel = this.#panel();
      const first = (panel && tabbable(panel)[1]) ?? panel;
      first?.focus();
    });
  }

  #panel(): HTMLElement | null {
    return this.#host.nativeElement.querySelector('.dialog');
  }

  // On the document, not on the dialog: when the button that had the focus is removed (a person was added, a vote was removed)
  // the focus falls to the page, and Escape would no longer reach the dialog. Only the topmost dialog closes.
  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.#isTopmost()) {
      this.closed.emit();
    }
  }

  #isTopmost(): boolean {
    const dialogs = document.querySelectorAll('app-admin-dialog');
    return dialogs[dialogs.length - 1] === this.#host.nativeElement;
  }

  // `keydown.tab` would not match Shift+Tab, so all keys come here. On the document for the same reason as Escape.
  @HostListener('document:keydown', ['$event'])
  protected trapFocus(event: KeyboardEvent): void {
    const panel = this.#panel();
    if (panel && this.#isTopmost()) {
      keepFocusInside(event, panel);
    }
  }
}
