// One emoji as it is drawn in color: a flag of two letters, a keycap, or a character with its skin tone, joined parts
// (ZWJ) and tags (the flags of England, Scotland and Wales). A character that is drawn as plain text in the text color
// without U+FE0F (the heart U+2764, a digit, ©) counts only with it, and one followed by U+FE0E (text form) never does.
const PART =
  '(?:\\p{Emoji_Modifier_Base}\\uFE0F?\\p{Emoji_Modifier}|(?!\\p{Regional_Indicator})\\p{Emoji_Presentation}(?!\\uFE0E)\\uFE0F?|(?![0-9#*])\\p{Emoji}\\uFE0F)';
const JOINED = `\\u200D(?:${PART}|(?![0-9#*])\\p{Emoji})`;
const TAGS = '(?:[\\u{E0020}-\\u{E007E}]+\\u{E007F})?';
const EMOJI = `(?:\\p{Regional_Indicator}{2}|[0-9#*]\\uFE0F\\u20E3|${PART}${TAGS}(?:${JOINED})*)`;
const ONLY_EMOJI = new RegExp(`^\\s*(?:${EMOJI}\\s*)+$`, 'u');

/** Whether a text has only emoji and white space, and at least one emoji. */
export function isOnlyEmoji(text: string): boolean {
  return ONLY_EMOJI.test(text);
}
