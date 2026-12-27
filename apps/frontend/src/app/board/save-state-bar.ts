import { Component, input } from '@angular/core';

/** What the board page says about the saving of the board: it keeps failing, or it works again; `null`: nothing to say. */
export type SaveStateNotice = 'failing' | 'restored' | null;

/**
 * Says that the board is not being stored (#1119), for as long as the realtime service reports that its save keeps failing, and
 * afterwards that it is stored again. The connection is up then; an outage is the offline bar's to tell. The container is a
 * polite live region that is always there, so that what appears in it is announced.
 */
@Component({
  selector: 'app-save-state-bar',
  styleUrl: './save-state-bar.scss',
  templateUrl: './save-state-bar.html',
})
export class SaveStateBar {
  readonly state = input<SaveStateNotice>(null);
}
