# Workshop templates

`build.py` makes the eight large workshop templates as `.excalidraw` files, in English and German:

| File                    | Areas | Minutes |
| ----------------------- | ----- | ------- |
| `big-retro`             | 8     | 75      |
| `sailboat-retro`        | 6     | 60      |
| `backlog-refinement`    | 7     | 60      |
| `sprint-planning`       | 7     | 90      |
| `story-mapping`         | 7     | 120     |
| `project-kickoff`       | 8     | 90      |
| `postmortem`            | 7     | 60      |
| `architecture-workshop` | 7     | 90      |

They are in `apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/en` and `.../de`. Change the
generator and run it again; do not edit the files by hand.

```sh
python3 -m venv /tmp/workshop-templates && /tmp/workshop-templates/bin/pip install pillow
/tmp/workshop-templates/bin/python scripts/workshop-templates/build.py de
/tmp/workshop-templates/bin/python scripts/workshop-templates/build.py en
```

It measures texts with Arial from macOS (`REG` in `kit.py`), so run it on a Mac or point `REG` to an Arial file.

- `kit.py` has the building blocks and the checks: `OVERFLOW` (a text is too long), `TEXTS MEET`, `NOTE ON TEXT` and
  `AREAS MEET` (things overlap). The three `AREAS MEET` lines of `boat-frame-3` are intended: sky and sea lie behind
  the areas.
- `build.py` has the boards, written in German.
- `en.json` has the English text for each German one. The run for English lists texts without a translation.

Both languages have the same elements with the same ids; only texts and their places differ. Each file has its agenda
under `elysionAgenda`, linked to the frames.

**Names of fields.** Areas and fields have a name in `customData.elysionSlot`, the same in both languages, for example
`actions/action-1/who` or `what-did-we-agree-on/2/action`. Programs find a field by it, whatever the language. The name
is made from the English texts, so a changed English heading changes it: boards made before keep the old name.

**Meanings of fields.** The fields of actions also say what they are for, in `customData.elysionMeaning`
(`{ kind, part, number }`, the values in [docs/api.md](../../docs/api.md)), so programs find them in every template the
same way. A card of actions takes `action`, its number, counted from left to right (`card()`, `actions()`);
a table of actions decided before takes `past` with the part of each column, numbered by row (`table()`). The generator
stops when a board has the same kind, part and number twice.

**Headings to write over.** A box with a text that is not locked, such as "Topic 1", counts as a label only while its text is
in `HEADINGS` of `packages/board-fields/src/template-texts.ts`. Add a new one there in both languages; the tests of that package
fail without it.
