import type { StoredFile } from '../store/demo-store';
import type { DemoResponse } from './http';
import { badRequest, refused } from './http';

/** The rules of the business backend for what a board stores (`BoardFileUploadRules`, `FileTypes`, `FileOptions`). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGES_PER_BOARD = 200;
/** `BoardThumbnailEndpoints.MaxThumbnailBytes`. */
export const MAX_PICTURE_BYTES = 512 * 1024;

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const FILE_ID = /^[A-Za-z0-9_-]{8,64}$/;

export const isImageId = (id: string): boolean => FILE_ID.test(id);

/** The type the first bytes say, whatever the header said, or `null` when it is none of the allowed ones. */
function sniff(bytes: Uint8Array): string | null {
  const text = String.fromCharCode(...bytes.subarray(0, 12));
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(text)) return 'image/gif';
  if (/^RIFF[^]{4}WEBP/.test(text)) return 'image/webp';
  return null;
}

/** What is uploaded, as it is stored, or why it is refused. */
type Checked = { file: StoredFile } | { refusal: DemoResponse };

/** An image for a board. Whether the board has room for it is for the transaction that stores it. */
export async function checkImage(id: string, body: unknown): Promise<Checked> {
  if (!isImageId(id)) {
    return {
      refusal: badRequest("The file id must be 8 to 64 letters, digits, '-' or '_'."),
    };
  }
  return check(body, IMAGE_TYPES, MAX_IMAGE_BYTES, `A file is at most ${MAX_IMAGE_BYTES} bytes.`);
}

/** The picture of a board's card. */
export function checkPicture(body: unknown): Promise<Checked> {
  return check(
    body,
    ['image/png'],
    MAX_PICTURE_BYTES,
    `A thumbnail is at most ${MAX_PICTURE_BYTES} bytes.`,
  );
}

export const boardFull = (): DemoResponse =>
  refused(409, `A board holds at most ${MAX_IMAGES_PER_BOARD} files.`);

async function check(
  body: unknown,
  types: readonly string[],
  maxBytes: number,
  tooLarge: string,
): Promise<Checked> {
  if (!(body instanceof Blob) || !types.includes(body.type)) {
    return { refusal: refused(415, 'Unsupported Media Type') };
  }
  if (body.size > maxBytes) return { refusal: refused(413, tooLarge) };
  const bytes = await body.arrayBuffer();
  return sniff(new Uint8Array(bytes)) === body.type
    ? { file: { type: body.type, bytes } }
    : { refusal: badRequest(`The content is not a ${body.type} image.`) };
}
