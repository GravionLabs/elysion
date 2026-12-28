import { MESSAGE_AWARENESS } from './protocol.js';

/** The two budgets of a connection: presence, and every other message (docs/specs/realtime.md, "Limits of a connection"). */
export type MessageKind = 'presence' | 'document';

/** A budget holds the messages of this many seconds. */
const BUDGET_SECONDS = 10;

/** The kind of a message by its first byte, its type, without decoding the rest. An empty message is a document message. */
export function messageKind(message: Uint8Array): MessageKind {
  return message[0] === MESSAGE_AWARENESS ? 'presence' : 'document';
}

/** A token bucket: full at the start, refilled with `perSecond` tokens a second, never above ten seconds' worth. */
class TokenBucket {
  private tokens: number;

  constructor(
    private readonly perSecond: number,
    private refilledAt: number,
  ) {
    this.tokens = perSecond * BUDGET_SECONDS;
  }

  take(now: number): boolean {
    if (this.perSecond === 0) {
      return true; // switched off
    }
    const refill = ((now - this.refilledAt) * this.perSecond) / 1000;
    this.tokens = Math.min(this.perSecond * BUDGET_SECONDS, this.tokens + refill);
    this.refilledAt = now;
    if (this.tokens < 1) {
      return false;
    }
    this.tokens -= 1;
    return true;
  }
}

/** The messages one connection may still send. Times are milliseconds of one monotonic clock, given by the caller. */
export class MessageBudget {
  private readonly buckets: Record<MessageKind, TokenBucket>;

  /** The rates are messages per second; `0` is no limit. */
  constructor(perSecond: Record<MessageKind, number>, now: number) {
    this.buckets = {
      presence: new TokenBucket(perSecond.presence, now),
      document: new TokenBucket(perSecond.document, now),
    };
  }

  /** Counts a message that arrived at `now`; `false` when it is over the budget of its kind. */
  take(kind: MessageKind, now: number): boolean {
    return this.buckets[kind].take(now);
  }
}
