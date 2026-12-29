/**
 * The number of the socket protocol a client speaks, from the `protocol` parameter of its `/yjs` URL. A client that names
 * none, or something that is no whole number above 0, is one from before the number existed: it speaks 1.
 */
export function clientProtocol(parameter: string | null): number {
  const number = parameter !== null && /^\d+$/.test(parameter) ? Number(parameter) : 0;
  return number > 0 ? number : 1;
}

/**
 * Whether a client has to be reloaded before it may connect. A number this service does not know yet is fine: a new tab
 * can reach an old replica during an update.
 */
export function isClientTooOld(parameter: string | null, lowest: number): boolean {
  return clientProtocol(parameter) < lowest;
}
