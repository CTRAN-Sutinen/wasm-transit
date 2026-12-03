<script lang="ts">
  /// Every gesture acts on one service type, a member of the selected group.
  /// The panel names what else runs with it, since those trips stay as they are (D-95).
  import Unavailable from "./Unavailable.svelte";
  import Combobox from "../primitives/Combobox.svelte";
  import Button from "../primitives/Button.svelte";
  import type { TimetableStop } from "../../types/TimetableStop";
  import type { TimetableTrip } from "../../types/TimetableTrip";
  import { clock, parseClock } from "./designFormat";

  let {
    framed,
    locked = "This is the base network. Fork it into a plan (Plans view) to change it.",
    members,
    editType,
    alsoIn,
    copies = [],
    onedittype,
    stops,
    allStops = [],
    selectedStop,
    trips,
    selectedTrip: pickedKey,
    window,
    onspan,
    onrunning,
    onretime,
    oninsertstop,
    onremovestop,
    onremovetrip,
  }: {
    framed: boolean;
    locked?: string;
    members: string[];
    editType: string;
    alsoIn: string[];
    copies?: string[];
    onedittype: (type: string) => void;
    stops: TimetableStop[];
    allStops?: { value: string; label: string; sub?: string }[];
    selectedStop: string;
    trips: TimetableTrip[];
    selectedTrip: string;
    window: { from: number; to: number } | null;
    onspan: (first: number | null, last: number | null) => void;
    onrunning: (from: number, to: number, delta: number) => void;
    onretime: (trip: string, toSecs: number) => void;
    oninsertstop: (stop: string, after: string) => void;
    onremovestop: (stop: string) => void;
    onremovetrip?: (trip: string) => void;
  } = $props();

  let first = $state("");
  let last = $state("");
  let bandFrom = $state("");
  let bandTo = $state("");
  let delta = $state(2);
  let tripTo = $state("");
  let newStop = $state("");

  $effect(() => {
    if (window) {
      bandFrom = `${window.from}:00`;
      bandTo = `${window.to}:00`;
    }
  });
  $effect(() => {
    tripTo = selectedTrip ? clock(selectedTrip.start_secs) : "";
  });
  const selectedTrip = $derived(
    trips.find((t) => `${t.trip}@${t.start_secs}` === pickedKey) ?? null,
  );
  const stopName = $derived(
    stops.find((s) => s.stop === selectedStop)?.name ?? "",
  );
  const firstNow = $derived(trips.length ? clock(trips[0].start_secs) : "");
  const lastNow = $derived(
    trips.length ? clock(trips[trips.length - 1].start_secs) : "",
  );
</script>

<section
  class="panel"
  aria-label="Change this direction"
  data-testid="gestures"
>
  <header>
    <h2>Change this direction</h2>
    {#if !framed}<span class="warn">{locked}</span>{/if}
  </header>
  <div class="scope" data-testid="gesture-scope">
    <label>
      Changes the trips of
      <select
        value={editType}
        onchange={(e) => onedittype((e.target as HTMLSelectElement).value)}
        aria-label="service type to change"
      >
        {#each members as m (m)}<option value={m}>{m}</option>{/each}
      </select>
    </label>
    {#if members.length > 1 || alsoIn.length > 0}
      <p class="warn" data-testid="sibling-warning">
        Only {editType}'s trips change.
        {#if members.length > 1}{" "}In this group it runs with {members
            .filter((m) => m !== editType)
            .join(", ")}, whose trips stay as they are.{/if}
        {#if alsoIn.length > 0}{" "}{editType} also runs in {alsoIn.length === 1
            ? "one other group"
            : `${alsoIn.length} other groups`}, which this change reaches too:{/if}
      </p>
      {#if alsoIn.length > 0}
        <ul class="also" data-testid="sibling-groups">
          {#each alsoIn as g (g)}<li>{g}</li>{/each}
        </ul>
      {/if}
    {/if}
    {#if copies.length > 0}
      <p class="muted" data-testid="copy-warning">
        {copies.join(", ")} {copies.length === 1 ? "carries" : "carry"} a copy of these trips. This change leaves {copies.length === 1 ? "it" : "them"} as {copies.length === 1 ? "it is" : "they are"}.
      </p>
    {/if}
  </div>
  <fieldset disabled={!framed}>
    <div class="forms">
      <div class="g">
        <Unavailable
          title="Frequency target"
          reason="A target headway with a tolerance, keeping every trip already inside it. What a target keeps of the trips there is undecided, and today's op snaps them to a rigid grid."
          blockers={["D-54", "D-3", "QAF-90"]}
        />
      </div>
      <form
        class="g"
        onsubmit={(e) => {
          e.preventDefault();
          onspan(parseClock(first), parseClock(last));
        }}
        data-testid="gesture-span"
      >
        <h3>Span</h3>
        <p class="muted" data-testid="span-now">
          {firstNow
            ? `Now ${firstNow} to ${lastNow}. Fill in only the end you want to move.`
            : "No trips run here yet."}
        </p>
        <label>
          First trip <input
            bind:value={first}
            placeholder={firstNow || "5:30"}
            aria-label="first trip"
          />
        </label>
        <label>
          Last trip <input
            bind:value={last}
            placeholder={lastNow || "23:00"}
            aria-label="last trip"
          />
        </label>
        <span class="act">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!parseClock(first) && !parseClock(last)}
          >
            Apply
          </Button>
        </span>
      </form>
      <form
        class="g"
        onsubmit={(e) => {
          e.preventDefault();
          const [a, b] = [parseClock(bandFrom), parseClock(bandTo)];
          if (a != null && b != null) onrunning(a, b, delta * 60);
        }}
        data-testid="gesture-running"
      >
        <h3>Running time</h3>
        <label>
          From <input
            bind:value={bandFrom}
            placeholder="e.g. 15:00"
            aria-label="band from"
          />
        </label>
        <label>
          Until <input
            bind:value={bandTo}
            placeholder="e.g. 18:00"
            aria-label="band until"
          />
        </label>
        <label>
          Change (min) <input
            type="number"
            bind:value={delta}
            aria-label="running time change"
          />
        </label>
        <p class="muted">
          Trips departing in the band run longer (or shorter), spread along each
          trip.{#if parseClock(bandFrom) == null || parseClock(bandTo) == null}{" "}Fill
            in the band (or set the hours at the top) to apply.{/if}
        </p>
        <span class="act">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={parseClock(bandFrom) == null ||
              parseClock(bandTo) == null ||
              !delta}
          >
            Apply
          </Button>
        </span>
      </form>
      <form
        class="g"
        onsubmit={(e) => {
          e.preventDefault();
          const to = parseClock(tripTo);
          if (selectedTrip && to != null) onretime(selectedTrip.trip, to);
        }}
        data-testid="gesture-trip"
      >
        <h3>One trip</h3>
        {#if selectedTrip}
          <p class="muted">
            Trip {selectedTrip.trip}, now {clock(selectedTrip.start_secs)}. It
            keeps its id, its running times, and its block.
          </p>
          <label>
            Leaves at <input bind:value={tripTo} aria-label="trip leaves at" />
          </label>
          <span class="act">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={parseClock(tripTo) == null}
            >
              Move
            </Button>
            {#if onremovetrip}
              <Button
                variant="quiet"
                size="sm"
                data-testid="remove-trip"
                onclick={() => onremovetrip(selectedTrip.trip)}
              >
                Remove trip
              </Button>
            {/if}
          </span>
          {#if onremovetrip}
            <p class="muted">Remove takes the trip out of its block too.</p>
          {/if}
        {:else}
          <p class="muted">
            Pick a line on the string-line — or drag it — to move that trip
            alone.
          </p>
        {/if}
      </form>
      <div class="g" data-testid="gesture-stops">
        <h3>Stops</h3>
        {#if selectedStop}
          <p class="picked" data-testid="picked-stop">
            {stopName} <span class="muted">{selectedStop}</span>
          </p>
          <span class="act">
            <Button
              variant="danger"
              size="sm"
              onclick={() => onremovestop(selectedStop)}
            >
              Drop it from the direction
            </Button>
          </span>
          <form
            onsubmit={(e) => {
              e.preventDefault();
              if (newStop.trim()) oninsertstop(newStop.trim(), selectedStop);
              newStop = "";
            }}
          >
            {#if allStops.length}
              <span class="muted">Insert a stop after it</span>
              <Combobox
                label="Stop to insert"
                bind:value={newStop}
                options={allStops}
                placeholder="Find a stop by name or id…"
              />
            {:else}
              <label>
                Insert stop id after it <input
                  bind:value={newStop}
                  aria-label="stop to insert"
                />
              </label>
            {/if}
            <span class="act">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!newStop.trim()}
              >
                Insert
              </Button>
            </span>
          </form>
        {:else}
          <p class="muted">
            Pick a stop first: click its name beside the string-line, or its
            column in the timetable. Then drop it, or insert a stop after it.
          </p>
        {/if}
      </div>
    </div>
  </fieldset>
</section>

<style>
  .panel {
    background: var(--surface);
    border: 1px solid var(--accent);
    border-radius: var(--radius-lg);
  }
  header {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  h3 {
    margin: 0;
    font-size: var(--type-sm);
  }
  .warn {
    color: var(--warn);
    font-size: var(--type-sm);
  }
  .scope {
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--line);
    font-size: var(--type-sm);
  }
  .scope p {
    margin: var(--space-2) 0 0;
  }
  .also {
    margin: var(--space-1) 0 0;
    padding-left: 1.2rem;
    color: var(--warn);
    font-size: var(--type-sm);
    columns: 2 18rem;
  }
  .picked {
    margin: 0;
    font-weight: 600;
  }
  .g:last-child {
    flex-basis: 18rem;
  }
  fieldset {
    border: 0;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .forms {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3);
  }
  .g {
    flex: 1 1 13rem;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-2) var(--space-3);
    font-size: var(--type-sm);
  }
  .g:first-child {
    border: 0;
    padding: 0;
  }
  label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
  }
  input {
    width: 5.5rem;
    font: inherit;
    padding: var(--space-1);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
  }
  .muted {
    color: var(--muted);
    margin: 0;
  }
  .act {
    align-self: flex-start;
  }
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
</style>
