# The pnpm workspace

- After editing `packages/shared-types` or `packages/node-logging`, rebuild it (`pnpm --filter @elysion/<name> build`): its users read the compiled JS and `.d.ts`, not the `.ts`.
- A new TypeScript project needs a `.oxlintrc.json` that extends the root one, a `lint` script (`oxlint --deny-warnings`) and an entry in `lint-staged.config.mjs`.
- **TypeScript 6, not 7**, in every app: read [ADR 0002](../adr/0002-typescript-version-split.md) before trying 7.
- `apps/business-backend` is not a pnpm workspace project; adding it breaks `--frozen-lockfile`.
- A native postinstall script that pnpm refuses goes into `allowBuilds` in `pnpm-workspace.yaml`; never use `--ignore-scripts`.
- A new read across apps, or of a file outside them, goes into `scripts/check-changed-rules.mjs`, so that the gate runs what the change reaches.
