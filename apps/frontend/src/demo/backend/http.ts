import type { Language } from '../../app/shared/language';
import type { DemoStore } from '../store/demo-store';

/** A call of the API as the demo backend sees it: `path` is without the query, which a call can leave out. */
export interface DemoRequest {
  method: string;
  path: string;
  query?: URLSearchParams;
  body?: unknown;
}

export interface DemoResponse {
  status: number;
  body: unknown;
}

/** The documents of the boards: what is drawn on them, which the canvas stores itself. */
export interface BoardDocuments {
  /** The content of a board as a Yjs state, or `null` when nothing was ever stored for it. */
  read(boardId: string): Promise<Uint8Array | null>;
  /** Gives a new board its content. Resolves when it is stored. */
  write(boardId: string, document: Uint8Array): Promise<void>;
  /** Puts the content of a version on a board, also where it is open. Resolves when it is stored. */
  restore(boardId: string, version: Uint8Array): Promise<void>;
  /** Resolves when the copy is stored. */
  copy(fromId: string, toId: string): Promise<void>;
  /** Also cuts off the tabs that show the board, so that none of them stores it again. */
  remove(boardId: string): Promise<void>;
}

export type SceneName =
  | 'brainstorming'
  | 'kanban'
  | 'retrospective'
  | 'welcome'
  | 'big-retro'
  | 'sailboat-retro'
  | 'backlog-refinement'
  | 'sprint-planning'
  | 'story-mapping'
  | 'project-kickoff'
  | 'postmortem'
  | 'architecture-workshop';

/** What the routes work with. */
export interface DemoServices {
  store: DemoStore;
  documents: BoardDocuments;
  /** The text of a built-in template's file in the business backend, by its name without the extension and its language. */
  scenes: (name: SceneName, language: Language) => Promise<string>;
  /** The picture of a scene for a card, or `null` when there is nothing to draw. */
  drawScene: (scene: string) => Promise<Blob | null>;
  /** The language of the running copy. */
  language: Language;
}

export interface RouteCall extends DemoServices {
  /** The values of the `:name` parts of the route's path. */
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  now: Date;
}

/** One route: `path` is a pattern such as `/api/boards/:id/open`. */
export interface Route {
  method: string;
  path: string;
  answer: (call: RouteCall) => DemoResponse | Promise<DemoResponse>;
}

export const ok = (body: unknown): DemoResponse => ({ status: 200, body });
export const created = (body: unknown): DemoResponse => ({ status: 201, body });
export const noContent = (): DemoResponse => ({ status: 204, body: null });
export const badRequest = (message: string): DemoResponse => ({
  status: 400,
  body: { message },
});
export const refused = (status: number, message: string): DemoResponse => ({
  status,
  body: { message },
});
export const notFound = (): DemoResponse => ({
  status: 404,
  body: { message: 'Not Found' },
});
