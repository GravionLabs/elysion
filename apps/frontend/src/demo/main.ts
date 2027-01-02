import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding, withHashLocation } from '@angular/router';
import { SessionService } from '../app/auth/session.service';
import { CANVAS_ELEMENT_SRC } from '../app/board/canvas-element-loader';
import { PAGE_LOCATION } from '../app/parts/part-loading';
import { LanguageService } from '../app/shared/language';
import { SHELL_PARTS } from '../app/shared/shell-parts';
import { firstVisit } from './backend/seed';
import { DemoApp } from './demo-app';
import { DEMO_STORE, demoBackend } from './demo-backend';
import { DemoLanguageService } from './demo-language';
import { demoRoutes } from './demo-routes';
import { DemoSession } from './demo-session';
import { hashLocation } from './hash-location';
import { finishReset, localStorageOrNull } from './reset';
import { openDemoStore } from './store/open-store';

/** Starts the app as a demo without any service (ADR 0041): the same app with other providers. */
async function start(): Promise<void> {
  const store = await openDemoStore(() => firstVisit(new Date()));
  await finishReset(store, localStorageOrNull());
  await bootstrapApplication(DemoApp, {
    providers: [
      provideBrowserGlobalErrorListeners(),
      provideHttpClient(withInterceptors([demoBackend])),
      // In the hash, so that a static host serves every page of the app from the one file it has.
      provideRouter(demoRoutes, withComponentInputBinding(), withHashLocation()),
      { provide: DEMO_STORE, useValue: store },
      { provide: SessionService, useClass: DemoSession },
      { provide: LanguageService, useClass: DemoLanguageService },
      {
        provide: SHELL_PARTS,
        useValue: { accessTokens: false, logout: false, webhooks: false },
      },
      { provide: PAGE_LOCATION, useFactory: () => hashLocation(window.location) },
      // Relative to the page: the demo can lie below any path.
      { provide: CANVAS_ELEMENT_SRC, useValue: 'canvas/elysion-canvas.js' },
    ],
  });
}

start().catch((error: unknown) => console.error(error));
