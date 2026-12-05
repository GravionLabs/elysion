import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { provideFakeSession } from './auth/testing';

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
