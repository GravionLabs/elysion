import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasElementLoader } from '../board/canvas-element-loader';
import { TemplatePreview, TemplatePreviews } from './template-preview';

describe('template previews (#953)', () => {
  let http: HttpTestingController;
  let previewScene: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    previewScene = vi.fn().mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    vi.spyOn(customElements, 'get').mockReturnValue({ previewScene } as never);
    let n = 0;
    vi.stubGlobal('URL', {
      createObjectURL: () => `blob:${++n}`,
      revokeObjectURL: () => undefined,
    });
    vi.stubGlobal('IntersectionObserver', undefined);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: CanvasElementLoader,
          useValue: { load: () => Promise.resolve() },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const answer = async (id: string, scene: string) => {
    await vi.waitFor(() => http.expectOne(`/api/templates/${id}?language=en`).flush({ id, scene }));
  };

  it('draws the scene of a template with the canvas and keeps the picture', async () => {
    const previews = TestBed.inject(TemplatePreviews);

    const first = previews.urlOf('t1');
    await answer('t1', '{"elements":[1]}');

    expect(await first).toBe('blob:1');
    expect(previewScene).toHaveBeenCalledWith('{"elements":[1]}');
    // Asked again, it is the same picture and no new request.
    expect(await previews.urlOf('t1')).toBe('blob:1');
    http.expectNone('/api/templates/t1?language=en');
  });

  it('has no picture for an empty scene or a failed request, and tries again next time', async () => {
    const previews = TestBed.inject(TemplatePreviews);
    previewScene.mockResolvedValueOnce(null);

    const empty = previews.urlOf('t1');
    await answer('t1', '{"elements":[]}');
    expect(await empty).toBeNull();

    const failed = previews.urlOf('t1');
    await vi.waitFor(() =>
      http
        .expectOne('/api/templates/t1?language=en')
        .flush(null, { status: 500, statusText: 'Error' }),
    );
    expect(await failed).toBeNull();
  });

  it('fetches the scene only when its tile comes into view (#1366)', async () => {
    let seen: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof seen) {
          seen = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const fixture = TestBed.createComponent(TemplatePreview);
    fixture.componentRef.setInput('templateId', 't3');
    await fixture.whenStable();

    http.expectNone('/api/templates/t3?language=en');

    seen([{ isIntersecting: true }]);
    await fixture.whenStable();
    await answer('t3', '{"elements":[1]}');
  });

  it('shows the picture in an img without a text alternative once it is drawn', async () => {
    const fixture = TestBed.createComponent(TemplatePreview);
    fixture.componentRef.setInput('templateId', 't2');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('img')).toBeNull();

    await answer('t2', '{"elements":[1]}');
    await fixture.whenStable();
    fixture.detectChanges();

    const img = fixture.nativeElement.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('blob:1');
    expect(img.getAttribute('alt')).toBe('');
  });
});
