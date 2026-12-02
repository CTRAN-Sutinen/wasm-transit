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

Measured 2026-12-02 with rg over `web/src`:

- **The tokens and the profiles are built and used.**
  `web/src/system/tokens.css` holds the colors on the agency's blue,
  grey, black, and white, the dark `chrome` bar, the scales (type,
  space, row, radius, target, motion), and the face, Source Sans 3.
  `profiles.css` sets the scales for five profiles. The components read
  them: 359 font sizes, 262 paddings, and 142 radii are tokens.
  - 17 font sizes, 44 paddings, and 22 radii are still raw. Most are
    below the scale (1px to 3px) or in px beside a map.
  - 88 hex literals remain in 16 files. Nearly all are MapLibre paint
    in the 7 map components, and the heat-map scale in FrequencyGrid
    and HubMatrix. The maps' orange marks the picked item and should
    read `--highlight`. Their blue collides with the blue accent.
  - The dark values are written twice, once for `prefers-color-scheme`
    and once for `[data-theme="dark"]`.
- **The primitives cover the common controls.** Button, CloseButton,
  Field, FieldRow, Chips, Choices, Table, Badge, Notice, FormSection,
  Dialog, Combobox, Tablist, HourWindowPicker, AttachmentThumbs, and
  TaskFrame, with `roving.ts`; `RouteBadge` draws a route's name on its
  feed color. Every UI uses them. Field puts its caption above the
  control, so a caption beside its control (GesturePanel's rows,
  ContextBar's chips, the inline date labels in PickList) stays a plain
  `<label>`, and a plain input outside a Field keeps its own height.
- **The renderers are sorted, not merged.** Three pairs draw the same
  answer type: DirectionToggle and DirectionTabs (`DirectionGroup`),
  RiderBoard and StopArrivals (`StopBoard`), and RouteList and
  RouteStopSearch (`EntityRow`).
- **Freshness has no shared look.** Each component decides how a live,
  scheduled, stale, or unavailable answer looks, though a page never
  shows an old answer as current (`docs/architecture/README.md`).

## Scope, in order

1. **Tokens.** `tokens.css` gains scales for elevation and z-index,
   and writes the dark values once. A map reads its paint from the
   tokens (`--highlight` for the picked item), and the heat maps read a
   sequential scale from the tokens. A raw hex value stays only where
   it is data (a feed's route color, a status palette keyed by data).
2. **Profiles.** Three axes of a profile are behavior, not tokens:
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
     shortcuts).
3. **Primitives.** Field takes an inline layout (caption beside the
   control), and every input, select, and textarea takes the same
   height and padding inside a Field or not. The plain labels above
   move to it.
4. **One renderer for each answer type.** The three pairs above merge,
   so a UI that shows an answer type uses the one renderer for it.
5. **Freshness.** One look for a live, a scheduled, a stale, and an
   unavailable answer, from the freshness tokens, used by every
   renderer that shows one.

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
  values once, and the maps read their paint from it.
- Each profile's variants are defined once, and the staff profiles
  keep several windows in step.
- rg finds no font size, radius, or padding value in a `.svelte` file
  that is not a token or a hairline (1px to 3px), and no hex color
  other than data.
- Each UI that shows the same answer type uses the same renderer.
- Freshness looks the same in every renderer.
- `just check` passes.
