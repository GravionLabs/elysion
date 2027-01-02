const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const MIDDLE = 'V';

/**
 * A drawing order (`index` of Excalidraw, a fractional index) right above `key` and below `next`, the next one on the board.
 * `null` when `key` is none.
 */
export function orderKeyAbove(key: unknown, next: string | undefined): string | null {
  if (typeof key !== 'string' || !/^[0-9A-Za-z]{2,200}$/.test(key)) return null;
  // Digits after `key` make it larger; only a `next` that begins with `key` too leaves less room than that.
  const rest = next?.startsWith(key) ? next.slice(key.length) : '';
  if (rest === '') return key + MIDDLE;
  const zeros = /^0*/.exec(rest)?.[0] ?? '';
  const digit = DIGITS.indexOf(rest.charAt(zeros.length));
  const half = Math.floor(digit / 2);
  return key + zeros + (half > 0 ? DIGITS.charAt(half) : `0${MIDDLE}`);
}
