# apps/bff

- Read configuration through `AppConfigService`, never from `process.env`. A new variable also goes into `validateEnv`, `.env.example`, the table in `docs/specs/bff.md` and, if the container needs it, the compose file.
- Pass the caller's token on (`@AccessToken()`): the business backend decides what a user may do, so derive no role here.
- `test/fake-business-backend.ts` has the routes and status codes of the business backend's `Endpoints/`: keep it in step with them.
- Check: build, run `node dist/main.js` and call the changed endpoint with `curl`. After a change of the Dockerfile, build and run the image.
