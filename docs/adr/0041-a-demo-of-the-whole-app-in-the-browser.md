# ADR 0041: A demo of the whole app in the browser

- Status: Accepted (2027-01-02, by the product owner, as proposed)
- Date: 2027-01-02
- Issues: #1348 (PBI of Feature #1347)
- Builds on: [ADR 0009](0009-angular-shell-state.md) (services with signals), [ADR 0016](0016-angular-oidc-library.md) (the login)
- Amends: [ADR 0022](0022-documentation-site.md) (the live demo of the site)

## Context

The site carries a demo of the canvas alone (ADR 0022, point 8). It shows a whiteboard, but not what Elysion is: the board list,
rooms, templates, sharing and versions are missing. Who wants to see those has to start the whole stack with Docker.

ADR 0022 said that a demo of the application cannot be a static site because it needs the services. The canvas demo showed a
way around that: `LocalBoardSocket` is a board server inside the page. What the shell needs besides the canvas is a set of HTTP
calls below `/api`, whose types are in the `*-api.ts` files of `apps/frontend`, and a signed-in person.

### Alternatives

- **A hosted demo with the real services.** It shows the real behavior and needs no second backend. It also needs a server, an
  identity provider, accounts or a shared login, clean-up, and protection against abuse of what strangers upload. Not chosen: the
  running cost and the responsibility for other people's data are out of proportion to a demo.
- **A mock service worker** that answers `/api` outside the app. The app would not notice it. But a worker has its own life cycle
  (the first load runs without it, an old one stays after an update), its scope depends on the path of the host, and it is not
  available in every private window. It answers HTTP only, so the login and the WebSocket need another solution anyway. Not chosen.
- **A separate demo app** with its own pages. It would be free of the services, but it is a second interface that has to follow
  each change of the first, and it shows a copy instead of the product. Not chosen.

## Decision

The whole app runs as a static demo, with a demo backend inside the page. It replaces the canvas demo below `<base>/demo/`.

1. **One app, a second entry.** The build configuration `demo` of `apps/frontend` starts from `src/demo/main.ts`: the same `App`
   and the same routes with other providers. Everything of the demo is in `apps/frontend/src/demo/`. Nothing in `src/app/` imports
   from there. Where the demo needs the app to differ, `src/app/` gets an injection token whose default is the installed app.
2. **The demo backend is an HTTP interceptor.** An `HttpInterceptorFn` turns each `/api` request into a call of a plain route
   function (`request -> response`) from a route table with one file per area. The functions hold the rules, use the types of
   the `*-api.ts` files, and know neither Angular nor IndexedDB.
3. **Storage is behind `DemoStore`.** The route functions read and write through this interface only: IndexedDB in the browser, memory
   in unit tests and where the browser blocks storage. Data stays in the visitor's browser.
4. **An unknown call answers 501.** An `/api` call without a route writes a `console.error` that starts with `demo-backend:`, with
   the method and the path but not the query, and never reaches the network.
5. **The canvas uses `LocalBoardSocket`** of `apps/frontend-canvas`: a board per IndexedDB database, a `BroadcastChannel` between
   tabs. Reading, copying and restoring a stored board is a module next to it. The demo imports both from the source of the canvas package.
6. **A demo session takes the place of the login.** It is provided instead of `SessionService`, with one made-up person who is
   signed in from the start. `provideLogin()` is not called, so the login library is not started and `/auth-config.json` is not requested.
7. **Hash routing and a relative base.** Routes are in the hash (`#/favorites`), and files are addressed relative to the page, so the folder
   works below any path of a static host without rewrite rules.
8. **English and German**, one copy each as in the installed app, with a switch.

### How ADR 0016 is kept

ADR 0016 stays as it is for the installed app: `angular-auth-oidc-client`, the login guard and the tokens in memory. The demo session
exists only in the demo build. It is no login that can be bypassed: it holds no token, and the demo has no service to call.

The production build contains no demo code. It starts from `src/main.ts`, which does not reach `src/demo/`, and `tsconfig.app.json`
leaves that folder out. There is no switch at run time (no setting, address or flag) that turns the installed app into the demo.

### What the demo leaves out

- **Administration, audit log, webhooks and access tokens.** They are about running Elysion for an organization or connecting
  it to other systems, and have nothing to act on in a page without a server. The demo hides their entries.
- **Other people who draw or vote.** People to share with are made-up data; nobody joins.

### Where the texts of the demo live

The demo's own texts (its bar, the reset, its hints) are in a table in `src/demo/`, in English and German, chosen by the language of the
running copy. They are not marked with `i18n` or `$localize` and are not in `src/locale/`: `i18n:extract` reads the production entry,
so it would not find them, and a text without a translation fails the build. The texts of the app itself stay in the
message files and are the same in both builds.

## Consequences

- Anyone can try boards, rooms, templates, voting, versions and sharing without an installation or an account.
- **The rules of the API exist a second time**, in TypeScript next to the C# of the business backend, and the two can drift: the demo may
  accept what the service refuses, or the other way round. A change of an API rule may need a change in `src/demo/`.
- Two things limit the drift. The route functions share the types of the `*-api.ts` files with the app, so a changed shape fails the
  compilation. Browser tests run the main flows against the built demo and fail on an unknown call, so a new call of the app needs a
  route. Neither finds a rule that changed while the shape stayed the same.
- **The tests against the real stack stay.** The demo backend shows nothing about the services, so a browser test against the demo
  never replaces one in `apps/e2e` that checks their behavior.
- The app gets a few injection tokens that only the demo sets. Their defaults need tests, because a wrong one would change the installed app.
- The site builds the Angular app too, so its build takes longer and runs for changes of `apps/frontend`.
- The canvas demo and its code are removed when the new demo has all it offers (#1351). Until then the site publishes the canvas demo.
