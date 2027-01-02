import type { Language } from '../../app/shared/language';
import type { DemoStore } from '../store/demo-store';

/** A call of the API as the demo backend sees it: `path` is without the query. */
export interface DemoRequest {
  method: string;
  path: string;
  body?: unknown;
}

export interface DemoResponse {
  status: number;
  body: unknown;
}

export interface RouteCall {
  /** The values of the `:name` parts of the route's path. */
  params: Record<string, string>;
  body: unknown;
  store: DemoStore;
  now: Date;
  /** The language of the running copy. */
  language: Language;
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
export const badRequest = (message: string): DemoResponse => ({ status: 400, body: { message } });
export const notFound = (): DemoResponse => ({ status: 404, body: { message: 'Not Found' } });
