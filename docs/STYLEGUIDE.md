# UI style guide

Binding for every UI change in the shell (`apps/frontend`) and the canvas (`apps/frontend-canvas`). Read the whole file first; read a deep-dive file only when its condition applies. A deviation needs a reason in the PR. `Open:` marks a point the owner has not decided yet.

## Tokens

- All values live in [`packages/design-tokens/tokens.css`](../packages/design-tokens/tokens.css) (CSS custom properties, `--c-*` for colors, `--radius-*`, `--shadow*`, `--transition-fast`). This guide names roles, never values. The brand decision (name, palette direction) is in [the brand page](brand/README.md).
- Never hard-code a color, size, radius or shadow in a component; use a token.
- A new token needs a role name and an entry in the token file, not in this guide.
- Planned by #949 (not yet in the file): elevation `--shadow-1..3`, radius `--radius-s/m/l`, and a type scale. Until they land, use the existing `--radius-md`, `--radius-xl` and `--shadow*` tokens.

## Color

- Roles: background (`--c-bg`), surface (`--c-surface-1..3`), border, text and muted text (`--c-text`, `--c-text-subtle`), primary action (`--c-primary`), danger, warning, focus.
- Text on a surface has a contrast ratio of at least 4.5:1 (3:1 for large text and icons), in light and dark.
- Dark mode is the same roles with dark values: the theme is set on `<html>` as `data-theme="dark"` by `ThemeService`. Never test a color in one theme only.
- Color is never the only signal; pair it with an icon or text.
- Read [styleguide/color.md](styleguide/color.md) when you add a role, a theme, or a status color.

## Typography

- The shell uses `system-ui` today; Inter is planned by #949 (self-hosted, no third-party font host). Code uses the monospace default.
- Sizes come from the type scale in the token file (planned by #949); the top bar and menus use 14 px for labels and 600 weight for titles, as in `topbar/top-bar.scss`.
- Body text and line length: `Open: minimum body size and maximum line length, not yet set.`

## Spacing

- Gaps between siblings come from the parent, not the child. Use the gaps the existing components use (for example 14 px in the top bar) until a spacing scale exists.
- `Open: spacing scale in the token file, intended?`

## Radius and elevation

- Radius comes from the scale in the token file; nested elements use a smaller radius than their parent.
- Elevation: flat surfaces have no shadow; the top bar uses `--shadow`; only overlays (menus, dialogs) use `--shadow-lg`.

## Components

- Reuse the component or class in [styleguide/components.md](styleguide/components.md) before you build a new one.
- Interactive targets are at least `Open: n` px high and wide.
- Every interactive component has hover, focus, active and disabled states; focus is always visible (`--c-focus`).
- Buttons: primary (`button primary`), secondary (`button`), small (`button small`) and danger (`button danger`) exist; ghost and icon-only with a tooltip do not yet, `Open: which class, and is the title attribute the tooltip?`.
- Menus (`menu`, `menu-item`, `menu-item danger`) and dialogs (`dialog`, `dialog-header`, `dialog-actions`) follow the anatomy in [styleguide/ux-rules.md](styleguide/ux-rules.md).
- Read [styleguide/components.md](styleguide/components.md) when you add, change or compose a component.

## UX rules

- Every action gives feedback within 100 ms; slower work shows progress.
- A destructive action asks for confirmation or can be undone.
- Empty states say how to fill the view (the first board, the first template); every data view has an empty, loading and error state.
- Loading: a loading splash while sign-in starts is planned by #956; `Open: one loading pattern for data views, skeleton or spinner?`
- Language: English is the source, German the second language. Every visible string is marked for translation and its German text is added in the same change (`apps/frontend/AGENTS.md`, "Localization"). Labels are short verbs for actions (`New board`), plain nouns for places.
- Read [styleguide/ux-rules.md](styleguide/ux-rules.md) when you add a flow, a form, a dialog or an error message.
- Read [styleguide/ux-review-rubric.md](styleguide/ux-review-rubric.md) when reviewing a UI change.

## Cross-platform

- Supported targets: `Open: browsers, OS and minimum window width, not yet written down.`
- Keyboard: every action is reachable without a mouse, with visible focus. `Open: Cmd or Ctrl per platform for shortcuts; check the existing shortcuts before adding one.`
- Motion: `prefers-reduced-motion` ends transitions at once (`apps/frontend/src/styles.scss`); keep that when you add an animation.
- Layout works down to a narrow window without horizontal scroll. `Open: breakpoints.`

## When this guide is silent

1. Follow the nearest existing component or screen that solves the same problem.
2. If none exists, choose the simplest option that uses tokens only.
3. Write the choice and the reason in the PR; if it will recur, add a rule here or in a deep-dive file.
