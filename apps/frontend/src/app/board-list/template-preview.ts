import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injectable,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { CANVAS_ELEMENT_SRC, CanvasElementLoader } from '../board/canvas-element-loader';
import { TemplateApi } from '../board/template-api';

/** What the canvas element offers without a board: the picture of a scene (#953). */
interface ScenePreviewer {
  previewScene(scene: string): Promise<Blob | null>;
}

/**
 * The preview pictures of the templates (#953): the scene is fetched, then drawn by the canvas's `thumbnailOf`, the same
 * function as the board cards and the history panel. One picture per template and language of the page, kept as an object URL
 * for the life of the app (there are few templates, and the dialog opens again and again).
 */
@Injectable({ providedIn: 'root' })
export class TemplatePreviews {
  readonly #api = inject(TemplateApi);
  readonly #loader = inject(CanvasElementLoader);
  readonly #src = inject(CANVAS_ELEMENT_SRC);
  readonly #urls = new Map<string, Promise<string | null>>();

  /** The object URL of the template's picture, or `null` when it has none (an empty or unreadable scene, a failed request). */
  urlOf(templateId: string): Promise<string | null> {
    let url = this.#urls.get(templateId);
    if (!url) {
      url = this.#render(templateId);
      this.#urls.set(templateId, url);
      // A failure is not remembered: the next time the dialog opens it is tried again.
      void url.then((value) => {
        if (value === null) this.#urls.delete(templateId);
      });
    }
    return url;
  }

  async #render(templateId: string): Promise<string | null> {
    try {
      await this.#loader.load(this.#src);
      const element = customElements.get('elysion-canvas') as unknown as ScenePreviewer | undefined;
      if (!element?.previewScene) return null;
      const template = await new Promise<{ scene: string }>((resolve, reject) => {
        this.#api.get(templateId).subscribe({ next: resolve, error: reject });
      });
      const blob = await element.previewScene(template.scene);
      return blob ? URL.createObjectURL(blob) : null;
    } catch {
      return null;
    }
  }
}

/** The picture on a template's card; the card shows a plain tint until it is drawn, or when the template has none. */
@Component({
  selector: 'app-template-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './template-preview.html',
  styles: `
    :host {
      display: block;
    }

    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  `,
})
export class TemplatePreview {
  readonly #previews = inject(TemplatePreviews);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly #destroyRef = inject(DestroyRef);

  readonly templateId = input.required<string>();

  protected readonly url = signal<string | null>(null);
  /** Set when the card has come into view: a card below the fold costs nothing. */
  readonly #visible = signal(false);

  constructor() {
    afterNextRender(() => {
      if (typeof IntersectionObserver === 'undefined') {
        this.#visible.set(true);
        return;
      }
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          this.#visible.set(true);
          observer.disconnect();
        }
      });
      observer.observe(this.#host.nativeElement);
      this.#destroyRef.onDestroy(() => observer.disconnect());
    });
    effect(() => {
      const id = this.templateId();
      if (!this.#visible()) return;
      void this.#previews.urlOf(id).then((url) => {
        if (this.templateId() === id) this.url.set(url);
      });
    });
  }
}
