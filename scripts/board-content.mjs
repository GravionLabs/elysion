// What `fill-stack.mjs verify` compares a board with (#1224): the elements `fill` wrote and those a stack gives back.
// Pure, without I/O, so that `pnpm test:repo` can test it.
import { isDeepStrictEqual } from 'node:util';

const show = (value) => (value === undefined ? 'missing' : JSON.stringify(value));

/**
 * The differences between two sets of elements, each an object of element id to element: a missing element, a field that
 * differs (one line per field) and an element too many, in the order of `expected` and then of `actual`. Empty when equal.
 *
 * @param {Record<string, Record<string, unknown>>} expected
 * @param {Record<string, Record<string, unknown>>} actual
 * @returns {string[]}
 */
export function differences(expected, actual) {
  const found = [];
  for (const [id, element] of Object.entries(expected)) {
    if (!Object.hasOwn(actual, id)) {
      found.push(`element ${id} is missing`);
      continue;
    }
    const other = actual[id];
    for (const field of new Set([...Object.keys(element), ...Object.keys(other)])) {
      if (!isDeepStrictEqual(element[field], other[field])) {
        found.push(
          `element ${id}: field "${field}" is ${show(other[field])}, not ${show(element[field])}`,
        );
      }
    }
  }
  for (const id of Object.keys(actual)) {
    if (!Object.hasOwn(expected, id)) found.push(`element ${id} is one too many`);
  }
  return found;
}
