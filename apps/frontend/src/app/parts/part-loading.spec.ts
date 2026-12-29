import { TestBed } from '@angular/core/testing';
import { PartLoading } from './part-loading';

describe('PartLoading', () => {
  let parts: PartLoading;
  const location = () => ({
    href: 'https://elysion.test/board/a',
    assign: vi.fn(),
    reload: vi.fn(),
  });

  beforeEach(() => {
    parts = TestBed.inject(PartLoading);
  });

  it('passes a loaded module on and reports nothing', async () => {
    const module = { answer: 42 };

    await expect(parts.loadPart(() => Promise.resolve(module))).resolves.toBe(module);
    expect(parts.failed()).toBe(false);
  });

  it('reports a rejection and rejects with the same error', async () => {
    const error = new TypeError('whatever the browser says');
    const report = vi.spyOn(parts, 'report');

    await expect(parts.loadPart(() => Promise.reject(error))).rejects.toBe(error);
    expect(report).toHaveBeenCalledOnce();
    expect(parts.failed()).toBe(true);
  });

  it('reloads at the address whose part failed to load', async () => {
    const error = new Error('gone');
    await parts.loadPart(() => Promise.reject(error)).catch(() => undefined);
    parts.navigationFailed('/admin/users?page=2', error);
    const page = location();

    parts.reload(page);

    expect(page.assign).toHaveBeenCalledWith('/admin/users?page=2');
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('reloads the current page when no address is wanted', () => {
    const notWanted = new Error('a guard failed');
    parts.report();
    parts.navigationFailed('/admin', notWanted);
    const page = location();

    parts.reload(page);

    expect(page.reload).toHaveBeenCalledOnce();
    expect(page.assign).not.toHaveBeenCalled();
  });

  it('forgets the wanted address once another page was opened', async () => {
    const error = new Error('gone');
    await parts.loadPart(() => Promise.reject(error)).catch(() => undefined);
    parts.navigationFailed('/admin', error);
    parts.navigationSucceeded();
    const page = location();

    parts.reload(page);

    expect(page.reload).toHaveBeenCalledOnce();
    expect(page.assign).not.toHaveBeenCalled();
  });

  it('reloads rather than assigns the address the page has', async () => {
    const error = new Error('gone');
    await parts.loadPart(() => Promise.reject(error)).catch(() => undefined);
    parts.navigationFailed('/board/a', error);
    const page = location();

    parts.reload(page);

    expect(page.reload).toHaveBeenCalledOnce();
    expect(page.assign).not.toHaveBeenCalled();
  });
});
