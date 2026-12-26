import {
  Component,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { ExportFormat } from '../board/download';
import type { TemplateInfo } from '../board/template-api';
import type { Theme } from '../theme/theme.service';
import type { ExportRequest } from './export-menu';
import { ExportMenu } from './export-menu';
import { TemplateMenu } from './template-menu';

/**
 * The board menu of the top bar (#951): what is done to the board as a whole and not while facilitating it: Import, Templates,
 * Export, the shape library, History and the theme. The Templates and Export menus are the ones they were, moved in.
 */
@Component({
  imports: [ExportMenu, TemplateMenu],
  selector: 'app-board-menu',
  styleUrl: './board-menu.scss',
  templateUrl: './board-menu.html',
})
export class BoardMenu {
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  readonly theme = input.required<Theme>();
  readonly themeTitle = input.required<string>();
  readonly hasSelection = input(false);
  readonly exporting = input<ExportFormat | null>(null);
  readonly libraryOpen = input(false);
  /** A viewer: Import, Templates and the library, which only change the board, are not offered. */
  readonly readOnly = input(false);

  readonly importChosen = output<File>();
  readonly templateChosen = output<TemplateInfo>();
  readonly saveTemplateRequested = output<{ selectionOnly: boolean }>();
  readonly exportRequested = output<ExportRequest>();
  readonly libraryToggle = output();
  readonly historyToggle = output();
  readonly themeToggle = output();

  protected readonly open = signal(false);

  protected toggle(): void {
    this.open.update((open) => !open);
  }

  protected chooseImport(event: Event): void {
    const fileInput = event.target as HTMLInputElement;
    const file = fileInput.files?.[0];
    fileInput.value = ''; // the same file can be chosen again
    if (file) {
      this.importChosen.emit(file);
    }
  }

  /** The menu closes and takes its Import button with it: the focus goes to the menu's button, where a dialog of the import gives it back to. */
  protected pickImport(): void {
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
  }

  protected pickLibrary(): void {
    this.open.set(false);
    this.libraryToggle.emit();
  }

  protected pickHistory(): void {
    this.open.set(false);
    this.historyToggle.emit();
  }

  constructor() {
    // The panel stays open while a file is prepared, so that the "Preparing PDF…" label of the Export trigger stays visible
    // (docs/STYLEGUIDE.md: slower work shows progress); it closes when the export is done.
    let wasExporting = false;
    effect(() => {
      const exporting = this.exporting() !== null;
      if (wasExporting && !exporting) {
        this.open.set(false);
      }
      wasExporting = exporting;
    });
    // In the capture phase, so that the inner menu still counts as open when this one decides (it closes itself afterwards).
    this.#host.nativeElement.addEventListener(
      'keydown',
      (event) => this.closeOnEscape(event),
      true,
    );
  }

  @HostListener('document:click', ['$event'])
  protected closeOnOutsideClick(event: Event): void {
    if (this.open() && !this.#host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  /** Escape closes the menu and gives the focus back to its button, unless a menu inside has it to close first. */
  protected closeOnEscape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !this.open()) {
      return;
    }
    const inner = (event.target as HTMLElement).closest('app-template-menu, app-export-menu');
    if (inner?.querySelector('[aria-expanded="true"]')) {
      return; // the inner menu closes itself; the next Escape closes this one
    }
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
  }
}
