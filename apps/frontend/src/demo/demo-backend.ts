import type { HttpInterceptorFn } from '@angular/common/http';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { InjectionToken, inject } from '@angular/core';
import { defer } from 'rxjs';
import { LanguageService } from '../app/shared/language';
import type { Language } from '../app/shared/language';
import { handle } from './backend/handle';
import type { DemoResponse } from './backend/http';
import type { DemoStore } from './store/demo-store';

export const DEMO_STORE = new InjectionToken<DemoStore>('DEMO_STORE');

/** Answers every call below `/api` from the demo backend; none of them reaches the network. */
export const demoBackend: HttpInterceptorFn = (request, next) => {
  if (!/^\/api(?:[/?]|$)/.test(request.url)) return next(request);
  const store = inject(DEMO_STORE);
  const language = inject(LanguageService).current;
  const path = request.url.split('?', 1)[0];
  return defer(async () => {
    const { status, body } = await answer(request.method, path, request.body, store, language);
    if (status >= 400) {
      throw new HttpErrorResponse({ status, error: body, url: request.url });
    }
    return new HttpResponse({ status, body, url: request.url });
  });
};

async function answer(
  method: string,
  path: string,
  body: unknown,
  store: DemoStore,
  language: Language,
): Promise<DemoResponse> {
  try {
    return await handle({ method, path, body }, store, new Date(), language);
  } catch (error) {
    console.error(`demo-backend: ${method} ${path} failed`, error);
    return { status: 500, body: null };
  }
}
