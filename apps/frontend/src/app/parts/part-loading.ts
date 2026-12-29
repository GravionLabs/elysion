import { Injectable, InjectionToken, inject, signal } from '@angular/core';

/** The page's address bar, so that the reload of {@link PartLoading} can be tested. */
export const PAGE_LOCATION = new InjectionToken<Pick<Location, 'assign' | 'reload' | 'href'>>(
  'PAGE_LOCATION',
  { factory: () => window.location },
);

/**
 * Says that a part of the app could not be loaded (#1241): after an update the files of the old build are gone, and an open tab
 * that asks for one gets `index.html` (ADR 0037, area 4). Only the import itself is wrapped, so an error in the code of a part is
 * never taken for one, and no error text is looked at. The message is `App`'s.
 */
@Injectable({ providedIn: 'root' })
export class PartLoading {
  readonly #failed = signal(false);
  /** Whether a part failed to load; it stays so until the page is loaded again. */
  readonly failed = this.#failed.asReadonly();

  /** What the imports failed with, to tell a navigation that failed for a part from any other. */
  readonly #errors = new Set<unknown>();

  /** The address the person wanted to open, or `null`: the current page is the wanted one. */
  #wantedAddress: string | null = null;

  /** Passes the loaded part on; when it cannot be loaded, says so and rejects with the same error. */
  loadPart<T>(load: () => Promise<T>): Promise<T> {
    return load().catch((error: unknown) => {
      this.#errors.add(error);
      this.report();
      throw error;
    });
  }

  /** A part failed that was not loaded through {@link loadPart}: the canvas's `partfailed`, a `@defer` block. */
  report(): void {
    this.#failed.set(true);
  }

  /** The router could not open `address` (a full path); only a failure of a part makes it the wanted one. */
  navigationFailed(address: string, error: unknown): void {
    if (this.#errors.has(error)) this.#wantedAddress = address;
  }

  /** Another page was opened after all: a reload is one of that page. */
  navigationSucceeded(): void {
    this.#wantedAddress = null;
  }

  /** Loads the page again, at the wanted address. The browser still asks first when the page says so (`beforeunload`). */
  reload(location: Pick<Location, 'assign' | 'reload' | 'href'>): void {
    const address = this.#wantedAddress;
    // Assigning the address the page has could only move to its `#` part, so that one is reloaded.
    if (address === null || new URL(address, location.href).href === location.href) {
      location.reload();
    } else {
      location.assign(address);
    }
  }
}

/** {@link PartLoading.loadPart} for the `loadComponent` and `loadChildren` of a route, which the router runs in an injection context. */
export function loadRoutePart<T>(load: () => Promise<T>): Promise<T> {
  return inject(PartLoading).loadPart(load);
}
