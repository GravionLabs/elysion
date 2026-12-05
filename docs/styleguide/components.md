# Components

Read when you add, change or compose a component. Paths are the project's own.

## Inventory

| Component or class                                          | Use it for                                                  | Where                                                                                                                 |
| :---------------------------------------------------------- | :---------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------- |
| `button`, `button primary`, `button small`, `button danger` | actions                                                     | each screen's stylesheet (`board-list.scss`, `deactivated.scss`, `admin/admin-shared.scss`); no shared stylesheet yet |
| `menu`, `menu-item`, `menu-check`, `menu-item danger`       | action lists and toggles                                    | `apps/frontend/src/app/topbar/*.scss`                                                                                 |
| `dialog`, `dialog-header`, `dialog-actions`                 | blocking questions and forms                                | `apps/frontend/src/app/**`                                                                                            |
| `banner-button`                                             | an action inside an inline banner                           | `apps/frontend/src/app/**`                                                                                            |
| `title-button`, `title-input`                               | a board title that turns into a field to rename it in place | `apps/frontend/src/app/topbar/top-bar.scss`                                                                           |
| `app-brand`                                                 | the project mark                                            | `apps/frontend/src/app/shared/app-brand.ts`                                                                           |

Open: the button and dialog classes are copied into each screen's stylesheet, not shared. Extract a shared Button and Dialog, or is that not wanted yet?

## Rules

- A new component is added only when no inventory entry fits; extend a variant first.
- Props describe roles (`variant="danger"`), not looks (`color="red"`).
- Every component lists its states: default, hover, focus, active, disabled, loading, error.
- Spacing between siblings is set by the parent, not the child.
- Icons: `Open: one icon set and its sizes`. An icon-only button has an accessible name (`aria-label`, translated).

## Button hierarchy

One variant per role; a view or dialog footer has at most one primary button.

| Variant                    | Use it for                                                       | Status                                             |
| :------------------------- | :--------------------------------------------------------------- | :------------------------------------------------- |
| primary (`button primary`) | the one main action                                              | exists                                             |
| secondary (`button`)       | other actions beside the primary, such as Cancel                 | exists                                             |
| small (`button small`)     | compact rows and toolbars                                        | exists                                             |
| danger (`button danger`)   | an action that destroys data; never Cancel                       | exists                                             |
| ghost / quiet              | frequent actions in toolbars and rows                            | Open: class and styling                            |
| icon-only                  | a quiet action with a familiar icon; accessible name and tooltip | Open: tooltip mechanism (today `title` attributes) |
| link                       | navigation, not an action that changes data                      | Open: class                                        |
