<script lang="ts">
  import { openText, timeText, whenText } from "./disruptionsFormat";
  import type { AlertGap } from "../../types/AlertGap";
  import type { AlertSource } from "../../types/AlertSource";
  import type { AlertList } from "../../types/AlertList";
  import type { AlertRow } from "../../types/AlertRow";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import type { ServiceAlert } from "../../types/ServiceAlert";
  import Tablist from "../primitives/Tablist.svelte";
  import Button from "../primitives/Button.svelte";

  let {
    gaps,
    list,
    routes,
    zone,
    busy,
    gapsOff,
    onstart,
    onedit,
    onend,
  }: {
    gaps: AlertGap[];
    list: AlertList | null;
    routes: DirectoryRoute[];
    zone: string | undefined;
    busy: boolean;
    gapsOff: string;
    onstart: (source: AlertSource | null) => void;
    onedit: (id: string, alert: ServiceAlert) => void;
    onend: (id: string) => void;
  } = $props();

  type Tab = "in_force" | "upcoming" | "ended" | "drafts";
  const TABS: { id: Tab; label: string }[] = [
    { id: "in_force", label: "In force" },
    { id: "upcoming", label: "Upcoming" },
    { id: "drafts", label: "Drafts" },
    { id: "ended", label: "Ended" },
  ];
  let tab = $state<Tab>("in_force");
  const rows = $derived<AlertRow[]>(list ? list[tab] : []);
  const name = (id: string | undefined) =>
    id ? (routes.find((r) => r.route_id === id)?.name ?? id) : "";

  const EFFECT: Record<string, string> = {
    no_service: "No service",
    reduced_service: "Reduced service",
    significant_delays: "Delays",
    detour: "Detour",
    additional_service: "Added service",
    modified_service: "Service change",
    stop_moved: "Stop moved",
    no_effect: "Notice",
    accessibility_issue: "Accessibility",
    other: "Other",
    unknown: "Alert",
  };

  function gapTitle(g: AlertGap): string {
    if (g.source.kind === "stop")
      return `Stop ${g.stops?.[0] ?? g.source.stop} closed`;
    const route = name(g.informed.find((e) => e.route)?.route);
    if (g.trip)
      return `${route} · ${g.start_secs != null ? timeText(g.start_secs) : "Every"} trip cancelled`;
    return `${route} detour · ${g.stops?.length ?? 0} stops not served`;
  }

  function period(a: ServiceAlert): string {
    const p = a.communication?.[0];
    if (!p) return "No period";
    return `${p.start == null ? "Now" : whenText(p.start, zone)} – ${whenText(p.end, zone)}`;
  }
</script>

<div class="alerts-board" data-testid="alerts-board">
  <section data-testid="gaps">
    <header class="head">
      <h2>No alert <span class="count">{gaps.length}</span></h2>
      <Button
        variant="primary"
        onclick={() => onstart(null)}
        data-testid="new-alert"
      >
        New alert
      </Button>
    </header>
    {#if gapsOff}<p class="muted">{gapsOff}</p>{:else if gaps.length === 0}<p
        class="muted"
      >
        Every disruption has an alert
      </p>{/if}
    {#each gaps as g (JSON.stringify(g.source))}
      <div class="row">
        <span>{gapTitle(g)}</span>
        <Button onclick={() => onstart(g.source)} data-testid="start-alert">
          Start alert
        </Button>
      </div>
    {/each}
  </section>

  <section data-testid="alert-list">
    <h2>Service alerts</h2>
    {#snippet tabLabel(t: { id: string; label?: string })}
      {t.label} · {list ? list[t.id as Tab].length : 0}
    {/snippet}
    <Tablist
      items={TABS}
      bind:selected={tab}
      label="Alerts"
      testid="alerts-tabs"
      tab={tabLabel}
    ></Tablist>
    {#if rows.length === 0}<p class="muted">None</p>{/if}
    {#each rows as r (r.id)}
      <div class="alert" data-testid="alert-row">
        <span class="effect">{EFFECT[r.alert.effect] ?? "Alert"}</span>
        <strong>
          {r.alert.header.find((h) => !h.lang || h.lang === "en")?.text ||
            r.alert.header[0]?.text ||
            r.id}
        </strong>
        <span class="sub">
          {period(
            r.alert,
          )}{#if r.open_secs != null}{` · ${openText(Number(r.open_secs))}`}{/if}
        </span>
        <span class="actions">
          <Button onclick={() => onedit(r.id, r.alert)}>Edit</Button>
          {#if tab === "in_force" || tab === "upcoming"}
            <Button
              variant="danger"
              disabled={busy}
              onclick={() => onend(r.id)}
              data-testid="end-alert"
            >
              End alert
            </Button>
          {/if}
        </span>
      </div>
    {/each}
  </section>
</div>

<style>
  .alerts-board {
    display: grid;
    gap: var(--space-4);
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    font-size: var(--type-md);
    margin: 0 0 var(--space-2);
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  .count {
    font-weight: 600;
    background: var(--hover);
    border-radius: 999px;
    padding: 0 var(--space-2);
    font-size: var(--type-sm);
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) 0;
    border-top: 1px solid var(--line);
  }
  .alert {
    display: grid;
    gap: 0.15rem;
    padding: var(--space-2) 0;
    border-top: 1px solid var(--line);
  }
  .effect {
    font-size: var(--type-sm);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--warn);
  }
  .sub {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }
</style>
