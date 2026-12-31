import { Component, input, output } from '@angular/core';

/**
 * Says that Elysion was updated and this tab is too old to go on (ADR 0037, area 4), with what a reload does to the changes
 * that were not sent. The container is a polite live region that is always there, so that what appears in it is announced.
 */
@Component({
  selector: 'app-outdated-bar',
  styleUrl: './outdated-bar.scss',
  templateUrl: './outdated-bar.html',
})
export class OutdatedBar {
  /** Whether the realtime service refuses this tab. */
  readonly outdated = input(false);
  /** The changes made on this device that the board does not have. */
  readonly pending = input(0);
  /** Whether those changes are stored on this device. */
  readonly stored = input(false);

  /** The person wants the page loaded again. */
  readonly reload = output();
  /** The person wants a copy of the board as a file. */
  readonly downloadCopy = output();
}
