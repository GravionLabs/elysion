import { ElementsRejectedError } from './write-elements.js';

/**
 * The limits of an agenda, as in the canvas (`apps/frontend-canvas/src/facilitation/agenda.ts`), which reads what is written
 * here: a change of one is a change of both.
 */
const MAX_ITEMS = 100;
const MAX_TITLE_LENGTH = 200;
const MIN_MINUTES = 1;
const MAX_MINUTES = 24 * 60;

/** An item of a board's agenda that nobody has started (the canvas's `AgendaItem`). */
export interface PendingAgendaItem {
  id: string;
  title: string;
  /** The planned duration, whole minutes. */
  durationMin: number;
  /** The frame the item is about, or `null`. */
  frameId: string | null;
  state: 'pending';
  spentMs: 0;
  startedAt: null;
}

/**
 * The agenda of a template as a plan to start from, by the rules with which the canvas reads one from a file
 * (`agendaFromFile`), so that the board is the same whoever made it: every item is pending, a title is trimmed and cut, a
 * duration is brought within its limits, and what is no item, an id that comes again and everything after the first 100 are
 * left out. Throws {@link ElementsRejectedError} when `input` is no list.
 */
export function planAgenda(input: unknown): PendingAgendaItem[] {
  if (!Array.isArray(input)) {
    throw new ElementsRejectedError('agenda must be a list.', 'invalid');
  }
  const items = new Map<string, PendingAgendaItem>();
  for (const raw of input.slice(0, MAX_ITEMS) as unknown[]) {
    const item = pendingItem(raw);
    if (item && !items.has(item.id)) items.set(item.id, item);
  }
  return [...items.values()];
}

function pendingItem(raw: unknown): PendingAgendaItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, title, durationMin, frameId } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof title !== 'string') return null;
  if (typeof durationMin !== 'number' || !Number.isFinite(durationMin)) return null;
  return {
    id,
    title: title.trim().slice(0, MAX_TITLE_LENGTH),
    durationMin: Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(durationMin))),
    frameId: typeof frameId === 'string' && frameId !== '' ? frameId : null,
    state: 'pending',
    spentMs: 0,
    startedAt: null,
  };
}
