import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (name) => readFileSync(new URL(`../../docs/${name}`, import.meta.url), 'utf8');

/** The ATX headings of a Markdown text, without those in fenced code blocks. */
function headings(markdown) {
  const found = [];
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = null;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line);
    if (heading) found.push({ level: heading[1].length, text: heading[2].trim() });
  }
  return found;
}

/**
 * The words differ by language, so only the levels and their order are compared: the two lists, side by side, up to the first
 * place where they differ.
 */
function drift(english, german) {
  const length = Math.max(english.length, german.length);
  for (let index = 0; index < length; index++) {
    if (english[index]?.level === german[index]?.level) continue;
    const show = (heading) =>
      heading ? `${'#'.repeat(heading.level)} ${heading.text}` : '(no more headings)';
    return `heading ${index + 1}: user-guide.md has "${show(english[index])}", user-guide.de.md has "${show(german[index])}"`;
  }
  return null;
}

describe('the user guides', () => {
  it('have the same headings, by level and order', () => {
    const english = headings(read('user-guide.md'));
    const german = headings(read('user-guide.de.md'));
    assert.ok(english.length > 1, 'no headings found in user-guide.md');
    assert.equal(drift(english, german), null);
  });

  it('is compared by level and order, not by words', () => {
    const english = headings('# Guide\n## Log in\n### Keys\n```md\n## not a heading\n```\n');
    assert.equal(drift(english, headings('# Handbuch\n## Anmelden\n### Tasten\n')), null);
    assert.match(drift(english, headings('# Handbuch\n## Anmelden\n## Tasten\n')), /heading 3/);
    assert.match(drift(english, headings('# Handbuch\n## Anmelden\n')), /no more headings/);
    assert.match(drift(headings('# Guide\n'), headings('# Handbuch\n## Mehr\n')), /heading 2/);
    assert.match(
      drift(headings('# G\n## A\n### B\n## C\n'), headings('# H\n## C\n## A\n### B\n')),
      /heading 3/,
    );
  });
});
