import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding, withHashLocation } from '@angular/router';
import { LocalBoardSocket } from '@elysion/frontend-canvas/src/local/local-board-socket';
import {
  copyLocalBoard,
  readLocalBoard,
  removeLocalBoard,
  restoreLocalBoard,
  writeLocalBoard,
} from '@elysion/frontend-canvas/src/local/local-boards';
import { SessionService } from '../app/auth/session.service';
import { BOARD_WEB_SOCKET } from '../app/board/board-web-socket';
import { CANVAS_ELEMENT_SRC } from '../app/board/canvas-element-loader';
import { PAGE_LOCATION } from '../app/parts/part-loading';
import { LanguageService } from '../app/shared/language';
import { SHELL_PARTS } from '../app/shared/shell-parts';
import type { BoardDocuments } from './backend/http';
import { firstVisit } from './backend/seed';
import { DemoApp } from './demo-app';
import { DEMO_DOCUMENTS, DEMO_STORE, demoBackend } from './demo-backend';
import { DemoLanguageService } from './demo-language';
import { demoRoutes } from './demo-routes';
import { DemoSession } from './demo-session';
import { hashLocation } from './hash-location';
import { removeOldDemoData } from './old-demo';
import { finishReset, localStorageOrNull } from './reset';
import { demoShellParts } from './shell-parts';
import { openDemoStore } from './store/open-store';

/** Starts the app as a demo without any service (ADR 0041): the same app with other providers. */
async function start(): Promise<void> {
  const store = await openDemoStore(() => firstVisit(new Date()));
  const documents: BoardDocuments = {
    read: readLocalBoard,
    write: writeLocalBoard,
    restore: restoreLocalBoard,
    copy: copyLocalBoard,
    remove: removeLocalBoard,
  };
  await finishReset(store, documents, localStorageOrNull());
  // Not awaited: nothing of the app reads it, and a tab that still shows the old demo would hold the start up.
  void removeOldDemoData(localStorageOrNull(), removeLocalBoard);
  await bootstrapApplication(DemoApp, {
    providers: [
      provideBrowserGlobalErrorListeners(),
      provideHttpClient(withInterceptors([demoBackend])),
      // In the hash, so that a static host serves every page of the app from the one file it has.
      provideRouter(demoRoutes, withComponentInputBinding(), withHashLocation()),
      { provide: DEMO_STORE, useValue: store },
      { provide: DEMO_DOCUMENTS, useValue: documents },
      // The board server inside the page, which keeps the boards in this browser.
      { provide: BOARD_WEB_SOCKET, useValue: LocalBoardSocket },
      { provide: SessionService, useClass: DemoSession },
      { provide: LanguageService, useClass: DemoLanguageService },
      {
        provide: SHELL_PARTS,
        useFactory: () => demoShellParts(inject(LanguageService).current),
      },
      { provide: PAGE_LOCATION, useFactory: () => hashLocation(window.location) },
      // Relative to the page: the demo can lie below any path.
      { provide: CANVAS_ELEMENT_SRC, useValue: 'canvas/elysion-canvas.js' },
    ],
  });
}

start().catch((error: unknown) => console.error(error));
