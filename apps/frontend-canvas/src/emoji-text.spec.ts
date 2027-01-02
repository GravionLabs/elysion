import { describe, expect, it } from 'vitest';
import { isOnlyEmoji } from './emoji-text';

describe('isOnlyEmoji', () => {
  it.each([
    ['one emoji', '😀'],
    ['several with spaces and lines', ' 👍 🎉\n🔥 '],
    ['a skin tone', '👍🏽'],
    ['a skin tone on a character that is text by default', '☝🏽'],
    ['joined emoji', '👩‍👩‍👧‍👦'],
    ['joined with a sign that is text by default', '👩🏽‍⚕️'],
    ['joined without the last variation selector', '👩‍⚕'],
    ['the rainbow flag', '🏳️‍🌈'],
    ['a flag of two letters', '🇩🇪🇨🇭'],
    ['a flag of tags', '🏴󠁧󠁢󠁥󠁮󠁧󠁿'],
    ['a heart in its emoji form', '❤️'],
    ['a keycap', '1️⃣'],
  ])('is true for %s', (_name, text) => {
    expect(isOnlyEmoji(text)).toBe(true);
  });

  it.each([
    ['nothing', ''],
    ['spaces', ' \n '],
    ['digits', '123'],
    ['signs of a keycap', '#*'],
    ['words', 'Hello'],
    ['an emoji between words', 'well 👍 done'],
    ['an emoji and a digit', '👍 2'],
    ['a heart in the color of the text', '❤'],
    ['an emoji asked for as text', '⌚︎'],
    ['half a flag', '🇩'],
    ['a copyright sign', '©'],
  ])('is false for %s', (_name, text) => {
    expect(isOnlyEmoji(text)).toBe(false);
  });
});
