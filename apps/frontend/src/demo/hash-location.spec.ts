import { PartLoading } from '../app/parts/part-loading';
import { hashLocation } from './hash-location';

describe('hashLocation', () => {
  it('loads the page again at the address of the part that failed', async () => {
    const done: string[] = [];
    const page = {
      href: 'https://host.test/demo/#/',
      assign: (address: string | URL) => void done.push(`assign ${String(address)}`),
      reload: () => void done.push('reload'),
    };
    const parts = new PartLoading();
    const error = new Error('gone');
    await parts.loadPart(() => Promise.reject(error)).catch(() => undefined);
    parts.navigationFailed('#/board/b1', error);

    parts.reload(hashLocation(page));

    expect(done).toEqual(['assign #/board/b1', 'reload']);
  });
});
