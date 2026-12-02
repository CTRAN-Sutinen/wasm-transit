# One UI system for the generated UIs

The generated UIs share one visual and interaction system: tokens,
primitives, renderers, the frame, and shells, laid out in
`web/src/system/` (`docs/architecture/web.md`, "The UI system"). A
host only maps declared answers to state
(`docs/architecture/generated-uis.md`, "The answers"). This unit
finishes the system, so the same answer looks and behaves the same in
every UI that shows it. Each UI still builds its own copy and is
deployed on its own.

## What is true today

Measured 2026-12-02 with carto (import edges) and rg over `web/src`:

- **The tokens are colors and one face.** `web/src/system/tokens.css`
  defines 39 color tokens on the agency's blue, grey, black, and white:
  the neutrals, the accent, the states with their soft fills, the
  freshness states, `--highlight`, eight chart series, and the dark
  `chrome` bar that the staff UIs and the sign's header use. The face
  is Source Sans 3, bundled. The components use the older tokens widely
  (`--line` 249 times, `--muted` 234); no component yet uses the
  freshness, highlight, or series tokens. The dark values are written
  twice, once for `prefers-color-scheme` and once for
  `[data-theme="dark"]`, and `.chrome` repeats the dark state colors.
  Beside the colors:
  - type, space, row height, radius, target size, and motion have
    scales (`tokens.css`) and five profiles (`profiles.css`), but no
    component reads them yet. The components still use about 10 font
    sizes between 0.7rem and 1rem, 187 distinct `padding` values, and
    10 radii;
  - color: 105 hex literals in `.svelte` files (2026-12-02). Some are
    data, such as a route's color or a stop status's `STATUS_COLORS`.
    The rest are tokens not yet used: the maps' orange marks the
    picked item (`--highlight`), and their blue is a second meaning
    that collides with the blue accent.
- **The primitives are few.** `web/src/system/primitives/` holds
  Combobox, TaskFrame, Tablist, Toggle, HourWindowPicker,
  AttachmentThumbs, and `roving.ts`. There is no button, field, table,
  badge, or dialog primitive. `forms.css` (190 lines) styles controls
  outside the primitives, and 6 files import it.
- **The renderers are sorted, not merged.** `web/src/system/renderers/`
  holds 57 renderers, and 22 parts live in their UI's folder. Three
  pairs draw the same answer type: DirectionToggle and DirectionTabs
  (`DirectionGroup`), RiderBoard and StopArrivals (`StopBoard`), and
  RouteList and RouteStopSearch (`EntityRow`).
- **Freshness has no shared look.** Each component decides how a live,
  scheduled, stale, or unavailable answer looks, though a page never
  shows an old answer as current (`docs/architecture/README.md`).

## Scope, in order

1. **Tokens.** `tokens.css` gains scales for elevation and z-index.
   The dark values are written once. A route badge's fallback pair gets a
   token. The colors and the freshness tokens exist; the components
   move to them in step 3. A raw hex value stays only where it is
   data (a feed's route color, a status palette keyed by data).
2. **Profiles.** The profiles, their scales, and a screen's own
   profile are built (`docs/architecture/web.md`, "The UI system").
   Three axes of a profile are behavior, not tokens, and are left:
   - **attention:** a glance, a short task, or a long work session. It
     sets what stays put between visits (a selection, a draft) and how
     an error and an undo are shown.
   - **screens:** one window, or several windows on several monitors.
     It sets whether a shell can put a view in a window of its own.
     Planners and dispatchers work across several windows and
     monitors, so the staff profiles treat several windows as normal,
     not as an extra. For example, a dispatcher keeps the map on one
     monitor and Status and Dispatch on another, and a planner keeps a
     pattern's trips beside its map. The windows keep in step over
     `BroadcastChannel`.
   - **variants:** the primitive variants each profile allows (signage
     has no controls; workspace has the dense table and keyboard
     shortcuts). They come with step 3.
3. **Primitives.** Controls with no domain knowledge: button, field,
   combobox, toggle, tab list, table, badge, dialog, and the panel
   (`TaskFrame`). Each owns its styles and its accessibility
   (`roving.ts`, focus, reduced motion). `forms.css` folds into the
   primitives that it styles. The renderers and the UI parts move to
   tokens and primitives in this step, one UI at a time.
4. **One renderer for each answer type.** The three pairs above merge,
   so a UI that shows an answer type uses the one renderer for it.
5. **Docs.** `docs/CONVENTIONS.md` states the rules for using the
   tokens, the profiles, and the primitives.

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

- `tokens.css` defines elevation and z-index and writes the dark
  values once.
- Each profile's variants are defined once, and the staff profiles
  keep several windows in step.
- rg finds no font size, radius, or padding value in a `.svelte` file
  that is not a token, and no hex color other than data.
- Each UI that shows the same answer type uses the same renderer.
- `docs/CONVENTIONS.md` describes the tokens, the profiles, and the
  primitives, and `just check` passes.
