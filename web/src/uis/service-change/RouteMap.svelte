<script lang="ts">
  import { onMount } from "svelte";
  import * as maplibregl from "maplibre-gl";
  import { pickStyle } from "../../basemap";
  import { lineFeature, type LineFeature } from "../../mapview";
  import type { DirectionMap } from "../../types/DirectionMap";
  import type { Coord } from "../../types/Coord";
  import type { StreetUse } from "../../types/StreetUse";
  import type { Waypoint } from "./host.svelte";
  import Button from "../../system/primitives/Button.svelte";

  // `scope` is "" for every pattern of the direction, else one pattern's
  // id. A stop gesture acts on the scope.
  let {
    map: dm,
    editable,
    busy,
    onserve,
    onwithdraw,
    onopenstop,
    tracing,
    traceLeg,
    ondraw,
  }: {
    map: DirectionMap;
    editable: boolean;
    busy: boolean;
    onserve: (stop: string, pattern: string | null) => void;
    onwithdraw: (stop: string, pattern: string | null, index: number) => void;
    onopenstop: (stop: string) => void;
    /// Whether the published streets are held, so a line follows them.
    tracing: boolean;
    traceLeg: (
      from: Waypoint | null,
      at: Coord,
    ) => Promise<{ to: Waypoint; points: Coord[]; toConfirm: StreetUse[]; streeted: boolean }>;
    /// Answers the patterns the redraw moved, or null when it was refused.
    ondraw: (pattern: string, points: Coord[], redraw: "one" | "all") => Promise<string[] | null>;
  } = $props();

  // A line being drawn: its waypoints and the legs between them.
  let drawing = $state(false);
  let waypoints = $state<Waypoint[]>([]);
  let legs = $state<{ points: Coord[]; toConfirm: StreetUse[]; streeted: boolean }[]>([]);
  let redraw = $state<"one" | "all">("one");
  let confirmed = $state(false);
    let lastRedraw = $state<{ pattern: string; was: number; moved: string[] } | null>(null);

  let container: HTMLDivElement;
  let map: maplibregl.Map | null = null;
  let loaded = $state(false);
  let framedFor = "";
  let scope = $state("");
  let open = $state("");

  const shown = $derived(
    scope ? dm.patterns.filter((p) => p.pattern === scope) : dm.patterns,
  );
  const served = $derived.by(() => {
    const out = new Map<
      string,
      { name: string; lat: number; lon: number; on: string[] }
    >();
    for (const p of shown)
      for (const s of p.stops) {
        const row = out.get(s.stop) ?? { ...s, on: [] };
        row.on.push(p.pattern);
        out.set(s.stop, row);
      }
    return out;
  });
  const nearby = $derived(
    dm.nearby
      .map((n) => ({
        ...n,
        on: n.patterns.filter((p) => !scope || p === scope),
      }))
      .filter((n) => n.on.length && !served.has(n.stop)),
  );
  const openServed = $derived(served.get(open));
  const openNear = $derived(nearby.find((n) => n.stop === open));
  const patternName = (id: string) =>
    dm.patterns.find((p) => p.pattern === id)?.name || id;
  const km = (m: number) => `${(m / 1000).toFixed(2)} km`;

  // The pattern a redraw acts on: the one in scope, or the direction's only one.
  const target = $derived(scope || (dm.patterns.length === 1 ? dm.patterns[0].pattern : ""));
  const draft = $derived(legs.flatMap((l) => l.points));
  const toConfirm = $derived.by(() => {
    const seen = new Map<string, StreetUse>();
    for (const l of legs)
      for (const u of l.toConfirm) seen.set(`${u.class}|${u.name ?? ""}`, u);
    return [...seen.values()];
  });
  const freehand = $derived(legs.some((l, i) => i > 0 && !l.streeted));
  const far = $derived(
    shown.flatMap((p) => p.far.map((f) => ({ ...f, pattern: p.pattern }))),
  );
  const redrawn = $derived(
    lastRedraw && dm.patterns.find((p) => p.pattern === lastRedraw!.pattern),
  );

  function startDrawing(): void {
    drawing = true;
    waypoints = [];
    legs = [];
    confirmed = false;
    open = "";
  }

  // Clicks queue: each leg is traced from the waypoint before it, so a
  // click made while a leg is tracing waits its turn rather than being lost.
  let queue: Promise<void> = Promise.resolve();
  let queued = $state(0);

  function addWaypoint(at: Coord): void {
    queued += 1;
    queue = queue.then(async () => {
      try {
        if (!drawing) return;
        const leg = await traceLeg(waypoints.at(-1) ?? null, at);
        if (!drawing) return;
        waypoints = [...waypoints, leg.to];
        legs = [...legs, { points: leg.points, toConfirm: leg.toConfirm, streeted: leg.streeted }];
        if (leg.toConfirm.length) confirmed = false;
      } finally {
        queued -= 1;
      }
    });
  }

  function undoWaypoint(): void {
    waypoints = waypoints.slice(0, -1);
    legs = legs.slice(0, -1);
  }

  async function save(): Promise<void> {
    const was = dm.patterns.find((p) => p.pattern === target)?.length_m ?? 0;
    const moved = await ondraw(target, draft, redraw);
    if (moved) {
      lastRedraw = { pattern: target, was, moved };
      drawing = false;
      waypoints = [];
      legs = [];
    }
  }

  $effect(() => {
    // A stop that left the scope closes.
    if (open && !openServed && !openNear) open = "";
  });

  function points(
    rows: { stop: string; name: string; lat: number; lon: number }[],
  ) {
    return {
      type: "FeatureCollection",
      features: rows.map((s) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [s.lon, s.lat] },
        properties: { stop_id: s.stop, name: s.name },
      })),
    };
  }

  onMount(() => {
    let gone = false;
    (async () => {
      const { style, initialView } = await pickStyle();
      if (gone) return;
      map = new maplibregl.Map({
        container,
        style,
        center: initialView.center,
        zoom: initialView.zoom,
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
      map.on("load", () => {
        const empty = { type: "FeatureCollection", features: [] } as any;
        for (const id of ["lines", "served", "nearby", "draft"])
          map!.addSource(id, { type: "geojson", data: empty });
        map!.addLayer({
          id: "lines",
          type: "line",
          source: "lines",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-width": 4, "line-color": "#2563eb", "line-opacity": 0.7 },
        });
        map!.addLayer({
          id: "draft",
          type: "line",
          source: "draft",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-width": 4, "line-color": "#ea580c", "line-dasharray": [2, 1] },
        });
        map!.on("click", (e) => {
          if (drawing) void addWaypoint({ lat: e.lngLat.lat, lon: e.lngLat.lng });
        });
        map!.addLayer({
          id: "nearby",
          type: "circle",
          source: "nearby",
          paint: {
            "circle-radius": 5,
            "circle-color": "#fff",
            "circle-opacity": 0.6,
            "circle-stroke-color": "#94a3b8",
            "circle-stroke-width": 1.5,
            "circle-stroke-opacity": 0.8,
          },
        });
        map!.addLayer({
          id: "served",
          type: "circle",
          source: "served",
          paint: {
            "circle-radius": 6,
            "circle-color": "#fff",
            "circle-stroke-color": "#1e3a8a",
            "circle-stroke-width": 2.5,
          },
        });
        map!.addLayer({
          id: "open",
          type: "circle",
          source: "served",
          filter: ["==", ["get", "stop_id"], ""],
          paint: {
            "circle-radius": 9,
            "circle-color": "#ea580c",
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 2.5,
          },
        });
        map!.addLayer({
          id: "open-near",
          type: "circle",
          source: "nearby",
          filter: ["==", ["get", "stop_id"], ""],
          paint: {
            "circle-radius": 9,
            "circle-color": "#ea580c",
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 2.5,
          },
        });
        for (const layer of ["served", "nearby"]) {
          map!.on("click", layer, (e) => {
            const id = e.features?.[0]?.properties?.stop_id;
            if (id && !drawing) open = String(id);
          });
          map!.on("mouseenter", layer, () => (map!.getCanvas().style.cursor = "pointer"));
          map!.on("mouseleave", layer, () => (map!.getCanvas().style.cursor = ""));
        }
        window.__routeMap = map;
        loaded = true;
      });
    })();
    return () => {
      gone = true;
      map?.remove();
    };
  });

  $effect(() => {
    if (!loaded || !map) return;
    const features: LineFeature[] = [];
    for (const p of shown) {
      const f = lineFeature(p.line, { pattern: p.pattern });
      if (f) features.push(f);
    }
    (map.getSource("lines") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features,
    } as any);
    (map.getSource("served") as maplibregl.GeoJSONSource).setData(
      points([...served.entries()].map(([stop, s]) => ({ stop, ...s }))) as any,
    );
    (map.getSource("nearby") as maplibregl.GeoJSONSource).setData(
      points(nearby) as any,
    );
    const key = dm.patterns.map((p) => p.pattern).join("|");
    const all = dm.patterns.flatMap((p) => p.line);
    if (framedFor === key || all.length === 0) return;
    const first: [number, number] = [all[0].lon, all[0].lat];
    const bounds = all.reduce(
      (b, c) => b.extend([c.lon, c.lat]),
      new maplibregl.LngLatBounds(first, first),
    );
    map.fitBounds(bounds, { padding: 40, duration: 0 });
    framedFor = key;
  });

  $effect(() => {
    if (!loaded || !map) return;
    const f = lineFeature(draft, { draft: 1 });
    (map.getSource("draft") as maplibregl.GeoJSONSource).setData({
      type: "FeatureCollection",
      features: f ? [f] : [],
    } as any);
    map.getCanvas().style.cursor = drawing ? "crosshair" : "";
  });

  $effect(() => {
    if (!loaded || !map) return;
    map.setFilter("open", ["==", ["get", "stop_id"], open]);
    map.setFilter("open-near", ["==", ["get", "stop_id"], open]);
  });

  function withdraw(stop: string): void {
    if (!scope) return onwithdraw(stop, null, -1);
    const index = shown[0]?.stops.findIndex((s) => s.stop === stop) ?? -1;
    if (index >= 0) onwithdraw(stop, scope, index);
  }
</script>

<section class="route-map" data-testid="route-map">
  <div class="head">
    <h3>The direction on the map</h3>
    {#if dm.patterns.length > 1}
      <label>
        <span>Patterns</span>
        <select bind:value={scope} data-testid="route-map-scope">
          <option value="">Every pattern ({dm.patterns.length})</option>
          {#each dm.patterns as p (p.pattern)}
            <option value={p.pattern}>{p.name || p.pattern}</option>
          {/each}
        </select>
      </label>
    {/if}
  </div>
  <div class="body">
    <div class="canvas-wrap">
      <div class="canvas" bind:this={container}></div>
      <div class="legend">
        <span><i class="dot served"></i>served</span>
        <span><i class="dot near"></i>nearby, could be served</span>
      </div>
    </div>
    <div class="panel">
      {#if editable && !drawing}
        <div class="row">
          <Button
            disabled={busy || !target}
            onclick={startDrawing}
            data-testid="route-map-redraw"
          >
            Redraw the line
          </Button>
        </div>
        {#if !target}
          <p class="muted">Choose one pattern to redraw its line.</p>
        {/if}
      {/if}
      {#if redrawn}
        <p class="muted" data-testid="route-map-length">
          The line of {patternName(redrawn.pattern)} was {km(lastRedraw!.was)};
          it is now {km(redrawn.length_m)}. Running times did not change: adjust
          them under the timetable's gestures.
        </p>
        <p class="muted" data-testid="route-map-moved">
          The new line moved {lastRedraw!.moved.map(patternName).join(", ")}.
        </p>
      {/if}
      {#if drawing}
        <div class="open" data-testid="route-map-drawing">
          <strong>Redrawing {patternName(target)}</strong>
          <p class="muted">
            {tracing
              ? "Click the map to add each point; the line follows the streets between them."
              : "This deployment publishes no streets: the line is drawn freehand between the points you click."}
          </p>
          <p class="muted">
            {waypoints.length} {waypoints.length === 1 ? "point" : "points"}{queued ? `, tracing ${queued}…` : ""}.
            {#if freehand}Freehand where the streets do not join.{/if}
          </p>
          {#if toConfirm.length}
            <div data-testid="route-map-confirm">
              <p>Streets to confirm a bus can run:</p>
              <ul>
                {#each toConfirm as u (`${u.class}|${u.name ?? ""}`)}
                  <li>{u.name ?? "Unnamed"} ({u.class.replace(/_/g, " ")})</li>
                {/each}
              </ul>
              <label class="check">
                <input type="checkbox" bind:checked={confirmed} />
                A bus can run these streets
              </label>
            </div>
          {/if}
          <fieldset class="redraw">
            <legend>The new line is for</legend>
            <label><input type="radio" bind:group={redraw} value="one" /> {patternName(target)} only</label>
            <label><input type="radio" bind:group={redraw} value="all" /> every pattern on its line</label>
          </fieldset>
          <div class="row">
            <Button
              disabled={busy || queued > 0 || waypoints.length < 2 || (toConfirm.length > 0 && !confirmed)}
              onclick={save}
            >
              Save the line
            </Button>
            <Button disabled={!waypoints.length || queued > 0} onclick={undoWaypoint}>Undo the last point</Button>
            <Button variant="link" onclick={() => (drawing = false)}>Cancel</Button>
          </div>
        </div>
      {/if}
      {#if far.length && !drawing}
        <div class="far" data-testid="route-map-far">
          <h4>Far from the line</h4>
          <ul>
            {#each far as f (`${f.pattern}#${f.index}`)}
              <li>
                <span>{served.get(f.stop)?.name ?? f.stop}, {f.off_m} m off {patternName(f.pattern)}</span>
                <span class="row">
                  {#if editable}
                    <Button
                      size="sm"
                      disabled={busy}
                      onclick={() => onwithdraw(f.stop, f.pattern, f.index)}
                    >
                      Stop serving it
                    </Button>
                  {/if}
                  <Button size="sm" variant="link" onclick={() => onopenstop(f.stop)}>
                    Open on the Stops stage
                  </Button>
                </span>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if drawing}
        <!-- Stops are not opened while a line is drawn. -->
      {:else if openServed}
        <div class="open" data-testid="route-map-open">
          <strong>{openServed.name}</strong>
          <p class="muted">
            Served by {openServed.on.map(patternName).join(", ")}.
          </p>
          <div class="row">
            {#if editable}
              <Button disabled={busy} onclick={() => withdraw(open)}>
                {scope ? "Stop serving it on this pattern" : "Stop serving it"}
              </Button>
            {/if}
            <Button variant="link" onclick={() => onopenstop(open)}>
              Open on the Stops stage
            </Button>
          </div>
        </div>
      {:else if openNear}
        <div class="open" data-testid="route-map-open">
          <strong>{openNear.name}</strong>
          <p class="muted">
            Near the line of {openNear.on.map(patternName).join(", ")}.
          </p>
          <div class="row">
            {#if editable}
              <Button
                disabled={busy}
                onclick={() => onserve(open, scope || null)}
              >
                {scope ? "Serve it on this pattern" : "Serve it"}
              </Button>
            {/if}
            <Button variant="link" onclick={() => onopenstop(open)}>
              Open on the Stops stage
            </Button>
          </div>
        </div>
      {:else}
        <p class="muted">
          Open a stop on the map or in the list. A nearby stop can be served
          where it falls along the line; a served stop can stop being served.
        </p>
      {/if}
      <h4>Nearby stops ({nearby.length})</h4>
      <ul class="near" data-testid="route-map-nearby">
        {#each nearby as n (n.stop)}
          <li>
            <Button variant="link" onclick={() => (open = n.stop)}>
              {n.name || n.stop}
            </Button>
          </li>
        {:else}
          <li class="muted">No stop near this line that it does not serve.</li>
        {/each}
      </ul>
    </div>
  </div>
</section>

<style>
  .route-map {
    margin-top: var(--space-3);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    align-items: baseline;
    justify-content: space-between;
  }
  h3 {
    margin: 0;
    font-size: var(--type-md);
  }
  h4 {
    margin: var(--space-3) 0 var(--space-1);
    font-size: var(--type-sm);
  }
  label {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
    font-size: var(--type-sm);
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
    gap: var(--space-3);
    margin-top: var(--space-2);
  }
  @media (max-width: 720px) {
    .body {
      grid-template-columns: 1fr;
    }
  }
  .canvas-wrap {
    position: relative;
    min-height: 320px;
  }
  .canvas {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .legend {
    position: absolute;
    left: 10px;
    bottom: 10px;
    display: flex;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-md);
    background: var(--surface);
    font-size: var(--type-sm);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.2);
  }
  .dot {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    margin-right: var(--space-1);
    vertical-align: middle;
    background: #fff;
  }
  .dot.served {
    border: 2px solid #1e3a8a;
  }
  .dot.near {
    border: 1.5px solid #94a3b8;
    opacity: 0.7;
  }
  .open p {
    margin: var(--space-1) 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .far ul {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: var(--space-2);
  }
  .far li {
    display: grid;
    gap: var(--space-1);
  }
  .redraw {
    border: 0;
    padding: 0;
    margin: var(--space-2) 0;
    display: grid;
    gap: var(--space-1);
  }
  .check {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  .near {
    list-style: none;
    padding: 0;
    margin: 0;
    max-height: 220px;
    overflow-y: auto;
  }
</style>
