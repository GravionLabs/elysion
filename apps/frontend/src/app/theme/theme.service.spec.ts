import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  let systemDark = false;
  let notify: (() => void) | undefined;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    systemDark = false;
    notify = undefined;
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return systemDark;
      },
      addEventListener: (_: string, listener: () => void) => (notify = listener),
      removeEventListener: () => {},
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  const create = () => TestBed.inject(ThemeService);

  it('follows the system preference when nothing was chosen', () => {
    systemDark = true;

    expect(create().theme()).toBe('dark');
  });

  it('writes the theme to data-theme on the document', () => {
    const service = create();
    TestBed.tick();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    service.set('dark');
    TestBed.tick();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('keeps an explicit choice over the system preference and across visits', () => {
    systemDark = true;
    create().set('light');
    expect(localStorage.getItem('elysion.theme')).toBe('light');

    TestBed.resetTestingModule();
    expect(create().theme()).toBe('light');
  });

  it('says system as the choice while nothing was chosen, otherwise the chosen theme', () => {
    const service = create();
    expect(service.choice()).toBe('system');

    service.set('dark');

    expect(service.choice()).toBe('dark');
    expect(service.theme()).toBe('dark');
  });

  it('forgets the choice for system, also in storage, and follows the system again, live', () => {
    systemDark = true;
    const service = create();
    service.set('light');

    service.set('system');

    expect(service.choice()).toBe('system');
    expect(service.theme()).toBe('dark');
    expect(localStorage.getItem('elysion.theme')).toBeNull();

    systemDark = false;
    notify?.();
    expect(service.theme()).toBe('light');
  });

  it('keeps an explicit choice when the system preference changes', () => {
    const service = create();
    service.set('light');

    systemDark = true;
    notify?.();

    expect(service.theme()).toBe('light');
  });

  it('follows a change of the system preference while nothing was chosen', () => {
    const service = create();
    expect(service.theme()).toBe('light');

    systemDark = true;
    notify?.();

    expect(service.theme()).toBe('dark');
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem('elysion.theme', 'sepia');

    expect(create().theme()).toBe('light');
  });

  it('still works when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const service = create();

    expect(() => service.set('dark')).not.toThrow();
    expect(service.theme()).toBe('dark');
    expect(() => service.set('system')).not.toThrow();
    expect(service.theme()).toBe('light');
  });
});
