import { BadRequestException } from '@nestjs/common';

/** The languages of the built-in templates. */
export const LANGUAGES = ['en', 'de'] as const;
export type Language = (typeof LANGUAGES)[number];

/** The language a caller asked for, English when they named none; anything else is a `400`. */
export function languageOf(value: unknown): Language {
  if (value === undefined) return 'en';
  const language = LANGUAGES.find((known) => known === value);
  if (language === undefined) {
    throw new BadRequestException(`language must be one of: ${LANGUAGES.join(', ')}.`);
  }
  return language;
}
