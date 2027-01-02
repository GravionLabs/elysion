import { PayloadTooLargeException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseElementsRequest, readBody } from './internal-elements.controller.js';

async function* chunks(...parts: string[]) {
  for (const part of parts) yield Buffer.from(part);
}

describe('parseElementsRequest', () => {
  it('takes a mode and a list', () => {
    expect(parseElementsRequest({ mode: 'replace', elements: [], extra: 1 })).toEqual({
      mode: 'replace',
      elements: [],
    });
  });

  it.each([
    ['no object', []],
    ['an unknown mode', { mode: 'append', elements: [] }],
    ['no list', { mode: 'merge', elements: {} }],
    ['an agenda that is no list', { mode: 'merge', elements: [], agenda: {} }],
  ])('refuses %s', (_name, body) => {
    expect(parseElementsRequest(body)).toBeNull();
  });
});

describe('readBody', () => {
  it('joins the chunks', async () => {
    await expect(readBody(chunks('{"a"', ':1}'), 100)).resolves.toBe('{"a":1}');
  });

  it('refuses a body over the limit', async () => {
    await expect(readBody(chunks('12345', '6'), 5)).rejects.toBeInstanceOf(
      PayloadTooLargeException,
    );
  });
});
