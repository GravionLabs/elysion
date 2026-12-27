import { REQUEST_ID_HEADER, currentRequestId } from '@elysion/node-logging';
import type { InternalTokenSigner } from '../auth/internal-token-signer.js';

const REQUEST_TIMEOUT_MS = 10_000;

/** Tells the business backend which files a board's canvas uses, so its limit of files counts those (ADR 0039). */
export abstract class FileReferenceReporter {
  /**
   * `version` is the version of the stored document the ids were read from. Throws when the backend did not take the
   * report; the caller then reports again with the next save.
   */
  abstract report(boardId: string, version: number, fileIds: readonly string[]): Promise<void>;
}

export class HttpFileReferenceReporter extends FileReferenceReporter {
  private readonly baseUrl: string;

  constructor(
    private readonly tokens: InternalTokenSigner,
    baseUrl = process.env.BUSINESS_BACKEND_URL ?? 'http://localhost:5174',
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
  ) {
    super();
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async report(boardId: string, version: number, fileIds: readonly string[]): Promise<void> {
    const requestId = currentRequestId();
    const response = await fetch(
      `${this.baseUrl}/internal/boards/${encodeURIComponent(boardId)}/file-references`,
      {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${await this.tokens.sign()}`,
          ...(requestId === undefined ? {} : { [REQUEST_ID_HEADER]: requestId }),
        },
        body: JSON.stringify({ version, fileIds }),
        signal: AbortSignal.timeout(this.timeoutMs),
      },
    );
    if (response.status !== 204) {
      throw new Error(`The file report was answered with ${response.status}, expected 204`);
    }
  }
}
