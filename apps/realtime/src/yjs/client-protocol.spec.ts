import { describe, expect, it } from 'vitest';
import { clientProtocol, isClientTooOld } from './client-protocol.js';
import { LOWEST_CLIENT_PROTOCOL } from './connection-options.js';

describe('the protocol number of a client', () => {
  it.each([
    [null, 1],
    ['', 1],
    ['0', 1],
    ['-3', 1],
    ['2.5', 1],
    [' 2', 1],
    ['0x10', 1],
    ['new', 1],
    ['1', 1],
    ['2', 2],
    ['12', 12],
  ])('reads %j as %d', (parameter, expected) => {
    expect(clientProtocol(parameter)).toBe(expected);
  });

  it.each([
    ['none', null, true],
    ['a bad one', 'new', true],
    ['a lower one', '2', true],
    ['the lowest one', '3', false],
    ['a higher one', '4', false],
  ])('with a lowest number of 3, %s is too old: %s -> %s', (_, parameter, expected) => {
    expect(isClientTooOld(parameter, 3)).toBe(expected);
  });

  it('refuses nobody today, also not a tab that names no number', () => {
    expect(isClientTooOld(null, LOWEST_CLIENT_PROTOCOL)).toBe(false);
  });
});
