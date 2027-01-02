import { removeOldDemoData } from './old-demo';
import { RESET_MARK } from './reset';

describe('the data of the old demo', () => {
  const OLD = ['notice-seen', 'theme', 'locale', 'seeded', 'votings'].map(
    (name) => `elysion-demo:${name}`,
  );
  const KEPT = ['elysion.theme', RESET_MARK, 'another-page'];

  beforeEach(() => {
    localStorage.clear();
    for (const key of [...OLD, ...KEPT]) localStorage.setItem(key, 'x');
  });
  afterEach(() => localStorage.clear());

  it('is removed with its board, and nothing else', async () => {
    const removeBoard = vi.fn(async () => undefined);

    await removeOldDemoData(localStorage, removeBoard);

    expect(removeBoard).toHaveBeenCalledExactlyOnceWith('demo');
    expect(Object.keys(localStorage).sort()).toEqual([...KEPT].sort());
  });

  it('is tried again on the next visit when the board could not be removed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await removeOldDemoData(localStorage, () => Promise.reject(new Error('no')));

    expect(Object.keys(localStorage)).toHaveLength(OLD.length + KEPT.length);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('loses its board also where the browser blocks the local storage', async () => {
    const removeBoard = vi.fn(async () => undefined);

    await removeOldDemoData(null, removeBoard);

    expect(removeBoard).toHaveBeenCalledWith('demo');
  });
});
