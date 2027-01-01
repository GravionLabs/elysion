# Color

Read when you add a color role, a theme, or a status color. Roles only: values live in `packages/design-tokens/tokens.css`.

## Roles

| Role              | Used for                               | Token                                                |
| :---------------- | :------------------------------------- | :--------------------------------------------------- |
| background        | page behind everything                 | `--c-bg`                                             |
| surface           | top bar, cards, panels, dialogs, menus | `--c-surface-1` (`-2`, `-3` for nested areas)        |
| border            | dividers, outlines                     | `--c-border`, `--c-border-muted`                     |
| text / muted text | content / secondary content            | `--c-text`, `--c-text-subtle`                        |
| primary action    | the one main action of a view          | `--c-primary`, `--c-primary-hover`, `--c-on-primary` |
| danger            | destructive action, error              | `--c-danger`                                         |
| warning           | caution that does not block            | `--c-warning`                                        |
| focus             | the focus ring                         | `--c-focus`                                          |
| votable           | the frame of what a voting is about    | `--c-votable`                                        |
| canvas accents    | sticky notes and shapes on the board   | `--c-node-*`                                         |

## Rules

- A view has at most one primary action.
- Every role is defined for light and dark (`:root` and `:root[data-theme='dark']` in the token file); a missing pair is a bug.
- Status colors (success, warning, danger) always come with an icon or label.
- Contrast: text 4.5:1, large text and icons 3:1, checked for each theme.
- A new role is added only when no existing role fits; name it by purpose, not by hue.
- Canvas accents are content, not chrome: do not use them for shell controls.
