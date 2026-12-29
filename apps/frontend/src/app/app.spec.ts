import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { provideFakeSession } from './auth/testing';
import { loadRoutePart, PAGE_LOCATION } from './parts/part-loading';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideFakeSession(null)],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('says that a part could not be loaded when a page fails for it, and reloads at its address (#1241)', async () => {
    const location = { href: 'http://localhost/', assign: vi.fn(), reload: vi.fn() };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'gone',
            loadComponent: () => loadRoutePart(() => Promise.reject(new TypeError('gone'))),
          },
          {
            path: 'broken',
            loadComponent: () => Promise.reject(new Error('broken')),
          },
        ]),
        provideFakeSession(null),
        { provide: PAGE_LOCATION, useValue: location },
      ],
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const page = fixture.nativeElement as HTMLElement;

    await router.navigateByUrl('/broken').catch(() => undefined);
    await fixture.whenStable();
    expect(page.querySelector('app-part-failed-bar button')).toBeNull();

    await router.navigateByUrl('/gone?tab=2').catch(() => undefined);
    await fixture.whenStable();
    (page.querySelector('app-part-failed-bar button') as HTMLButtonElement).click();

    expect(location.assign).toHaveBeenCalledWith('/gone?tab=2');
  });

  it('is just the router outlet: the pages bring their own top bar', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('router-outlet')).toBeTruthy();
    expect(compiled.querySelector('header')).toBeNull();
  });

  it('removes the loading splash of index.html once the first navigation has ended', async () => {
    const splash = document.createElement('div');
    splash.id = 'splash';
    document.body.appendChild(splash);
    try {
      TestBed.createComponent(App);
      expect(document.getElementById('splash')).toBeTruthy();

      await TestBed.inject(Router)
        .navigateByUrl('/first-route')
        .catch(() => undefined);

      expect(document.getElementById('splash')).toBeNull();
    } finally {
      document.getElementById('splash')?.remove();
    }
  });
});
