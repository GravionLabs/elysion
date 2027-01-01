import { cardPlace } from './introduction-card-place';

describe('cardPlace', () => {
  const host = (width: number) => ({ top: 52, right: width, bottom: 52, left: 0 });
  /** The results where they open: 16px from the right, below the top bar. */
  const results = (windowWidth: number, width = 320, height = 250) => ({
    top: 64,
    right: windowWidth - 16,
    bottom: 64 + height,
    left: windowWidth - 16 - width,
  });

  it('puts the card left of the results, clear of the properties panel', () => {
    expect(cardPlace(host(1280), 200, results(1280), 800)).toEqual({
      top: 16,
      right: 352,
      width: 300,
    });
  });

  it('narrows the card when that is what fits between the panel and the results', () => {
    expect(cardPlace(host(800), 200, results(800), 800)).toEqual({
      top: 16,
      right: 352,
      width: 216,
    });
  });

  it('puts the card below the results when there is no room beside them', () => {
    expect(cardPlace(host(700), 200, results(700), 800)).toEqual({
      top: 278,
      right: 16,
      width: 300,
    });
  });

  it('leaves the card in its place when there is no room at all', () => {
    expect(cardPlace(host(390), 200, results(390, 358, 500), 700)).toBeNull();
  });

  it('leaves the card in its place when the results were moved out of its way', () => {
    const left = { top: 64, right: 360, bottom: 314, left: 40 };
    const low = { top: 500, right: 1264, bottom: 750, left: 944 };
    expect(cardPlace(host(1280), 200, left, 800)).toBeNull();
    expect(cardPlace(host(1280), 200, low, 800)).toBeNull();
  });
});
