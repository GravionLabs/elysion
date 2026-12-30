import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../infra/backup/filetypes.sh', import.meta.url));
const files = mkdtempSync(join(tmpdir(), 'backup-filetypes-'));
after(() => rmSync(files, { recursive: true, force: true }));

const typeOf = (key, bytes) => {
  mkdirSync(dirname(join(files, key)), { recursive: true });
  writeFileSync(join(files, key), Buffer.from(bytes));
  const args = ['-euo', 'pipefail', '-c', '. "$1" && content_type "$2" "$3"', 'bash'];
  return execFileSync('bash', [...args, SCRIPT, files, key], { encoding: 'utf8' }).trim();
};

const image = 'boards/b/0123456789abcdef';
const gzip = [0x1f, 0x8b, 0x08, 0x00];
const riff = (kind) => [...Buffer.from('RIFF'), 0x0a, 0x20, 0x00, 0xff, ...Buffer.from(kind)];

describe('the content type the restore gives a file', () => {
  const cases = [
    ['a PNG', image, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0], 'image/png'],
    ['a JPEG', image, [0xff, 0xd8, 0xff, 0xe0, 0, 0], 'image/jpeg'],
    ['a GIF87a', image, Buffer.from('GIF87a..'), 'image/gif'],
    ['a GIF89a', image, Buffer.from('GIF89a..'), 'image/gif'],
    ['a WebP', image, riff('WEBPVP8 '), 'image/webp'],
    ['a RIFF file that is no WebP', image, riff('WAVEfmt '), ''],
    ['a snapshot', 'snapshots/b/s.yjs.gz', gzip, 'application/gzip'],
    ['gzip bytes outside snapshots/', image, gzip, ''],
    ['an unknown file', image, Buffer.from('<svg/>'), ''],
    ['the start of a PNG signature only', image, [0x89, 0x50, 0x4e, 0x47], ''],
    ['an empty file', image, [], ''],
  ];
  for (const [name, key, bytes, expected] of cases) {
    it(`of ${name} is ${expected || 'none'}`, () => assert.equal(typeOf(key, bytes), expected));
  }
});
