<script lang="ts">
  import RouteStopSearch from "../../system/renderers/RouteStopSearch.svelte";
  import { timeText } from "../../system/renderers/disruptionsFormat";
  import { zonedParts, zonedUnix } from "../../clock";
  import type { AlertEntity } from "../../types/AlertEntity";
  import type { AlertFlag } from "../../types/AlertFlag";
  import type { AlertRefusal } from "../../types/AlertRefusal";
  import type { AlertSource } from "../../types/AlertSource";
  import type { AlertText } from "../../types/AlertText";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import type { DirectoryStop } from "../../types/cap_directory/DirectoryStop";
  import type { EntityRow } from "../../types/EntityRow";
  import type { ServiceAlert } from "../../types/ServiceAlert";
  import type { TemplateRow } from "../../types/TemplateRow";
  import type { Unfilled } from "../../types/Unfilled";
  import Button from "../../system/primitives/Button.svelte";
  import CloseButton from "../../system/primitives/CloseButton.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import FieldRow from "../../system/primitives/FieldRow.svelte";
  import Notice from "../../system/primitives/Notice.svelte";
  import Chips from "../../system/primitives/Chips.svelte";
  import Chip from "../../system/primitives/Chip.svelte";

  let {
    form,
    templates,
    routes,
    stops,
    stopRoutes,
    refusals,
    flags,
    zone,
    now,
    busy,
    error,
    query,
    found,
    oninput,
    onchange,
    ontemplate,
    onsave,
    oncancel,
    onstartsnow,
    onpreview,
  }: {
    form: {
      id: string;
      fresh: boolean;
      alert: ServiceAlert;
      template: string;
      unfilled: Unfilled[];
      startsNow: boolean;
    };
    templates: TemplateRow[];
    routes: DirectoryRoute[];
    stops: { stop_id: string; name: string }[];
    stopRoutes: Record<string, string[]>;
    refusals: AlertRefusal[];
    flags: AlertFlag[];
    zone: string | undefined;
    now: number;
    busy: boolean;
    error: string;
    query: string;
    found: { routes: EntityRow[]; stops: DirectoryStop[] } | null;
    oninput: (text: string) => void;
    onchange: (alert: ServiceAlert) => void;
    ontemplate: (id: string) => void;
    onsave: (publish: boolean) => void;
    oncancel: () => void;
    onstartsnow: (on: boolean) => void;
    onpreview: () => void;
  } = $props();

  const a = $derived(form.alert);
  const routeName = (id: string) =>
    routes.find((r) => r.route_id === id)?.name ?? id;
  const stopName = (id: string) =>
    stops.find((s) => s.stop_id === id)?.name ?? id;

  const EFFECTS: [ServiceAlert["effect"], string][] = [
    ["no_service", "No service"],
    ["reduced_service", "Reduced service"],
    ["significant_delays", "Delays"],
    ["detour", "Detour"],
    ["stop_moved", "Stop moved"],
    ["modified_service", "Service change"],
    ["additional_service", "Added service"],
    ["accessibility_issue", "Accessibility"],
    ["no_effect", "Notice"],
    ["other", "Other"],
    ["unknown", "Not set"],
  ];
  const CAUSES: [ServiceAlert["cause"], string][] = [
    ["construction", "Construction"],
    ["maintenance", "Maintenance"],
    ["police_activity", "Police activity"],
    ["accident", "Accident"],
    ["weather", "Weather"],
    ["technical_problem", "Technical problem"],
    ["medical_emergency", "Medical emergency"],
    ["special_event", "Special event"],
    ["demonstration", "Demonstration"],
    ["holiday", "Holiday"],
    ["strike", "Strike"],
    ["other", "Other"],
    ["unknown", "Not set"],
  ];
  const SEVERITIES: [ServiceAlert["severity"], string][] = [
    ["info", "Info"],
    ["warning", "Warning"],
    ["severe", "Severe"],
    ["unknown", "Not set"],
  ];

  const set = (patch: Partial<ServiceAlert>) => onchange({ ...a, ...patch });

  function entityText(e: AlertEntity): string {
    const route = e.route ? `Route ${routeName(e.route)}` : "";
    if (e.trip)
      return `${route ? `${route} · ` : ""}${e.start_secs != null ? `${timeText(e.start_secs)} trip` : `Trip ${e.trip}`}${e.date ? `, ${e.date}` : ""}`;
    if (e.stop)
      return route ? `${route} at ${stopName(e.stop)}` : stopName(e.stop);
    if (e.direction) return `${route}, ${e.direction}`;
    if (route) return route;
    if (e.route_type != null) return `Route type ${e.route_type}`;
    return "Whole agency";
  }
  const addEntity = (e: AlertEntity) => set({ informed: [...a.informed, e] });
  const dropEntity = (i: number) =>
    set({ informed: a.informed.filter((_, j) => j !== i) });

  // GTFS-rt joins one entity's fields with AND, so a stop with a route is that
  // route at that stop only. A stop alone is every route that stops there.
  const atStop = (e: AlertEntity) =>
    !!e.stop && !e.trip && !e.direction && e.route_type == null;
  const atStops = $derived([
    ...new Set(a.informed.filter(atStop).map((e) => e.stop!)),
  ]);
  const everyAt = (stop: string) =>
    a.informed.some((e) => atStop(e) && e.stop === stop && !e.route);
  const routesAt = (stop: string) =>
    a.informed
      .filter((e) => atStop(e) && e.stop === stop && e.route)
      .map((e) => e.route!);
  const others = (stop: string) =>
    a.informed.filter((e) => !(atStop(e) && e.stop === stop));
  function setEvery(stop: string) {
    set({ informed: [...others(stop), { stop }] });
  }
  function toggleRoute(stop: string, route: string) {
    const held = routesAt(stop);
    const next = held.includes(route)
      ? held.filter((r) => r !== route)
      : [...held, route];
    set({
      informed: [
        ...others(stop),
        ...(next.length ? next.map((r) => ({ stop, route: r })) : [{ stop }]),
      ],
    });
  }

  const period = $derived(a.communication?.[0] ?? { start: null, end: null });
  const startParts = $derived(
    period.start != null ? zonedParts(period.start, zone) : null,
  );
  const endParts = $derived(
    period.end != null ? zonedParts(period.end, zone) : null,
  );
  function setPeriod(start: number | null, end: number | null) {
    set({
      communication: [{ start, end }, ...(a.communication ?? []).slice(1)],
    });
  }

  const langs = $derived([
    ...new Set(
      [...a.header, ...(a.description ?? [])].map((t) => t.lang ?? ""),
    ),
  ]);
  let lang = $state("");
  let newLang = $state("");
  const textIn = (texts: AlertText[] | undefined, l: string) =>
    texts?.find((t) => (t.lang ?? "") === l)?.text ?? "";
  function setText(
    field: "header" | "description" | "url",
    l: string,
    text: string,
  ) {
    const texts = (a[field] ?? []).filter((t) => (t.lang ?? "") !== l);
    const next =
      text || field === "header"
        ? [...texts, l ? { lang: l, text } : { text }]
        : texts;
    set({
      [field]: next.sort((x, y) => (x.lang ?? "").localeCompare(y.lang ?? "")),
    } as Partial<ServiceAlert>);
  }
  function addLang() {
    const l = newLang.trim().toLowerCase();
    if (!l || langs.includes(l)) return;
    setText("header", l, "");
    lang = l;
    newLang = "";
  }

  function sourceText(s: AlertSource): string {
    if (s.kind === "trip")
      return `Trip ${s.trip} at ${timeText(s.start_secs)}, cancelled (CAD feed)`;
    if (s.kind === "edit") return `Record ${s.id} (Dispatch)`;
    return `Stop ${stopName(s.stop)} closed`;
  }

  function refusalText(r: AlertRefusal): string {
    switch (r.problem.kind) {
      case "no_id":
        return "No id";
      case "no_entity":
        return "Add where it applies";
      case "no_header":
        return "Add a header";
      case "end_before_start":
        return "Ends before it starts";
      case "impact_outside_communication":
        return "Service window is outside when riders are told";
      case "direction_without_route":
        return "A direction needs its route";
      case "instance_without_trip":
        return "A trip time needs its trip";
      case "bad_date":
        return `Not a date: ${r.problem.date}`;
      case "repeated_language":
        return `Two ${r.problem.field} texts in ${r.problem.lang ?? "the default language"}`;
    }
  }
  function flagText(f: AlertFlag): string {
    const n = f.notice;
    switch (n.kind) {
      case "unknown_route":
        return `Route ${n.route} is not in the schedule`;
      case "unknown_direction":
        return `Route ${n.route} has no direction ${n.direction}`;
      case "unknown_stop":
        return `Stop ${n.stop} is not in the schedule`;
      case "unknown_trip":
        return `Trip ${n.trip} is not in the schedule`;
      case "missing_translation":
        return `No ${n.lang} ${n.field}`;
    }
  }
</script>

<section class="editor" data-testid="alert-editor">
  <header class="top">
    <div class="back">
      <Button variant="link" onclick={oncancel}>‹ Alerts</Button>
    </div>
    <h2>{form.fresh ? "New alert" : "Edit alert"}</h2>
    <span class="sub">{a.status === "published" ? "Published" : "Draft"}</span>
  </header>

  <Field label="Template">
    <select
      value={form.template}
      onchange={(e) =>
        e.currentTarget.value && ontemplate(e.currentTarget.value)}
      data-testid="template"
    >
      <option value="">No template</option>
      {#each templates as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
    </select>
  </Field>

  <FieldRow>
    <Field label="Effect">
      <select
        value={a.effect}
        onchange={(e) =>
          set({ effect: e.currentTarget.value as ServiceAlert["effect"] })}
        data-testid="effect"
      >
        {#each EFFECTS as [v, l] (v)}<option value={v}>{l}</option>{/each}
      </select>
    </Field>
    <Field label="Cause">
      <select
        value={a.cause}
        onchange={(e) =>
          set({ cause: e.currentTarget.value as ServiceAlert["cause"] })}
      >
        {#each CAUSES as [v, l] (v)}<option value={v}>{l}</option>{/each}
      </select>
    </Field>
    <Field label="Severity">
      <select
        value={a.severity}
        onchange={(e) =>
          set({ severity: e.currentTarget.value as ServiceAlert["severity"] })}
      >
        {#each SEVERITIES as [v, l] (v)}<option value={v}>{l}</option>{/each}
      </select>
    </Field>
  </FieldRow>

  <fieldset>
    <legend>Applies to</legend>
    <ul class="scopes" data-testid="applies-to">
      {#each a.informed as e, i (i)}
        <li>
          <span>{entityText(e)}</span><CloseButton
            label="Remove"
            onclick={() => dropEntity(i)}
          />
        </li>
      {/each}
    </ul>
    {#each atStops as stop (stop)}
      {#if stopRoutes[stop]?.length}
        <div class="at" data-testid="stop-routes">
          <span class="lbl">Routes at {stopName(stop)}</span>
          <Chips>
            <Chip pressed={everyAt(stop)} onclick={() => setEvery(stop)}>
              Every route
            </Chip>
            {#each stopRoutes[stop] as r (r)}
              <Chip
                pressed={routesAt(stop).includes(r)}
                onclick={() => toggleRoute(stop, r)}
              >
                {routeName(r)}
              </Chip>
            {/each}
          </Chips>
        </div>
      {/if}
    {/each}
    <div class="add">
      <RouteStopSearch
        {query}
        {found}
        pick={null}
        {oninput}
        onpick={(p) =>
          p &&
          (addEntity(p.kind === "route" ? { route: p.id } : { stop: p.id }),
          oninput(""))}
      />
      <Button onclick={() => addEntity({})}>Whole agency</Button>
    </div>
  </fieldset>

  <fieldset>
    <legend>When</legend>
    <div class="when">
      <span class="lbl">Starts</span>
      <input
        type="date"
        aria-label="Start date"
        value={form.startsNow ? "" : (startParts?.date ?? "")}
        disabled={form.startsNow}
        onchange={(e) =>
          setPeriod(
            zonedUnix(e.currentTarget.value, startParts?.time ?? "00:00", zone),
            period.end,
          )}
      />
      <input
        type="time"
        aria-label="Start time"
        value={form.startsNow ? "" : (startParts?.time ?? "")}
        disabled={form.startsNow}
        onchange={(e) =>
          setPeriod(
            zonedUnix(
              startParts?.date ?? zonedParts(now, zone).date,
              e.currentTarget.value,
              zone,
            ),
            period.end,
          )}
      />
      <label class="check">
        <input
          type="checkbox"
          checked={form.startsNow}
          onchange={(e) => onstartsnow(e.currentTarget.checked)}
          data-testid="starts-now"
        /> Starts now
      </label>
      <span class="lbl">Ends</span>
      <input
        type="date"
        aria-label="End date"
        value={endParts?.date ?? ""}
        disabled={period.end == null}
        onchange={(e) =>
          setPeriod(
            period.start,
            zonedUnix(e.currentTarget.value, endParts?.time ?? "23:59", zone),
          )}
      />
      <input
        type="time"
        aria-label="End time"
        value={endParts?.time ?? ""}
        disabled={period.end == null}
        onchange={(e) =>
          setPeriod(
            period.start,
            zonedUnix(
              endParts?.date ?? zonedParts(now, zone).date,
              e.currentTarget.value,
              zone,
            ),
          )}
      />
      <label class="check">
        <input
          type="checkbox"
          checked={period.end == null}
          onchange={(e) =>
            setPeriod(
              period.start,
              e.currentTarget.checked
                ? null
                : (form.startsNow ? now : (period.start ?? now)) + 3600,
            )}
          data-testid="unknown-end"
        /> Unknown end
      </label>
    </div>
  </fieldset>

  <fieldset>
    <legend>Text</legend>
    <div class="langs" role="tablist">
      {#each langs as l (l)}
        <button
          type="button"
          role="tab"
          class:on={lang === l}
          aria-selected={lang === l}
          onclick={() => (lang = l)}
        >
          {l ? l : "English"}
        </button>
      {/each}
      <input
        class="lang"
        placeholder="Language"
        aria-label="Add a language"
        bind:value={newLang}
        onkeydown={(e) => e.key === "Enter" && addLang()}
      />
      <Button onclick={addLang}>Add</Button>
    </div>
    <Field label="Header">
      <input
        value={textIn(a.header, lang)}
        oninput={(e) => setText("header", lang, e.currentTarget.value)}
        data-testid="header"
      />
    </Field>
    <Field label="Description">
      <textarea
        rows="4"
        value={textIn(a.description, lang)}
        oninput={(e) => setText("description", lang, e.currentTarget.value)}
      ></textarea>
    </Field>
    {#if form.unfilled.some((u) => (u.lang ?? "") === lang)}
      <p class="warn">
        Unfilled: {form.unfilled
          .filter((u) => (u.lang ?? "") === lang)
          .map((u) => `{${u.blank}}`)
          .join(", ")}
      </p>
    {/if}
    <Field label="Link">
      <input
        type="url"
        value={textIn(a.url, lang)}
        oninput={(e) => setText("url", lang, e.currentTarget.value)}
      />
    </Field>
  </fieldset>

  {#if a.explains?.length}
    <fieldset>
      <legend>Explains</legend>
      <ul class="scopes">
        {#each a.explains as s, i (i)}
          <li>
            <span>{sourceText(s)}</span><CloseButton
              label="Remove"
              onclick={() =>
                set({ explains: a.explains?.filter((_, j) => j !== i) })}
            />
          </li>
        {/each}
      </ul>
    </fieldset>
  {/if}

  {#if refusals.length || flags.length || error}
    <Notice tone={refusals.length || error ? "bad" : "neutral"}>
      <ul class="problems" data-testid="alert-problems">
        {#if error}<li class="bad">{error}</li>{/if}
        {#each refusals as r, i (i)}<li class="bad">{refusalText(r)}</li>{/each}
        {#each flags as f, i (i)}<li class="warn">{flagText(f)}</li>{/each}
      </ul>
    </Notice>
  {/if}

  <div class="save">
    <span class="left">
      <Button variant="quiet" onclick={onpreview} data-testid="open-preview">
        Preview
      </Button>
    </span>
    <Button onclick={oncancel}>Cancel</Button>
    <Button
      disabled={busy}
      onclick={() => onsave(false)}
      data-testid="save-draft"
    >
      Save draft
    </Button>
    <Button
      variant="primary"
      disabled={busy || refusals.length > 0}
      onclick={() => onsave(true)}
      data-testid="publish"
    >
      Publish
    </Button>
  </div>
</section>

<style>
  .editor {
    display: grid;
    gap: var(--space-3);
  }
  .top {
    display: grid;
    gap: var(--space-1);
  }
  .back {
    justify-self: start;
  }
  h2 {
    font-size: var(--type-lg);
    margin: 0;
  }
  .sub {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .lbl,
  legend {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  select,
  input,
  textarea {
    font: inherit;
    padding: var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    min-width: 0;
  }
  fieldset {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-2) var(--space-3) var(--space-3);
    margin: 0;
    display: grid;
    gap: var(--space-2);
  }
  .scopes {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-1);
  }
  .scopes li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-md);
    background: var(--hover);
    font-size: var(--type-md);
  }
  .add {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-2);
  }
  .when {
    display: grid;
    grid-template-columns: auto 1fr 1fr auto;
    gap: var(--space-2);
    align-items: center;
  }
  .check {
    display: flex;
    gap: var(--space-1);
    align-items: center;
    font-size: var(--type-sm);
    white-space: nowrap;
  }
  .langs {
    display: flex;
    gap: var(--space-1);
    align-items: center;
    flex-wrap: wrap;
  }
  .langs button {
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--type-md);
    cursor: pointer;
  }
  .langs button.on {
    background: var(--accent-soft);
    font-weight: 600;
  }
  .lang {
    width: 6rem;
  }
  .problems {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-1);
    font-size: var(--type-md);
  }
  .bad {
    color: var(--bad);
  }
  .warn {
    color: var(--warn);
    margin: 0;
    font-size: var(--type-sm);
  }
  .left {
    margin-right: auto;
  }
  .save {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    position: sticky;
    bottom: 0;
    background: var(--surface);
    padding: var(--space-2) 0;
    border-top: 1px solid var(--line);
  }
  .at {
    display: grid;
    gap: var(--space-1);
    margin: var(--space-2) 0;
  }
</style>
