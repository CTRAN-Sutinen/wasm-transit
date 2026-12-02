# One UI system for the generated UIs

The generated UIs share one visual and interaction system in four
layers: tokens, primitives, answer renderers, and shells. A layer uses
only the layers above it. A host only maps declared answers to state
(`docs/architecture/generated-uis.md`, "The answers"), so the Svelte
code becomes renderers. This unit makes those
renderers one system, so the same answer looks and behaves the same in
every UI that shows it. Each UI still builds its own copy and is
deployed on its own.

## What is true today

Measured 2026-12-01 with carto (import edges) and rg over `web/src`:

- **The tokens are colors and one face.** `web/src/uis/base.css`
  defines 39 color tokens on the agency's blue, grey, black, and white:
  the neutrals, the accent, the states with their soft fills, the
  freshness states, `--highlight`, eight chart series, and the dark
  `chrome` bar that the staff UIs and the sign's header use. The face
  is Source Sans 3, bundled. The components use the older tokens widely
  (`--line` 249 times, `--muted` 234); no component yet uses the
  freshness, highlight, or series tokens. The dark values are written
  twice, once for `prefers-color-scheme` and once for
  `[data-theme="dark"]`, and `.chrome` repeats the dark state colors.
  Nothing else is a token:
  - type: about 10 font sizes between 0.7rem and 1rem (0.75, 0.78,
    0.8, 0.82, 0.85, 0.88, 0.9, 0.95, and others);
  - space: 187 distinct `padding` values;
  - radius: 10 values (2, 3, 4, 5, 6, 8, 10, 12px, 999px, 50%);
  - color: 105 hex literals in `.svelte` files (2026-12-02). Some are
    data, such as a route's color or a stop status's `STATUS_COLORS`.
    The rest are tokens not yet used: the maps' orange marks the
    picked item (`--highlight`), and their blue is a second meaning
    that collides with the blue accent.
- **Few primitives are shared.** `web/src/components/primitives/` holds
  9 files. `Unavailable` has 7 importers and `Combobox` 6. `Toggle`,
  `Tablist`, `DayTypePicker`, and `HourWindowPicker` have 1 each.
  `web/src/components/forms.css` (190 lines) styles controls outside
  the primitives, and 6 files import it.
- **Most components serve one UI.** Of the 78 files directly in
  `web/src/components/`, 54 have one importer and 2 have none. 6 have
  three or more.
- **Freshness has no shared look.** Each component decides how a live,
  scheduled, stale, or unavailable answer looks, though a page never
  shows an old answer as current (`docs/architecture/README.md`).

## Scope, in order

1. **Tokens.** `base.css` gains scales for type (about 5 steps),
   space, radius (3), elevation, z-index, and motion durations. The
   dark values are written once. A route badge's fallback pair gets a
   token. The colors and the freshness tokens exist; the components
   move to them in step 3. A raw hex value stays only where it is data (a feed's route
   color, a status palette keyed by data).
2. **Profiles.** A UI names one profile in its `ui.json`. A profile
   describes how the UI is used, not only its size, along six axes:
   - **distance:** across a room, at arm's length on a phone, or at a
     desk. It sets the type scale and the contrast.
   - **density:** one answer read at a glance, or many rows compared.
     It sets the spacing, the row height, and how much fits on screen.
   - **input:** none, touch, or pointer and keyboard. It sets the
     target size, whether hover shows anything, and keyboard
     shortcuts.
   - **attention:** a glance, a short task, or a long work session. It
     sets what stays put between visits (a selection, a draft) and how
     an error and an undo are shown.
   - **change:** answers that refresh by themselves, or answers the
     person changes. It sets how a new answer appears, how loudly
     freshness shows, and the motion.
   - **screens:** one window, or several windows on several monitors.
     It sets whether a shell can put a view in a window of its own.

   | profile | distance | density | input | attention | change | screens | UIs |
   |---|---|---|---|---|---|---|---|
   | signage | across a room | glance | none | glance | refreshes | one | stop-display |
   | rider | phone | glance | touch | short task | refreshes | one | ride-now |
   | field | phone or desk | forms | touch, or pointer and keyboard | short task | the person's edits | one | stops |
   | operations | desk | many rows, map always on | pointer and keyboard | long session | refreshes, and the person acts | one or several | disruptions |
   | workspace | desk | many rows, tables | pointer and keyboard | long session | the person's edits and drafts | one or several | service-change, service-design |

   Planners and dispatchers work across several windows and monitors,
   so the staff profiles treat several windows as normal, not as an
   extra. For example, a dispatcher keeps the map on one monitor and
   Status and Dispatch on another, and a planner keeps a pattern's
   trips beside its map. None of this is built yet. The windows keep in
   step over `BroadcastChannel`.

   A profile is a set of token values plus the primitive variants it
   allows: signage has no controls, and workspace has the dense table
   and keyboard shortcuts. A renderer reads the profile only through
   tokens and those variants, never by checking which UI it is in. A
   renderer works in every profile that shows its answer type: the
   departure list serves signage and rider. A UI used in two ways, such
   as stops in the field and at a desk, picks its profile's values by
   viewport.
3. **Primitives.** Controls with no domain knowledge: button, field,
   combobox, toggle, tab list, table, badge, dialog, and the panel
   (`TaskFrame`). Each owns its styles and its accessibility
   (`roving.ts`, focus, reduced motion). `forms.css` folds into the
   primitives that it styles. The components move to tokens and
   primitives in this step, one UI at a time.
4. **Answer renderers.** A page binds each declared answer
   (`web/src/uis/<id>/ui.json`, `answers`) to its state. A renderer takes one answer type from the generated TS bindings
   (`web/src/types/`) and draws it: a departure list, a day profile, a
   coverage layer, an unavailable notice. It is keyed to the answer,
   not to a UI. The panels that serve one UI become renderers, or move
   into that UI's folder (`web/src/uis/<id>/`) as part of its shell.
5. **Docs.** `docs/architecture/web.md` describes the four layers and
   where each lives. `docs/CONVENTIONS.md` states the rules for using
   the tokens and primitives.

## Constraints

- **A renderer computes no answer.** It formats and lays out what the
  op answered (`docs/architecture/web.md`, "Parity").
- **Personas assemble in shells.** A renderer serves every UI that
  shows its answer type. Only a shell knows its persona.
- **Windows share one state.** When a UI spans windows, one window
  owns the live feeds and the clock. The channel carries every input:
  what the person set (a selection, a date, an opened disruption) and
  each live snapshot. Every window answers the same inputs, so all of
  them show the same answer and the same freshness. A window that loses
  the channel says so, and does not show its answers as current.
- **Each UI stays its own product.** A token change reaches a UI when
  that UI is rebuilt and deployed.
- **No style gate.** Components move to the tokens by migration. No
  lint or gate counts raw values.
- **Only Baseline widely available CSS** (`docs/CONVENTIONS.md`).
- `just e2e` (with the accessibility gate) passes after each step, and
  each UI's screenshot (`node tools/ui-shot.mjs <ui>`) is reviewed for
  changes to how it looks.

## Done when

- `base.css` defines the scales of step 1 and writes the dark values
  once.
- Each UI's `ui.json` names its profile, and each profile's token
  values and variants are defined once.
- rg finds no font size, radius, or padding value in a `.svelte` file
  that is not a token, and no hex color other than data.
- Each component in `web/src/components/` is a primitive or a
  renderer. A component with one importer lives in that UI's folder.
- Each UI that shows the same answer type uses the same renderer.
- `docs/architecture/web.md` and `docs/CONVENTIONS.md` describe the
  system, and `just check` passes.
