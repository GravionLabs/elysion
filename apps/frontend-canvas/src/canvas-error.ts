import { en, type Messages } from './i18n';

/**
 * An error a person can see whose words depend on the language. Code that knows no locale throws it: its `message` is the
 * English text (for logs), and {@link localized} gives it the text of the interface before it leaves the canvas.
 */
export class CanvasError extends RangeError {
  readonly text: (t: Messages) => string;

  constructor(text: (t: Messages) => string) {
    super(text(en));
    this.name = 'CanvasError';
    this.text = text;
  }
}

/** A {@link CanvasError} in the words of `t`; anything else (already in words of its own) stays what it is. */
export function localized(error: unknown, t: Messages): Error {
  if (error instanceof CanvasError) return new Error(error.text(t), { cause: error });
  return error instanceof Error ? error : new Error(String(error));
}
