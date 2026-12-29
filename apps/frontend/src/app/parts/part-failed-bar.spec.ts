import { TestBed } from '@angular/core/testing';
import { PAGE_LOCATION, PartLoading } from './part-loading';
import { PartFailedBar } from './part-failed-bar';

describe('PartFailedBar', () => {
  const location = {
    href: 'https://elysion.test/',
    assign: vi.fn(),
    reload: vi.fn(),
  };

  const create = async () => {
    TestBed.configureTestingModule({ providers: [{ provide: PAGE_LOCATION, useValue: location }] });
    const fixture = TestBed.createComponent(PartFailedBar);
    await fixture.whenStable();
    return { fixture, page: fixture.nativeElement as HTMLElement };
  };

  it('is an empty live region until a part fails, then says it once', async () => {
    const { fixture, page } = await create();
    const region = page.querySelector('[role="status"][aria-live="polite"]') as HTMLElement;
    expect(region.textContent.trim()).toBe('');

    TestBed.inject(PartLoading).report();
    TestBed.inject(PartLoading).report();
    await fixture.whenStable();

    expect(region.textContent).toContain(
      'A part of Elysion could not be loaded. It may have been updated.',
    );
    expect(page.querySelectorAll('button')).toHaveLength(1);
  });

  it('reloads at the wanted address with its button', async () => {
    const { fixture, page } = await create();
    const parts = TestBed.inject(PartLoading);
    const error = new Error('gone');
    await parts.loadPart(() => Promise.reject(error)).catch(() => undefined);
    parts.navigationFailed('/admin', error);
    await fixture.whenStable();

    const button = page.querySelector('button') as HTMLButtonElement;
    expect(button.textContent.trim()).toBe('Reload');
    button.click();

    expect(location.assign).toHaveBeenCalledWith('/admin');
  });
});
