import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

/**
 * What the canvas calls to keep the bytes of a board's images (`fileStore` of `<elysion-canvas>`, #702): `put`
 * uploads one under the id Excalidraw gave it, `get` loads one. A failed `put` rejects with a message that is shown to
 * the user as it is when the upload was refused; one that failed for the moment says `retryable: true`, and the canvas
 * keeps the image and tries again.
 */
export interface BoardFileStore {
  put(file: Blob, id: string): Promise<void>;
  get(id: string): Promise<Blob>;
}

/** The message for a refused upload: the backend's rules, in words (the type and size limits are its, see docs/specs/business-backend.md). */
export function uploadErrorMessage(error: unknown): string {
  switch (error instanceof HttpErrorResponse ? error.status : 0) {
    case 400:
    case 415:
      return $localize`:@@board.upload.type:Only PNG, JPEG, GIF and WebP images can be added.`;
    case 403:
      return $localize`:@@board.upload.readOnly:You can only look at this board, not add images.`;
    case 409:
      return $localize`:@@board.upload.full:This board holds as many images as it can. Delete some to add more.`;
    case 413:
      return $localize`:@@board.upload.tooLarge:The image is too large.`;
    default:
      return $localize`:@@board.upload.failed:The image could not be saved.`;
  }
}

/** The refusals that pass: the token ran out (401), the upload took too long (408) or came too often (429). */
const PASSING_REFUSALS = [401, 408, 429];

/** Whether an upload may succeed later: every failure but a refusal, which is any other 4xx. */
function isRetryable(error: unknown): boolean {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  return status < 400 || status >= 500 || PASSING_REFUSALS.includes(status);
}

@Injectable({ providedIn: 'root' })
export class FilesApi {
  readonly #http = inject(HttpClient);

  /** The images of one board, as the canvas wants them. `boardId` is read at every call, so it follows the page. */
  storeFor(boardId: () => string): BoardFileStore {
    return {
      put: async (file, id) => {
        try {
          await firstValueFrom(
            this.#http.put<void>(this.#url(boardId(), id), file, {
              headers: { 'Content-Type': file.type },
            }),
          );
        } catch (error) {
          throw Object.assign(new Error(uploadErrorMessage(error), { cause: error }), {
            retryable: isRetryable(error),
          });
        }
      },
      get: (id) =>
        firstValueFrom(this.#http.get(this.#url(boardId(), id), { responseType: 'blob' })),
    };
  }

  #url(boardId: string, fileId: string): string {
    return `/api/boards/${encodeURIComponent(boardId)}/files/${encodeURIComponent(fileId)}`;
  }
}
