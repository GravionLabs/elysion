import type { Language } from '../../app/shared/language';
import type { DemoStore } from '../store/demo-store';
import { boardRoutes } from './boards';
import type { DemoRequest, DemoResponse, Route } from './http';
import { personRoutes } from './person';
import { roomRoutes } from './rooms';
import { templateRoutes } from './templates';

const ROUTES: readonly Route[] = [
  ...personRoutes,
  ...boardRoutes,
  ...roomRoutes,
  ...templateRoutes,
];

/** The values of the `:name` parts when the path fits the pattern, else `null`. */
function match(pattern: string, path: string): Record<string, string> | null {
  const expected = pattern.split('/');
  const actual = path.split('/');
  if (expected.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of expected.entries()) {
    if (part.startsWith(':')) params[part.slice(1)] = actual[index];
    else if (part !== actual[index]) return null;
  }
  return params;
}

/** The demo backend: answers a call of the API from the store, and one it has no route for with 501. */
export async function handle(
  { method, path, body }: DemoRequest,
  store: DemoStore,
  now = new Date(),
  language: Language = 'en',
): Promise<DemoResponse> {
  for (const route of ROUTES) {
    const params = route.method === method ? match(route.path, path) : null;
    if (params) return route.answer({ params, body, store, now, language });
  }
  console.error(`demo-backend: no route for ${method} ${path}`);
  return { status: 501, body: { message: 'Not part of the demo.' } };
}
