// The dev server's proxy (`ng serve`, read when it starts): /api to the BFF and /yjs to the realtime service on the host.
// Their ports are those of this checkout's stack (3000 and 3001, plus ELYSION_PORT_OFFSET for a second stack, #890).
// /auth-config.json is answered here too: the committed `public/auth-config.json` names the default stack's Keycloak (8081),
// so the authority is replaced by the issuer of this checkout's stack (#902). The container build writes its own file.
import { readFileSync } from 'node:fs';
import { currentStack } from '../../scripts/dev-stack-config.mjs';

const { urls } = currentStack();

/** The committed auth config with the authority of the given issuer. */
export function authConfig(issuer, file = new URL('./public/auth-config.json', import.meta.url)) {
  return { ...JSON.parse(readFileSync(file, 'utf8')), authority: issuer };
}

/** `bypass` of the proxy entry: answers the request itself (the target is never called). */
export function serveAuthConfig(req, res) {
  const body = JSON.stringify(authConfig(urls.issuer));
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
  return req.url;
}

export default {
  '/api': { target: urls.bff, secure: false },
  '/yjs': { target: urls.realtime, secure: false, ws: true },
  '/auth-config.json': { target: urls.bff, bypass: serveAuthConfig },
};
