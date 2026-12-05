import { REQUEST_ID_HEADER, currentRequestId } from '@elysion/node-logging';
import type { InternalTokenSigner } from '../auth/internal-token-signer.js';
import type { CommentEvent } from '../yjs/comment-diff.js';

const REQUEST_TIMEOUT_MS = 10_000;

/** The backend refused the events for good (a 4xx): sending them again would be refused again. */
export class CommentEventsRejectedError extends Error {}

/** Tells the business backend which comments changed in a save, so it can send the webhook events (ADR 0033, #963). */
export abstract class CommentEventReporter {
  /** Throws when the backend did not take the events (`CommentEventsRejectedError` when it never will); the caller then reports them with the next save. */
  abstract report(boardId: string, events: readonly CommentEvent[]): Promise<void>;
}

export class HttpCommentEventReporter extends CommentEventReporter {
  private readonly baseUrl: string;

  constructor(
    private readonly tokens: InternalTokenSigner,
    baseUrl = process.env.BUSINESS_BACKEND_URL ?? 'http://localhost:5174',
  ) {
    super();
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async report(boardId: string, events: readonly CommentEvent[]): Promise<void> {
    const requestId = currentRequestId();
    const response = await fetch(
      `${this.baseUrl}/internal/boards/${encodeURIComponent(boardId)}/comment-events`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${await this.tokens.sign()}`,
          ...(requestId === undefined ? {} : { [REQUEST_ID_HEADER]: requestId }),
        },
        body: JSON.stringify({ events }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 429
    ) {
      throw new CommentEventsRejectedError(`Comment events were refused with ${response.status}`);
    }
    if (response.status !== 204) {
      throw new Error(`Comment events were answered with ${response.status}, expected 204`);
    }
  }
}
