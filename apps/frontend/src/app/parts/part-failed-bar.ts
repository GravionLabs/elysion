import { Component, inject } from '@angular/core';
import { PAGE_LOCATION, PartLoading } from './part-loading';

/**
 * "A part of Elysion could not be loaded" with **Reload** (#1241), over the page, which goes on working. The container is a
 * polite live region that is always there, so that what appears in it is announced. There is one, however often a part fails.
 */
@Component({
  selector: 'app-part-failed-bar',
  styleUrl: './part-failed-bar.scss',
  templateUrl: './part-failed-bar.html',
})
export class PartFailedBar {
  protected readonly parts = inject(PartLoading);
  readonly #location = inject(PAGE_LOCATION);

  protected reload(): void {
    this.parts.reload(this.#location);
  }
}
