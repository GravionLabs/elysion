/** A part of the canvas could not be loaded (#1241): after an update the files of the old build are gone. */
export class PartLoadError extends Error {
  constructor(cause: unknown) {
    super('A part of the canvas could not be loaded.', { cause });
    this.name = 'PartLoadError';
  }
}

/**
 * Passes the loaded module on, or rejects with a {@link PartLoadError}. Only the import itself is wrapped, so an error in the
 * code of a part is never taken for one, and no error text is looked at. The element reports the failure to its host with the
 * `partfailed` event; the message is the host's.
 */
export function loadPart<T>(load: () => Promise<T>): Promise<T> {
  return load().catch((error: unknown) => {
    throw new PartLoadError(error);
  });
}
