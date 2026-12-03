<script lang="ts">
  import SignInControl from "../../system/frame/SignInControl.svelte";
  import { signin as signinState, signIn, signOut } from "../../signin.svelte";
  import {
    sc,
    STAGES,
    planName,
    groupMembers,
    periodStart,
    openPlan,
    setCompare,
    fork,
    loadFeedBytes,
    setStage,
    setOverview,
    selectPattern,
    selectGroup,
    setEditType,
    setWindow,
    openRoute,
    openStop,
    openVisit,
    traceLeg,
    closeRoute,
    openBlock,
    showBlock,
    showGroup,
    renamePlan,
    setPickDates,
    runsToday,
    deletePlan,
    openHub,
    selectDirection,
    selectTimetableStop,
    selectTrip,
    toggleEdit,
    retry,
    gestures,
    calendar,
    adoptBlocks,
    undoChange,
    redoChange,
    exportPlan,
    publishPlan,
    editable,
    startNewRoute,
    endNewRoute,
    createRoute,
    why,
    heldWrites,
    sendNow,
    retryHeld,
    discardHeld,
    applyUpdate,
    offline,
    asOf,
    label,
  } from "./host.svelte";
  import { dismissWarning, outbox, warnedWrites } from "../../outbox.svelte";
  import SyncStatus from "../../system/frame/SyncStatus.svelte";
  import NetworkMap from "../../system/renderers/NetworkMap.svelte";
  import StopMap from "./StopMap.svelte";
  import RouteMap from "./RouteMap.svelte";
  import StopRecord from "../../system/renderers/StopRecord.svelte";
  import DayTypePicker from "../../system/renderers/DayTypePicker.svelte";
  import HourWindowPicker from "../../system/primitives/HourWindowPicker.svelte";
  import ServiceKeys from "./ServiceKeys.svelte";
  import FleetPanel from "../../system/renderers/FleetPanel.svelte";
  import NewRouteFlow from "./NewRouteFlow.svelte";
  import TripList from "../../system/renderers/TripList.svelte";
  import PlanScore from "../../system/renderers/PlanScore.svelte";
  import FrequencyGrid from "../../system/renderers/FrequencyGrid.svelte";
  import RouteHeader from "../../system/renderers/RouteHeader.svelte";
  import DirectionToggle from "../../system/renderers/DirectionToggle.svelte";
  import StringLine from "../../system/renderers/StringLine.svelte";
  import TimetableGrid from "../../system/renderers/TimetableGrid.svelte";
  import RunTimes from "../../system/renderers/RunTimes.svelte";
  import HourGaps from "../../system/renderers/HourGaps.svelte";
  import GesturePanel from "../../system/renderers/GesturePanel.svelte";
  import ChangeLedger from "../../system/renderers/ChangeLedger.svelte";
  import HubMatrix from "../../system/renderers/HubMatrix.svelte";
  import NearMisses from "../../system/renderers/NearMisses.svelte";
  import StopWaits from "../../system/renderers/StopWaits.svelte";
  import Readiness from "../../system/renderers/Readiness.svelte";
  import PickList from "./PickList.svelte";
  import RouteRail from "./RouteRail.svelte";
  import PatternList from "./PatternList.svelte";
  import RouteEdit from "./RouteEdit.svelte";
  import PickTimeline from "../../system/renderers/PickTimeline.svelte";
  import Combobox from "../../system/primitives/Combobox.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Unavailable from "../../system/renderers/Unavailable.svelte";
  import { today } from "../kit";

  // A published pick cannot change. It forks.
  const openRow = $derived(sc.plans.find((p) => p.key === sc.activeKey));
  const framed = $derived(!!openRow && !openRow.published && !!openRow.id);
  const locked = $derived(
    openRow?.published
      ? `${openRow.name} is published, so it does not change: fork it (Plan & calendar) and change the fork.`
      : `${openRow?.name ?? "This plan"} has no pick date: set one (Plan & calendar) to change it.`,
  );
  const changed = $derived(sc.comparison?.routes.map((r) => r.route_id) ?? []);
  const shownPattern = $derived(
    sc.timetable?.patterns.some((p) => p.pattern === sc.pattern)
      ? sc.pattern
      : "",
  );
  const routeRow = $derived(
    sc.routes.find((r) => r.route_id === sc.route) ?? null,
  );
  async function retireRoute(): Promise<void> {
    if (await gestures.retireRoute(sc.route)) await closeRoute();
  }
  const stopOptions = $derived(
    sc.stops.map((s) => ({ value: s.stop_id, label: s.name, sub: s.stop_id })),
  );
  const routeStops = $derived(
    (sc.timetable?.stops ?? []).map((s) => ({
      value: s.stop,
      label: s.name,
      sub: s.stop,
    })),
  );
  const alsoIn = $derived(
    sc.dayTypes
      .flatMap((t) => t.groups)
      .filter((g) => g.id !== sc.group && g.members.includes(sc.editType))
      .map((g) => g.id),
  );
  const stopNames = $derived(new Map(sc.stops.map((s) => [s.stop_id, s.name])));
  let hub = $state("");
  let stopFind = $state("");
  let replaceWith = $state("");
  const replaceOptions = $derived(
    stopOptions.filter((o) => o.value !== sc.stopOpen),
  );
  const openStation = $derived(
    sc.stopCard?.stop.parent
      ? (stopNames.get(sc.stopCard.stop.parent) ?? null)
      : null,
  );
  let tableMode = $state(false);
</script>

{#snippet failure(frame: string, title: string)}
  <Unavailable {title} state={sc.frames[frame]} onretry={retry} />
{/snippet}

<div class="shell">
  <header class="bar chrome">
    <label class="pick">
      <span>Plan</span>
      <select
        value={sc.activeKey}
        onchange={(e) => openPlan(e.currentTarget.value)}
        data-testid="plan-select"
      >
        {#each sc.plans as p (p.key)}<option value={p.key}>
            {p.name}
          </option>{/each}
      </select>
    </label>
    {#if sc.frames.DayTypes}{@render failure("DayTypes", "Day types")}{:else}
      <DayTypePicker
        dayTypes={sc.dayTypes}
        selected={sc.group}
        onselect={selectGroup}
      />
    {/if}
    <HourWindowPicker window={sc.window} onwindow={setWindow} />
    <div class="right">
      {#if sc.canUndo || sc.canRedo}
        <Button size="sm" onclick={undoChange} disabled={!sc.canUndo}>
          Undo
        </Button>
        <Button size="sm" onclick={redoChange} disabled={!sc.canRedo}>
          Redo
        </Button>
      {/if}
      <button
        type="button"
        class="health"
        class:bad={sc.issues.length > 0}
        class:warn={!sc.issues.length && sc.warnings.length > 0}
        onclick={() => setStage("proposal")}
      >
        {sc.issues.length} issues · {sc.warnings.length} warnings
      </button>
    </div>
    <div class="sync-slot">
      <SyncStatus
        waiting={outbox.waiting}
        held={heldWrites()}
        warned={warnedWrites()}
        ondismiss={dismissWarning}
        offline={offline() || outbox.offline}
        asOf={asOf()}
        needsSignIn={outbox.needsSignIn}
        updateReady={sc.updateReady}
        canUpdate={!sc.busy}
        onsend={sendNow}
        onretry={retryHeld}
        ondiscard={discardHeld}
        onupdate={applyUpdate}
      />
    </div>
  </header>
  <nav class="stages" aria-label="Stages">
    {#each STAGES as s, i (s.id)}
      <button
        type="button"
        class:on={sc.stage === s.id}
        aria-current={sc.stage === s.id ? "step" : undefined}
        onclick={() => setStage(s.id)}
      >
        <span class="n">
          {i + 1}
        </span>{s.label}{#if s.id === "route" && sc.route}<span class="sub">
            {routeRow?.name ?? sc.route}
          </span>{/if}
      </button>
      {#if s.id === "route" && sc.route}
        <button
          type="button"
          class="close"
          aria-label="Close route {routeRow?.name ?? sc.route}"
          title="Close the route"
          onclick={closeRoute}
          data-testid="close-route"
        >
          ×
        </button>
      {/if}
    {/each}
    <p class="status" class:alert={sc.alert} role="status" data-testid="status">
      {sc.busy ? "… " : ""}{sc.status}
    </p>
  </nav>

  <main class="stage" data-testid="stage-{sc.stage}">
    {#if sc.noService && sc.stage !== "calendar"}
      <Unavailable
        title="No service in this plan's period"
        reason={`${planName(sc.activeKey)} runs nothing from ${periodStart()} on: no service key has a date in its period. Give its keys ranges in the period, or fork the plan it came from again with "Runs through" set (Plan & calendar).`}
      />
    {/if}

    {#if sc.stage === "calendar"}
      {#if sc.frames.Plans}{@render failure("Plans", "Pick timeline")}
      {:else if sc.chain}
        <PickTimeline
          periods={sc.chain.periods}
          names={Object.fromEntries(sc.plans.map((p) => [p.id, p.name]))}
          inForce={sc.chain.inForce}
          issues={sc.chain.issues}
          today={today()}
          activeId={sc.plans.find((p) => p.key === sc.activeKey)?.id ?? ""}
        />
      {/if}
      <div class="stack">
        {#if label("plans")}<p
            class="muted"
            role="status"
            data-testid="picks-label"
          >
            {label("plans")}
          </p>{/if}
        <PickList
          plans={sc.plans}
          activeKey={sc.activeKey}
          inForceId={runsToday()}
          onopen={openPlan}
          onfork={fork}
          onrename={renamePlan}
          ondate={setPickDates}
          ondelete={deletePlan}
          onfeed={async (f) =>
            loadFeedBytes(new Uint8Array(await f.arrayBuffer()), f.name)}
        />
        <div class="card">
          {#if sc.frames.Keys}{@render failure("Keys", "Service keys")}{:else}
            <ServiceKeys
              keys={sc.keys}
              dayTypes={sc.dayTypes}
              {framed}
              {locked}
              ontoggleday={calendar.toggleDay}
              onaddrange={calendar.addRange}
              onsetrange={calendar.setRange}
              onremoverange={calendar.removeRange}
              onsetexception={calendar.setException}
              onremoveexception={calendar.removeException}
              onrename={calendar.rename}
              onmove={calendar.move}
              onadd={calendar.add}
              onremove={calendar.remove}
              onroute={openRoute}
            />
          {/if}
        </div>
      </div>
    {:else if sc.stage === "stops"}
      <div class="stops">
        <div class="stack">
          <div class="find">
            <Combobox
              label="Find a stop"
              bind:value={stopFind}
              options={stopOptions}
              placeholder="Find a stop by name or id…"
              onchange={(v) => {
                if (v) openStop(v);
                stopFind = "";
              }}
            />
          </div>
          {#if sc.frames.Stops}{@render failure("Stops", "The stops")}{:else}
            <div class="map">
              <StopMap
                stops={sc.stops}
                lines={sc.lines}
                selected={sc.stopOpen}
                onstop={openStop}
              />
            </div>
          {/if}
        </div>
        <aside class="side">
          {#if !sc.stopOpen}
            <p class="muted" data-testid="stop-none">
              Open a stop: click it on the map, or find it by name. A stop
              belongs to the network, not to a route: every route that visits it
              is listed on its card.
            </p>
          {:else if sc.frames.StopCard}{@render failure("StopCard", "The stop")}
          {:else if sc.stopCard}
            <div class="card">
              <StopRecord
                stopId={sc.stopOpen}
                detail={sc.stopCard}
                stationName={openStation}
                groupName={sc.group}
                onvisit={openVisit}
                onstop={openStop}
              />
            </div>
            {#if editable() && sc.stopCard.visits.length}
              <div class="card stop-service" data-testid="stop-service">
                <h3>Its service in this plan</h3>
                <p class="muted">
                  The stop's own record is the stops page's. Here it changes
                  only which patterns visit it.
                </p>
                <div class="find">
                  <Combobox
                    label="Replace it with"
                    bind:value={replaceWith}
                    options={replaceOptions}
                    placeholder="Find the stop that takes its visits…"
                  />
                </div>
                <div class="row">
                  <Button
                    disabled={!replaceWith || sc.busy}
                    onclick={async () => {
                      const to = replaceWith;
                      if (await gestures.replaceStop(sc.stopOpen, to)) {
                        replaceWith = "";
                      }
                    }}
                  >
                    Replace on every pattern
                  </Button>
                  <Button
                    disabled={sc.busy}
                    onclick={() => gestures.withdrawStop(sc.stopOpen)}
                  >
                    Stop serving it
                  </Button>
                </div>
              </div>
            {/if}
          {:else if sc.stops.length && !sc.stops.some((x) => x.stop_id === sc.stopOpen)}
            <Unavailable
              title="No such stop"
              reason={`${planName(sc.activeKey)} has no stop ${sc.stopOpen}.`}
            />
          {/if}
        </aside>
      </div>
    {:else if sc.stage === "route"}
      <div class="routes">
      <RouteRail
        routes={sc.routes}
        frequency={sc.frequency}
        {changed}
        selected={sc.route}
        canAdd={editable()}
        onroute={openRoute}
        onnew={startNewRoute}
      />
      <div class="routework">
      {#if sc.creating}
        {#if sc.newRoute}
          <NewRouteFlow
            stops={sc.newRoute.stops}
            keys={sc.newRoute.keys}
            routeIds={sc.newRoute.routeIds}
            busy={sc.busy}
            problems={sc.newRouteProblems}
            oncreate={createRoute}
            onclose={endNewRoute}
          />
        {:else}
          <p class="muted">Reading the stops and service keys…</p>
        {/if}
      {:else if !sc.route}
      <div class="seg" role="group" aria-label="Show">
        <button
          type="button"
          class:on={sc.overview === "grid"}
          aria-pressed={sc.overview === "grid"}
          onclick={() => setOverview("grid")}
        >
          Frequency grid
        </button>
        <button
          type="button"
          class:on={sc.overview === "map"}
          aria-pressed={sc.overview === "map"}
          onclick={() => setOverview("map")}
        >
          Map
        </button>
      </div>
      {#if sc.overview === "grid"}
        {#if sc.frames.Grid}{@render failure("Grid", "Frequency by hour")}
        {:else if sc.frequency}<FrequencyGrid
            frequency={sc.frequency}
            window={sc.window}
            {changed}
            selected={sc.route}
            onroute={openRoute}
          />{/if}
      {:else}
        {#if sc.frames.Map}{@render failure("Map", "The network")}{:else}
          <div class="map">
            <NetworkMap
              routes={sc.lines}
              {changed}
              selected={sc.route}
              onroute={openRoute}
            />
          </div>
        {/if}
      {/if}
      {:else if sc.routes.length && !routeRow}
        <Unavailable
          title="No such route"
          reason={`${planName(sc.activeKey)} has no route ${sc.route}. Open one from the list.`}
        />
        <Button size="sm" onclick={closeRoute}>Close route</Button>
      {:else}
        <div class="routebar">
          <DirectionToggle
            directions={sc.routeDetail?.directions ?? null}
            selected={sc.direction}
            onselect={selectDirection}
          />
          <label class="mode">
            <input type="checkbox" bind:checked={tableMode} /> timetable
          </label>
          <Button size="sm" onclick={closeRoute}>Close route</Button>
        </div>
        <RouteHeader
          route={sc.route}
          routeName={routeRow?.name ?? sc.route}
          longName={routeRow?.long_name ?? null}
          groupName={sc.group}
          frequency={sc.frequency}
          comparison={sc.comparison}
          editing={sc.editing}
          onedit={toggleEdit}
          shortcut=""
        />
        {#if sc.editing && framed}
          {#key sc.route}
            <RouteEdit
              name={routeRow?.name ?? sc.route}
              longName={routeRow?.long_name ?? ""}
              onrename={(name, longName) =>
                gestures.renameRoute(sc.route, name, longName)}
              onretire={retireRoute}
            />
          {/key}
        {/if}
        <div class="route">
          <div class="work">
            {#if sc.frames.Route}{@render failure("Route", "The route")}{/if}
            {#if sc.frames.StringLine}{@render failure(
                "StringLine",
                "Timetable",
              )}
            {:else if sc.timetable}
              <PatternList
                timetable={sc.timetable}
                selected={shownPattern}
                editKey={sc.editType}
                canAdd={sc.editing && framed}
                onselect={selectPattern}
                onadd={gestures.addTrip}
              />
              {#if tableMode}
                <TimetableGrid
                  timetable={sc.timetable}
                  baselineName={planName(sc.compareKey)}
                  selectedStop={sc.selectedStop}
                  onstop={selectTimetableStop}
                />
              {:else}
                <StringLine
                  timetable={sc.timetable}
                  window={sc.window}
                  editable={sc.editing && framed}
                  selected={sc.selectedTrip}
                  onselect={selectTrip}
                  onnudge={gestures.retime}
                  selectedStop={sc.selectedStop}
                  onstop={sc.editing ? selectTimetableStop : undefined}
                  pattern={shownPattern}
                />
              {/if}
              {#if sc.editing}
                {#key `${sc.route}|${sc.direction}`}
                  <GesturePanel
                    {framed}
                    {locked}
                    members={groupMembers()}
                    editType={sc.editType}
                    {alsoIn}
                    copies={sc.timetable.copies ?? []}
                    onedittype={setEditType}
                    stops={sc.timetable.stops}
                    allStops={stopOptions}
                    selectedStop={sc.selectedStop}
                    trips={sc.timetable.trips}
                    selectedTrip={sc.selectedTrip}
                    window={sc.window}
                    onspan={gestures.span}
                    onrunning={gestures.running}
                    onretime={gestures.retime}
                    oninsertstop={gestures.insertStop}
                    onremovestop={gestures.removeStop}
                    onremovetrip={gestures.removeTrip}
                  />
                {/key}
              {/if}
              {#if sc.frames.RouteMap}{@render failure("RouteMap", "The map")}
              {:else if sc.dirMap}
                <RouteMap
                  map={sc.dirMap}
                  editable={sc.editing && framed}
                  busy={sc.busy}
                  onserve={(stop, pattern) => gestures.serveStop(stop, pattern)}
                  onwithdraw={(stop, pattern, index) =>
                    pattern
                      ? gestures.removePatternStop(pattern, index)
                      : gestures.removeStop(stop)}
                  onopenstop={openStop}
                  tracing={!!sc.streets}
                  {traceLeg}
                  ondraw={(pattern, points, redraw) =>
                    gestures.drawAlignment(pattern, points, redraw)}
                />
              {/if}
              <div class="row">
                <RunTimes timetable={sc.timetable} />
                {#if sc.frequency}<HourGaps
                    frequency={sc.frequency}
                    route={sc.route}
                    window={sc.window}
                  />{/if}
              </div>
              <TripList
                timetable={sc.timetable}
                selected={sc.selectedTrip}
                onselect={selectTrip}
                onblock={showBlock}
              />
            {:else}
              {@const here = sc.routeDetail?.directions.find(
                (d) => d.direction === sc.direction,
              )}
              {@const others = (sc.routeDetail?.directions ?? []).filter(
                (d) => d.direction !== sc.direction,
              )}
              <p class="muted" data-testid="direction-empty">
                {here?.direction == null
                  ? "These trips"
                  : `Trips to ${here.name}`} run nothing under {sc.group}.
                {#each others as d (d.direction ?? "")}
                  <Button
                    size="sm"
                    onclick={() => selectDirection(d.direction)}
                  >
                    Show {d.direction == null
                      ? "trips in no direction"
                      : `to ${d.name}`}
                  </Button>
                {/each}
              </p>
            {/if}
          </div>
          <aside class="side">
            <div class="card hub" data-testid="route-hub">
              <h2>At a stop on this route</h2>
              <Combobox
                label="Read a stop or hub"
                bind:value={hub}
                options={routeStops}
                placeholder="Pick one of its stops…"
                onchange={(v) => {
                  if (v) openHub(v);
                  hub = "";
                }}
              />
              {#if sc.stop}
                {#if sc.frames.Hub}{@render failure("Hub", "The stop")}{:else}
                  {#if sc.connections}<HubMatrix
                      connections={sc.connections}
                      stopName={sc.gaps?.name ?? sc.stop}
                      onroute={openRoute}
                    />{/if}
                  {#if sc.missed}<NearMisses
                      missed={sc.missed}
                      stopName={sc.gaps?.name ?? sc.stop}
                      onroute={openRoute}
                    />{/if}
                  {#if sc.gaps}<StopWaits
                      gaps={sc.gaps}
                      window={sc.window}
                    />{/if}
                {/if}
              {/if}
            </div>
            {#if sc.compareKey}
              <ChangeLedger
                comparison={sc.comparison}
                baselineName={planName(sc.compareKey)}
                canUndo={sc.canUndo}
                canRedo={sc.canRedo}
                onundo={undoChange}
                onredo={redoChange}
                onroute={openRoute}
              />
            {/if}
          </aside>
        </div>
      {/if}
      </div>
      </div>
    {:else if sc.stage === "resources"}
      {#if sc.frames.Fleet}{@render failure(
          "Fleet",
          "Vehicles and hours",
        )}{:else}
        <FleetPanel
          fleet={sc.fleet}
          suggestion={sc.suggestion}
          {framed}
          onadopt={adoptBlocks}
          onroute={openRoute}
          block={sc.block}
          blockTrips={sc.blockTrips}
          blockError={why("Block")}
          onblock={openBlock}
          stopName={(id) => stopNames.get(id) ?? id}
        />
      {/if}
    {:else}
      <div class="routebar">
        <label class="pick">
          <span>Compare {planName(sc.activeKey)} with</span>
          <select
            value={sc.compareKey}
            onchange={(e) => setCompare(e.currentTarget.value)}
            data-testid="base-select"
          >
            <option value="">nothing</option>
            {#each sc.plans.filter((p) => p.key !== sc.activeKey) as p (p.key)}<option
                value={p.key}
              >
                {p.name}
              </option>{/each}
          </select>
        </label>
      </div>
      <div class="two">
        <div>
          {#if !sc.compareKey}
            <Unavailable
              title="The proposal"
              reason="Choose a plan above to compare it with."
            />
          {:else if sc.frames.Proposal}{@render failure(
              "Proposal",
              "The proposal",
            )}
          {:else if sc.planCompare}
            <PlanScore
              dayTypes={sc.planCompare}
              selected={sc.group}
              onselect={showGroup}
              onroute={openRoute}
            />
          {/if}
        </div>
        {#if sc.frames.Readiness}{@render failure(
            "Readiness",
            "Ready to publish?",
          )}{:else}
          <Readiness
            issues={sc.issues}
            warnings={sc.warnings}
            {framed}
            {locked}
            exported={sc.exported}
            exportError={why("Export")}
            onexport={exportPlan}
            published={sc.published}
            publishRefused={sc.publishRefused}
            publishError={why("Publish")}
            onpublish={publishPlan}
            onhold={gestures.retime}
            onblock={showBlock}
          >
            {#snippet signin()}<SignInControl
                available={signinState.available}
                name={signinState.name}
                error={signinState.error}
                onsignin={signIn}
                onsignout={signOut}
              />{/snippet}
          </Readiness>
        {/if}
      </div>
    {/if}
  </main>
</div>

<style>
  .shell {
    display: grid;
    grid-template-rows: auto auto 1fr;
    height: 100vh;
    background: var(--bg, var(--surface));
    color: var(--text);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem 1rem;
    align-items: center;
    padding: 0.5rem 0.9rem;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .pick {
    display: flex;
    gap: 0.35rem;
    align-items: center;
    font-size: 0.8rem;
  }
  .pick span {
    color: var(--muted);
  }
  .pick select {
    font: inherit;
    padding: 0.25rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text);
    max-width: 14rem;
  }
  .right {
    margin-left: auto;
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .health {
    font: inherit;
    font-size: var(--type-sm);
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text);
    border-radius: var(--radius-md);
    padding: var(--space-1) var(--space-2);
    cursor: pointer;
  }
  .health.bad {
    border-color: var(--bad);
    color: var(--bad);
  }
  .health.warn {
    border-color: var(--warn);
    color: var(--warn);
  }
  .stages {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2);
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .stages button {
    font: inherit;
    font-size: var(--type-sm);
    display: flex;
    gap: var(--space-2);
    align-items: center;
    padding: var(--space-2) var(--space-3);
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--muted);
    cursor: pointer;
  }
  .stages button.on {
    color: var(--text);
    border-bottom-color: var(--accent);
    font-weight: 600;
  }
  .n {
    display: inline-flex;
    width: 1.2rem;
    height: 1.2rem;
    border-radius: 50%;
    align-items: center;
    justify-content: center;
    font-size: var(--type-sm);
    border: 1px solid var(--line);
  }
  .on .n {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--surface);
  }
  .sub {
    font-weight: 400;
    color: var(--accent);
  }
  .stages button.close {
    padding: var(--space-1);
    margin-left: -0.5rem;
    font-size: var(--type-md);
    line-height: 1;
  }
  .stages button.close:hover {
    color: var(--text);
  }
  .routebar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }
  .routebar .mode {
    margin-left: auto;
  }
  .status {
    margin: 0 0 0 auto;
    font-size: var(--type-sm);
    color: var(--muted);
    max-width: 40rem;
    text-align: right;
  }
  .status.alert {
    color: var(--bad);
  }
  .stage {
    overflow: auto;
    padding: var(--space-3);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .two {
    display: grid;
    grid-template-columns: minmax(20rem, 1fr) 2fr;
    gap: var(--space-3);
    align-items: start;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-3);
  }
  .stop-service {
    margin-top: var(--space-3);
  }
  .stop-service h3 {
    margin: 0 0 var(--space-1);
    font-size: var(--type-md);
  }
  .stop-service .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .seg {
    display: flex;
    align-self: flex-start;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .seg button {
    font: inherit;
    font-size: var(--type-sm);
    border: 0;
    background: none;
    padding: var(--space-1) var(--space-3);
    cursor: pointer;
    color: var(--text);
  }
  .seg button.on {
    background: var(--accent);
    color: var(--surface);
  }
  .routes {
    display: grid;
    grid-template-columns: 16rem minmax(0, 1fr);
    gap: 0.75rem;
    align-items: start;
  }
  .routes > :global(.rail) {
    position: sticky;
    top: 0.5rem;
    max-height: calc(100vh - 8rem);
  }
  .routework {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-width: 0;
  }
  .map {
    flex: 1;
    min-height: 70vh;
    border-radius: var(--radius-lg);
    overflow: hidden;
    border: 1px solid var(--line);
  }
  .stops {
    display: grid;
    grid-template-columns: 1fr minmax(18rem, 26rem);
    gap: var(--space-3);
    align-items: start;
  }
  .find {
    max-width: 26rem;
  }
  /* A min-height alone leaves the map canvas at its own minimum, so the height is definite. */
  .stops .map {
    flex: none;
    height: calc(100vh - 12rem);
    min-height: 24rem;
  }
  .route {
    display: grid;
    grid-template-columns: 1fr minmax(18rem, 26rem);
    gap: var(--space-3);
    align-items: start;
  }
  .work {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .hub {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .hub h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  .row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
    gap: var(--space-3);
  }
  .mode {
    font-size: var(--type-sm);
    color: var(--muted);
  }
  .muted {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  @media (max-width: 1000px) {
    .two,
    .route,
    .stops {
      grid-template-columns: 1fr;
    }
    .status {
      margin: var(--space-1) 0;
      text-align: left;
      flex-basis: 100%;
    }
  }
  .sync-slot {
    flex-basis: 100%;
  }
  .sync-slot:empty {
    display: none;
  }
</style>
