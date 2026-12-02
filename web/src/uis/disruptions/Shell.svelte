<script lang="ts">
  import {
    dz,
    setView,
    setQuery,
    setPick,
    pickBus,
    openDisruption,
    setCancelBlock,
    cancelTrips,
    cancelBlockFrom,
    retry,
    why,
    newAlert,
    editAlert,
    endAlert,
    closeForm,
    cancelForm,
    restoreCancel,
    changeAlert,
    fillTemplate,
    saveAlert,
    setPreviewStop,
    setPreviewQuery,
    downloadFeed,
    setStartsNow,
    openPreview,
    addStop,
    writeNote,
    startAlertFor,
    heldWrites,
    sendNow,
    retryHeld,
    discardHeld,
    applyUpdate,
    label,
    status,
    offline,
    asOf,
    liveAt,
    liveError,
    type View,
  } from "./host.svelte";
  import { dismissWarning, outbox, warnedWrites } from "../../outbox.svelte";
  import SyncStatus from "../../system/frame/SyncStatus.svelte";
  import AlertsBoard from "../../system/renderers/AlertsBoard.svelte";
  import AlertEditor from "./AlertEditor.svelte";
  import AlertPreview from "./AlertPreview.svelte";
  import CancelTrips from "./CancelTrips.svelte";
  import AlertReach from "../../system/renderers/AlertReach.svelte";
  import DisruptionsMap from "./DisruptionsMap.svelte";
  import RouteStatus from "../../system/renderers/RouteStatus.svelte";
  import BusList from "../../system/renderers/BusList.svelte";
  import BusTrip from "../../system/renderers/BusTrip.svelte";
  import StopArrivals from "../../system/renderers/StopArrivals.svelte";
  import RouteStopSearch from "../../system/renderers/RouteStopSearch.svelte";
  import DispatchBoard from "../../system/renderers/DispatchBoard.svelte";
  import DisruptionDetail from "../../system/renderers/DisruptionDetail.svelte";
  import CloseButton from "../../system/primitives/CloseButton.svelte";
  import SignInControl from "../../system/frame/SignInControl.svelte";
  import Unavailable from "../../system/renderers/Unavailable.svelte";
  import { dateText } from "../../system/renderers/disruptionsFormat";
  import { routeColor } from "../../system/renderers/rideFormat";
  import { signin, signIn, signOut } from "../../signin.svelte";

  const VIEWS: { id: View; label: string }[] = [
    { id: "status", label: "Status" },
    { id: "alerts", label: "Alerts" },
    { id: "dispatch", label: "Dispatch" },
  ];
  const focus = $derived(dz.pick?.kind === "route" ? dz.pick.id : "");
</script>

<div class="page">
  <div class="top">
    <header class="bar chrome">
      <strong class="name">Disruptions</strong>
      <span class="when" data-testid="clock">
        {dz.date ? dateText(dz.date) : ""} · {dz.clock}
      </span>
      <nav class="views" aria-label="Views">
        {#each VIEWS as v (v.id)}
          <button
            type="button"
            class:on={dz.view === v.id && !dz.open && !dz.form}
            aria-current={dz.view === v.id ? "page" : undefined}
            onclick={() => (
              dz.open ? openDisruption(null) : null,
              dz.form ? closeForm() : null,
              setView(v.id)
            )}
          >
            {v.label}
          </button>
        {/each}
      </nav>
      <span
        class="live"
        class:off={!dz.live}
        class:partial={!!liveError()}
        data-testid="live-state"
        title={liveError()}
      >
        {dz.live ? `Live · ${liveAt()}` : "No live feed"}{liveError()
          ? " · A feed is not answering"
          : ""}
      </span>
      <SignInControl
        available={signin.available}
        name={signin.name}
        error={signin.error}
        onsignin={signIn}
        onsignout={signOut}
      />
    </header>
    {#if status() || label("edits")}
      <p class="status" class:alert={dz.alert} role="status">
        {status() || label("edits")}
      </p>
    {/if}
    <SyncStatus
      waiting={outbox.waiting}
      held={heldWrites()}
      warned={warnedWrites()}
      ondismiss={dismissWarning}
      offline={offline() || outbox.offline}
      asOf={asOf()}
      needsSignIn={outbox.needsSignIn}
      updateReady={dz.updateReady}
      canUpdate={!dz.form && !dz.busy}
      onsend={sendNow}
      onretry={retryHeld}
      ondiscard={discardHeld}
      onupdate={applyUpdate}
    />
  </div>

  <main class="body" class:writing={!!dz.form}>
    <aside class="panel">
      {#if dz.form}
        <AlertEditor
          form={dz.form}
          templates={dz.templates}
          routes={dz.routes}
          stops={dz.formStops}
          stopRoutes={dz.stopRoutes}
          refusals={dz.refusals}
          flags={dz.flags}
          zone={dz.zone}
          now={dz.now}
          busy={dz.busy}
          error={dz.writeError || why("Form")}
          query={dz.query}
          found={dz.found}
          oninput={setQuery}
          onchange={changeAlert}
          ontemplate={fillTemplate}
          onsave={saveAlert}
          oncancel={cancelForm}
          onstartsnow={setStartsNow}
          onpreview={() => openPreview(true)}
        />
      {:else if dz.open}
        <DisruptionDetail
          disruption={dz.openItem}
          route={dz.openRoute}
          color={routeColor(
            dz.routes.find((r) => r.route_id === dz.openRouteId)?.color,
          )}
          tripStops={dz.openStops}
          notes={dz.openNotes}
          zone={dz.zone}
          date={dz.date}
          notesOff={why("OpenNotes")}
          busy={dz.busy}
          error={dz.writeError}
          onclose={() => openDisruption(null)}
          onnote={(text, id) =>
            dz.open ? writeNote(dz.open, text, id) : Promise.resolve(false)}
          onstartalert={() => dz.open && startAlertFor(dz.open)}
        />
      {:else if dz.view === "alerts"}
        {#if dz.frames.Alerts}<Unavailable
            title="Service alerts"
            state={dz.frames.Alerts}
            onretry={retry}
          />{/if}
        <AlertsBoard
          gaps={dz.gaps}
          list={dz.alerts}
          routes={dz.routes}
          zone={dz.zone}
          busy={dz.busy}
          gapsOff={why("Gaps")}
          onstart={newAlert}
          onedit={editAlert}
          onend={endAlert}
        />
      {:else if dz.view === "status" && dz.busPick}
        <BusTrip
          trip={dz.busTrip}
          color={routeColor(
            dz.routes.find((r) => r.route_id === dz.busTrip?.route)?.color,
          )}
          off={why("Bus")}
          onclose={() => pickBus(null)}
          onstop={(s) => setPick({ kind: "stop", ...s })}
        />
      {:else if dz.view === "status"}
        <RouteStopSearch
          query={dz.query}
          found={dz.found}
          pick={dz.pick}
          oninput={setQuery}
          onpick={setPick}
        />
        <div class="gap"></div>
        {#if dz.pick?.kind === "stop"}
          <StopArrivals
            stop={dz.pick.label}
            board={dz.board}
            routes={dz.routes}
            live={!!dz.live}
            off={why("Board")}
            onpick={(r) =>
              pickBus({
                key: `${r.trip}@${r.start_secs}`,
                trip: r.trip,
                start_secs: r.start_secs,
                date: r.date ?? dz.date,
              })}
          />
          <div class="gap"></div>
        {/if}
        {#if dz.frames.Status}
          <Unavailable
            title="Affected routes"
            state={dz.frames.Status}
            onretry={retry}
          />
        {:else if dz.status_}
          <RouteStatus
            today={dz.status_}
            routes={dz.routes}
            zone={dz.zone}
            date={dz.date}
            {focus}
            onopen={openDisruption}
            onfocus={(r) => setPick(r ? { kind: "route", ...r } : null)}
          />
        {/if}
        {#if dz.pick?.kind === "route"}
          <div class="gap"></div>
          <BusList
            buses={dz.buses}
            route={dz.pick.label}
            off={why("Buses")}
            picked={null}
            onpick={(b) =>
              b.trip &&
              b.start_secs != null &&
              pickBus({
                key: b.key,
                trip: b.trip,
                start_secs: b.start_secs,
                date: b.date ?? dz.date,
              })}
          />
        {/if}
      {:else}
        {#if dz.frames.Day}
          <Unavailable title="Today" state={dz.frames.Day} onretry={retry} />
        {/if}
        {#snippet cancel()}
          <CancelTrips
            blocks={dz.blocks}
            block={dz.cancelBlock}
            trips={dz.blockTrips}
            busy={dz.busy}
            error={dz.writeError}
            off={why("Blocks")}
            onblock={setCancelBlock}
            oncancel={cancelTrips}
            oncancelfrom={cancelBlockFrom}
          />
        {/snippet}
        <DispatchBoard
          gaps={dz.gaps}
          gapsOff={why("Gaps")}
          day={dz.day}
          routes={dz.routes}
          blocks={dz.blocks}
          stops={dz.allStops}
          notes={dz.notes}
          zone={dz.zone}
          date={dz.date}
          notesOff={why("Notes")}
          busy={dz.busy}
          {cancel}
          onopen={openDisruption}
          onstart={newAlert}
          onnote={(target, text) => writeNote(target, text)}
          onrestore={restoreCancel}
        />
      {/if}
    </aside>
    <section class="map" class:hidden={!!dz.form}>
      <DisruptionsMap
        live={dz.live}
        day={dz.day}
        {focus}
        path={dz.open ? dz.openPath : dz.busPick ? dz.busPath : []}
        open={dz.openItem}
        bus={!dz.open && dz.busPick ? (dz.busTrip?.vehicle ?? null) : null}
        ondisruption={openDisruption}
      />
    </section>
    {#if dz.form}
      <aside class="side">
        <AlertReach
          reach={dz.reach}
          stops={dz.allStops}
          off={why("Reach")}
          onstop={addStop}
        />
      </aside>
    {/if}
    {#if dz.form && dz.previewOpen}
      <div
        class="scrim"
        role="presentation"
        onclick={(e) => e.target === e.currentTarget && openPreview(false)}
      >
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          aria-label="Preview"
          data-testid="preview-dialog"
        >
          <div class="close">
            <CloseButton label="Close" onclick={() => openPreview(false)} />
          </div>
          <AlertPreview
            stop={dz.previewStop}
            board={dz.preview}
            routes={dz.routes}
            canDownload={!!dz.previewFeed}
            off={why("Preview") ||
              (dz.previewWaits
                ? "Fill in what Publish needs to see the preview"
                : "")}
            query={dz.previewQuery}
            found={dz.previewFound}
            oninput={setPreviewQuery}
            onstop={setPreviewStop}
            ondownload={downloadFeed}
          />
        </div>
      </div>
    {/if}
  </main>
</div>

<style>
  .page {
    height: 100dvh;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--line);
  }
  .name {
    font-size: var(--type-lg);
  }
  .when {
    color: var(--muted);
  }
  .views {
    display: flex;
    gap: var(--space-1);
    margin-left: var(--space-4);
  }
  .views button {
    border: 0;
    background: none;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    cursor: pointer;
    font: inherit;
    color: var(--muted);
  }
  .views button.on {
    background: var(--accent-soft);
    color: var(--text);
    font-weight: 600;
  }
  .live {
    margin-left: auto;
    font-size: var(--type-sm);
    color: var(--ok);
  }
  .live.off {
    color: var(--muted);
  }
  .live.partial {
    color: var(--warn);
  }
  .status {
    margin: 0;
    padding: var(--space-2) var(--space-4);
    font-size: var(--type-sm);
    background: var(--hover);
  }
  .status.alert {
    color: var(--bad);
  }
  .body {
    display: grid;
    grid-template-columns: 30rem 1fr;
    min-height: 0;
  }
  .body.writing {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .map.hidden {
    display: none;
  }
  .scrim {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 0.45);
    display: grid;
    place-items: center;
    z-index: 20;
  }
  .dialog {
    position: relative;
    width: min(32rem, 92vw);
    max-height: 85vh;
    overflow: auto;
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: 2.2rem var(--space-4) var(--space-4);
  }
  .close {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
  }
  .side {
    overflow: auto;
    padding: var(--space-4);
    border-left: 1px solid var(--line);
  }
  .panel {
    overflow: auto;
    padding: var(--space-4);
    border-right: 1px solid var(--line);
  }
  .gap {
    height: var(--space-3);
  }
  .map {
    position: relative;
    min-height: 0;
    display: grid;
  }
</style>
