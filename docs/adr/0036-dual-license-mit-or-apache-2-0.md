# ADR 0036: Dual license MIT OR Apache-2.0

- Status: accepted
- Date: 2026-12-19
- Issues: #1047
- Pull requests: #1048
- Supersedes in part: [ADR 0008](0008-repository-tooling-conventions.md) (item 7, the MIT license)

## Context

[ADR 0008](0008-repository-tooling-conventions.md) licensed the repository under MIT. On 2026-12-19 the
owner decided to license every public GravionLabs product repository under `MIT OR Apache-2.0`, the
convention of the Rust ecosystem that gantry and mcp-studio already follow. MIT stays simple and
compatible with GPLv2; Apache-2.0 adds an explicit patent grant and terms for contributions. All
contributors so far are the owner and bots, so the change needs no one else's consent.

## Decision

1. Elysion is licensed under `MIT OR Apache-2.0`, at the user's option. `LICENSE-MIT` (the former
   `LICENSE`, copyright line kept) and `LICENSE-APACHE` sit at the root.
2. Every license field says `MIT OR Apache-2.0`: the `package.json` files and the OCI label
   `org.opencontainers.image.licenses` of the images built in `.github/workflows/ci.yml`.
3. A contribution submitted for inclusion is dual licensed the same way, without additional terms
   (README, `## License`).

## Consequences

- Users who need the patent grant take Apache-2.0; projects under GPLv2 take MIT.
- A new package or image in the repository declares `MIT OR Apache-2.0`.
