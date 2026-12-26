# Roadmap

Order of work for the open issues. Updated 2026-12-26. Work runs on `release/next` ([ADR 0030](docs/adr/0030-rolling-release-branch.md));
the release pull request into `main` is the human review point, and each release has a GitHub milestone `M<nnn> <name>`. The last
pre-release on that day was `v0.5.0-beta.120`.

What was built so far is in [docs/roadmap.md](docs/roadmap.md).

## Where we are

The work is Epic #939, Elysion 1.0. Epic #842 (workshops and integrations, milestone M016) is done.

| Feature                        | State on 2026-12-26                                 |
| ------------------------------ | --------------------------------------------------- |
| #940 Dependencies up to date   | done                                                |
| #941 A more polished interface | done                                                |
| #942 Collaboration for 1.0     | open; its PBIs in milestone M017 are done           |
| #943 Ready to operate 1.0      | open: the release (#973); checks moved to after 1.0 |

## M017 — Elysion 1.0

| Order | Issue | Title                         | Depends on / decision                     |
| ----- | ----- | ----------------------------- | ----------------------------------------- |
| 1     | #973  | chore(release): release 1.0.0 | the owner merges the release pull request |

## M018 — After 1.0

Moved out of 1.0, without an order among them:

| Issue | Title                                                    | Needs              |
| ----- | -------------------------------------------------------- | ------------------ |
| #959  | the canvas and facilitation on touch devices and tablets | a tablet           |
| #965  | decide the compatibility promise of 1.0                  | a decision, ADR    |
| #967  | the Helm chart on a managed cluster                      | a cloud account    |
| #970  | a screen reader pass                                     | NVDA and VoiceOver |
| #908  | decide whether MiniStack emulates AWS                    | a decision         |
| #1065 | diagrams from Cartouche on a board                       | a decision         |

## Later

- Open bugs and PBIs without a milestone, and the decision on email notifications (#964), are on the
  [project board](https://github.com/users/GravionLabs/projects/17).
