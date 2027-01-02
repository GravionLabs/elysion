import { boardContentRoutes } from './board-content';
import { boardRoutes } from './boards';
import type { DemoRequest, DemoResponse, DemoServices, Route } from './http';
import { personRoutes } from './person';
import { roomRoutes } from './rooms';
import { snapshotRoutes } from './snapshots';
import { templateRoutes } from './templates';
import { votingRoutes } from './voting';

const ROUTES: readonly Route[] = [
  ...personRoutes,
  ...boardRoutes,
  ...boardContentRoutes,
  ...votingRoutes,
  ...snapshotRoutes,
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

/** The demo backend: answers a call of the API, and one it has no route for with 501. */
export async function handle(
  { method, path, query = new URLSearchParams(), body }: DemoRequest,
  services: DemoServices,
  now = new Date(),
): Promise<DemoResponse> {
  for (const route of ROUTES) {
    const params = route.method === method ? match(route.path, path) : null;
    if (params) return route.answer({ ...services, params, query, body, now });
  }
  console.error(`demo-backend: no route for ${method} ${path}`);
  return { status: 501, body: { message: 'Not part of the demo.' } };
}
