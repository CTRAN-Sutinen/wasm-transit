<script lang="ts">
  import AlertList from "../../system/renderers/AlertList.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import DepartureRows from "../../system/renderers/DepartureRows.svelte";
  import RouteStopSearch from "../../system/renderers/RouteStopSearch.svelte";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import type { DirectoryStop } from "../../types/cap_directory/DirectoryStop";
  import type { EntityRow } from "../../types/EntityRow";
  import type { StopBoard } from "../../types/StopBoard";

  let {
    stop,
    board,
    routes,
    canDownload,
    off,
    query,
    found,
    oninput,
    onstop,
    ondownload,
  }: {
    stop: { id: string; name: string } | null;
    board: StopBoard | null;
    routes: DirectoryRoute[];
    canDownload: boolean;
    off: string;
    query: string;
    found: { routes: EntityRow[]; stops: DirectoryStop[] } | null;
    oninput: (text: string) => void;
    onstop: (stop: { id: string; name: string } | null) => void;
    ondownload: () => void;
  } = $props();
</script>

<section class="preview" data-testid="alert-preview">
  <header>
    <h2>Preview</h2>
    <Button
      disabled={!canDownload}
      onclick={ondownload}
      data-testid="download-pb"
    >
      Download .pb
    </Button>
  </header>
  <RouteStopSearch
    {query}
    {found}
    pick={stop ? { kind: "stop", id: stop.id, label: stop.name } : null}
    {oninput}
    onpick={(p) => onstop(p ? { id: p.id, name: p.label } : null)}
  />
  {#if off}
    <p class="muted">{off}</p>
  {:else if !stop}
    <p class="muted">Pick a stop</p>
  {:else if board}
    <div class="board" data-testid="preview-board">
      <strong class="name">{stop.name}</strong>
      {#if board.alerts.length}<AlertList
          alerts={board.alerts}
          {routes}
        />{:else}<p class="muted">No alert here now</p>{/if}
      {#if board.rows.length}<DepartureRows
          rows={board.rows}
          {routes}
          pooled={board.pooled}
          compact
        />{/if}
    </div>
  {/if}
</section>

<style>
  .preview {
    display: grid;
    gap: var(--space-2);
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    font-size: var(--type-md);
    margin: 0;
  }
  .board {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-3);
    display: grid;
    gap: var(--space-1);
  }
  .name {
    font-size: var(--type-md);
  }
</style>
