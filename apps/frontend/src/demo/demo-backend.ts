import type { HttpInterceptorFn } from '@angular/common/http';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { InjectionToken, inject } from '@angular/core';
import { defer } from 'rxjs';
import { LanguageService } from '../app/shared/language';
import { handle } from './backend/handle';
import type { BoardDocuments, DemoRequest, DemoResponse, DemoServices } from './backend/http';
import { CanvasPictures } from './canvas-pictures';
import type { DemoStore } from './store/demo-store';
import { loadScene } from './template-scenes';

export const DEMO_STORE = new InjectionToken<DemoStore>('DEMO_STORE');

/** The documents of the boards, which `LocalBoardSocket` stores. */
export const DEMO_DOCUMENTS = new InjectionToken<BoardDocuments>('DEMO_DOCUMENTS');

/** Answers every call below `/api` from the demo backend; none of them reaches the network. */
export const demoBackend: HttpInterceptorFn = (request, next) => {
  if (!/^\/api(?:[/?]|$)/.test(request.url)) return next(request);
  const pictures = inject(CanvasPictures);
  const services: DemoServices = {
    store: inject(DEMO_STORE),
    documents: inject(DEMO_DOCUMENTS),
    scenes: loadScene,
    drawScene: (scene) => pictures.draw(scene),
    language: inject(LanguageService).current,
  };
  // The parameters of a call can be in its address and next to it.
  const [path, query] = request.urlWithParams.split('?', 2);
  return defer(async () => {
    const { status, body } = await answer(
      { method: request.method, path, query: new URLSearchParams(query), body: request.body },
      services,
    );
    if (status >= 400) {
      throw new HttpErrorResponse({ status, error: body, url: request.url });
    }
    return new HttpResponse({ status, body, url: request.url });
  });
};

async function answer(request: DemoRequest, services: DemoServices): Promise<DemoResponse> {
  try {
    return await handle(request, services);
  } catch (error) {
    console.error(`demo-backend: ${request.method} ${request.path} failed`, error);
    return { status: 500, body: null };
  }
}
