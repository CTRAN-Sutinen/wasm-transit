<script lang="ts">
  import SignInControl from "../../system/frame/SignInControl.svelte";
  import { signin as signinState, signIn, signOut } from "../../signin.svelte";
  import {
    sd,
    VIEWS,
    setView,
    openPlan,
    setCompare,
    fork,
    loadFeedBytes,
    loadLayerBytes,
    setLayerReading,
    selectGroup,
    openRoute,
    clearRoute,
    selectDirection,
    selectTimetableStop,
    openStop,
    clearStop,
    setWindow,
    setCoverageParams,
    gestures,
    undoChange,
    redoChange,
    exportPlan,
    publishPlan,
    toggleEdit,
    selectTrip,
    pickUnserved,
    retry,
    why,
    setEditType,
    type View,
    heldWrites,
    sendNow,
    retryHeld,
    discardHeld,
    applyUpdate,
    offline,
    asOf,
  } from "./host.svelte";
  import { dismissWarning, outbox, warnedWrites } from "../../outbox.svelte";
  import SyncStatus from "../../system/frame/SyncStatus.svelte";
  import { today } from "../kit";
  import { spansText } from "../../system/renderers/designFormat";
  import DesignRail from "./DesignRail.svelte";
  import ContextBar from "./ContextBar.svelte";
  import Unavailable from "../../system/renderers/Unavailable.svelte";
  import PickTimeline from "../../system/renderers/PickTimeline.svelte";
  import PlanList from "./PlanList.svelte";
  import GroupTable from "../../system/renderers/GroupTable.svelte";
  import GroupLedger from "../../system/renderers/GroupLedger.svelte";
  import DayProfile from "../../system/renderers/DayProfile.svelte";
  import FrequencyGrid from "../../system/renderers/FrequencyGrid.svelte";
  import CoveragePanel from "../../system/renderers/CoveragePanel.svelte";
  import CoverageMap from "../../system/renderers/CoverageMap.svelte";
  import HubMatrix from "../../system/renderers/HubMatrix.svelte";
  import CorridorTable from "../../system/renderers/CorridorTable.svelte";
  import StopWaits from "../../system/renderers/StopWaits.svelte";
  import Combobox from "../../system/primitives/Combobox.svelte";
  import RouteHeader from "../../system/renderers/RouteHeader.svelte";
  import DirectionTabs from "../../system/renderers/DirectionTabs.svelte";
  import StringLine from "../../system/renderers/StringLine.svelte";
  import TimetableGrid from "../../system/renderers/TimetableGrid.svelte";
  import RunTimes from "../../system/renderers/RunTimes.svelte";
  import HourGaps from "../../system/renderers/HourGaps.svelte";
  import GesturePanel from "../../system/renderers/GesturePanel.svelte";
  import ChangeLedger from "../../system/renderers/ChangeLedger.svelte";
  import FocusMap from "../../system/renderers/FocusMap.svelte";
  import ProposalScore from "../../system/renderers/ProposalScore.svelte";
  import NearMisses from "../../system/renderers/NearMisses.svelte";
  import LongestWaits from "../../system/renderers/LongestWaits.svelte";
  import Redline from "../../system/renderers/Redline.svelte";
  import Readiness from "../../system/renderers/Readiness.svelte";

  const bytesOf = async (f: File) => new Uint8Array(await f.arrayBuffer());
  const planName = (key: string) =>
    sd.plans.find((p) => p.key === key)?.name ?? "";
  const framed = $derived(!!sd.plans.find((p) => p.key === sd.activeKey)?.id);
  const group = $derived(sd.groups.find((g) => g.id === sd.group) ?? null);
  /// A sibling group is a type that shares a combination with it (D-95).
  const alsoIn = $derived(
    sd.groups
      .filter((g) => g.id !== sd.group && g.members.includes(sd.editType))
      .map((g) => g.id),
  );
  const routeRow = $derived(
    sd.routes.find((r) => r.route_id === sd.route) ?? null,
  );
  const changed = $derived(sd.comparison?.routes.map((r) => r.route_id) ?? []);
  const stopOptions = $derived(
    sd.stops.map((s) => ({ value: s.stop_id, label: s.name, sub: s.stop_id })),
  );
  let tableMode = $state(false);

  function keys(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (
      target.closest("input, select, textarea") ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    )
      return;
    const n = Number(e.key);
    if (n >= 1 && n <= VIEWS.length) setView(VIEWS[n - 1].id);
    else if ((e.key === "e" || e.key === "E") && sd.view === "route")
      toggleEdit();
  }
</script>

<svelte:window onkeydown={keys} />

{#snippet failure(frame: string, title: string)}
  <Unavailable {title} state={sd.frames[frame]} onretry={retry} />
{/snippet}

<div class="shell">
  <div class="rail">
    <DesignRail
      views={VIEWS}
      active={sd.view}
      onselect={(v) => setView(v as View)}
    />
  </div>
  <div class="main">
    <ContextBar
      plans={sd.plans}
      activeKey={sd.activeKey}
      compareKey={sd.compareKey}
      groups={sd.groups}
      group={sd.group}
      routes={sd.routes.map((r) => ({
        value: r.route_id,
        label: r.name,
        sub: r.long_name ?? undefined,
      }))}
      route={sd.route}
      stopName={sd.stop ? (sd.gaps?.name ?? sd.stop) : ""}
      window={sd.window}
      issues={sd.issues.length}
      warnings={sd.warnings.length}
      status={sd.status}
      alert={sd.alert}
      busy={sd.busy}
      onplan={openPlan}
      oncompare={setCompare}
      ongroup={selectGroup}
      onroute={openRoute}
      onclearroute={clearRoute}
      onclearstop={clearStop}
      onclearwindow={() => setWindow(null)}
      onhealth={() => setView("proposal")}
    />
    <SyncStatus
      waiting={outbox.waiting}
      held={heldWrites()}
      warned={warnedWrites()}
      ondismiss={dismissWarning}
      offline={offline() || outbox.offline}
      asOf={asOf()}
      needsSignIn={outbox.needsSignIn}
      updateReady={sd.updateReady}
      canUpdate={!sd.busy}
      onsend={sendNow}
      onretry={retryHeld}
      ondiscard={discardHeld}
      onupdate={applyUpdate}
    />

    <main class="view" data-testid="view-{sd.view}">
      {#if sd.view === "plans"}
        <h1>Plans <span>where each plan sits in the pick cycle</span></h1>
        {#if sd.frames.PickTimeline}
          {@render failure("PickTimeline", "Pick timeline")}
        {:else if sd.chain}
          <PickTimeline
            periods={sd.chain.periods}
            names={Object.fromEntries(sd.plans.map((p) => [p.id, p.name]))}
            inForce={sd.chain.inForce}
            issues={sd.chain.issues}
            today={today()}
            activeId={sd.plans.find((p) => p.key === sd.activeKey)?.id ?? ""}
          />
        {/if}
        <div class="row">
          <PlanList
            plans={sd.plans}
            activeKey={sd.activeKey}
            compareKey={sd.compareKey}
            feed={sd.feed}
            onopen={openPlan}
            oncompare={setCompare}
            onfork={fork}
            onfeed={async (f) => loadFeedBytes(await bytesOf(f), f.name)}
          />
          {#if sd.frames.Groups}
            {@render failure("Groups", "Service groups")}
          {:else}
            <GroupTable
              groups={sd.groups}
              selected={sd.group}
              onselect={selectGroup}
            />
          {/if}
        </div>
      {:else if sd.view === "network"}
        <h1>
          Network <span>
            {group ? `${group.id} — ${spansText(group.spans)}` : ""}
          </span>
        </h1>
        {#if sd.frames.Comparison}{@render failure(
            "Comparison",
            "Against the baseline",
          )}{/if}
        <GroupLedger
          {group}
          comparison={sd.comparison}
          baselineName={planName(sd.compareKey)}
          vehicles={sd.vehicles}
          vehiclesError={why("Vehicles")}
        />
        {#if sd.frames.DayProfile}
          {@render failure("DayProfile", "Trips per hour")}
        {:else if sd.hourly}
          <DayProfile
            hours={sd.hourly}
            stats={sd.dayStats}
            window={sd.window}
            onwindow={setWindow}
          />
        {/if}
        {#if sd.frames.FrequencyGrid}
          {@render failure("FrequencyGrid", "Frequency by hour")}
        {:else if sd.frequency}
          <FrequencyGrid
            frequency={sd.frequency}
            window={sd.window}
            {changed}
            selected={sd.route}
            onroute={openRoute}
          />
        {/if}
      {:else if sd.view === "coverage"}
        <div class="split">
          <CoveragePanel
            coverage={sd.coverage}
            reading={sd.coverageReading}
            unserved={sd.unserved}
            layer={sd.layer}
            params={sd.coverageParams}
            window={sd.window}
            selected={sd.unservedPick}
            onparams={setCoverageParams}
            onlayer={async (f) => loadLayerBytes(await bytesOf(f))}
            onreading={setLayerReading}
            onselect={pickUnserved}
          />
          <div class="map-area">
            {#if sd.frames.Coverage}{@render failure(
                "Coverage",
                "Coverage",
              )}{/if}
            {#if sd.frames.Unserved}{@render failure(
                "Unserved",
                "Unserved points",
              )}{/if}
            <Unavailable
              title="Gained and lost against the baseline"
              reason="Not shown yet: who gains and who loses coverage against the baseline. It waits on a rule for matching this plan's service groups to the baseline's when a fork renames or splits a service type."
              blockers={["D-43", "QAF-20"]}
            />
            <div class="map">
              <CoverageMap
                points={sd.unserved ?? []}
                selected={sd.unservedPick}
                onselect={pickUnserved}
              />
            </div>
          </div>
        </div>
      {:else if sd.view === "hubs"}
        <h1>
          Hubs &amp; corridors <span>
            {group ? `${group.id} — ${spansText(group.spans)}` : ""}
          </span>
        </h1>
        <div class="picker">
          {#if sd.frames.HubPicker}
            {@render failure("HubPicker", "Stops")}
          {:else}
            <Combobox
              label="Hub"
              value={sd.stop}
              options={stopOptions}
              placeholder="Find a stop or station…"
              onchange={(v) => v && openStop(v)}
            />
          {/if}
        </div>
        <div class="row">
          {#if sd.frames.HubMatrix}
            {@render failure("HubMatrix", "Connections")}
          {:else if sd.connections && sd.stop}
            <HubMatrix
              connections={sd.connections}
              stopName={sd.gaps?.name ?? sd.stop}
              onroute={openRoute}
            />
          {:else}
            <Unavailable
              title="Connections"
              reason="Pick a stop or station to read who connects to whom there."
            />
          {/if}
          <div class="col">
            {#if sd.frames.StopWaits}
              {@render failure("StopWaits", "Waits")}
            {:else if sd.gaps && sd.gaps.departures === 0}
              <Unavailable
                title="Waits at {sd.gaps.name}"
                reason="Nothing departs here on the group's day."
              />
            {:else if sd.gaps}
              <StopWaits gaps={sd.gaps} window={sd.window} />
            {/if}
            {#if sd.frames.NearMisses}
              {@render failure("NearMisses", "Just missed")}
            {:else if sd.missed && sd.stop}
              <NearMisses
                missed={sd.missed}
                stopName={sd.gaps?.name ?? sd.stop}
                onroute={openRoute}
              />
            {/if}
            {#if sd.frames.LongestWaits}
              {@render failure(
                "LongestWaits",
                "Longest waits across the network",
              )}
            {:else if sd.waits}
              <LongestWaits
                waits={sd.waits}
                window={sd.window}
                onstop={openStop}
              />
            {/if}
          </div>
        </div>
        {#if sd.frames.Corridors}
          {@render failure("Corridors", "Shared corridors")}
        {:else if sd.overlaps}
          <CorridorTable
            overlaps={sd.overlaps}
            onroute={openRoute}
            onstop={openStop}
          />
        {/if}
      {:else if sd.view === "route"}
        {#if !sd.route}
          <Unavailable
            title="No route picked"
            reason="Pick a route: click its row in the Network view's grid, a route in a hub's connections, or type it in the Jump to route box at the top right."
          />
        {:else}
          <RouteHeader
            route={sd.route}
            routeName={routeRow?.name ?? sd.route}
            longName={routeRow?.long_name ?? null}
            groupName={group?.id ?? sd.group}
            frequency={sd.frequency}
            comparison={sd.comparison}
            editing={sd.editing}
            onedit={toggleEdit}
          />
          <div class="workbench">
            <div class="center">
              {#if sd.frames.RouteHeader}{@render failure(
                  "RouteHeader",
                  "The route",
                )}{/if}
              {#if sd.routeDetail}
                <div class="dirs">
                  <DirectionTabs
                    directions={sd.routeDetail.directions}
                    selected={sd.direction}
                    onselect={selectDirection}
                  />
                  <label class="mode">
                    <input type="checkbox" bind:checked={tableMode} /> timetable
                  </label>
                </div>
              {/if}
              {#if sd.frames.StringLine}
                {@render failure("StringLine", "Timetable")}
              {:else if sd.timetable}
                {#if sd.editing}
                  {#key `${sd.route}|${sd.direction}`}
                    <GesturePanel
                      {framed}
                      members={group?.members ?? []}
                      editType={sd.editType}
                      {alsoIn}
                      copies={sd.timetable.copies ?? []}
                      onedittype={setEditType}
                      stops={sd.timetable.stops}
                      allStops={stopOptions}
                      selectedStop={sd.selectedStop}
                      trips={sd.timetable.trips}
                      selectedTrip={sd.selectedTrip}
                      window={sd.window}
                      onspan={gestures.span}
                      onrunning={gestures.running}
                      onretime={gestures.retime}
                      oninsertstop={gestures.insertStop}
                      onremovestop={gestures.removeStop}
                    />
                  {/key}
                {/if}
                {#if tableMode}
                  <TimetableGrid
                    timetable={sd.timetable}
                    baselineName={planName(sd.compareKey)}
                    selectedStop={sd.selectedStop}
                    onstop={selectTimetableStop}
                  />
                {:else}
                  <StringLine
                    timetable={sd.timetable}
                    window={sd.window}
                    editable={sd.editing && framed}
                    selected={sd.selectedTrip}
                    onselect={selectTrip}
                    onnudge={gestures.retime}
                    selectedStop={sd.selectedStop}
                    onstop={sd.editing ? selectTimetableStop : undefined}
                  />
                {/if}
                <div class="row">
                  {#if sd.frequency}<HourGaps
                      frequency={sd.frequency}
                      route={sd.route}
                      window={sd.window}
                    />{/if}
                  <RunTimes timetable={sd.timetable} />
                </div>
              {:else}
                <Unavailable
                  title="Timetable"
                  reason="This direction runs nothing under the group."
                />
              {/if}
            </div>
            <aside class="side">
              <ChangeLedger
                comparison={sd.comparison}
                baselineName={planName(sd.compareKey)}
                canUndo={sd.canUndo}
                canRedo={sd.canRedo}
                onundo={undoChange}
                onredo={redoChange}
                onroute={openRoute}
              />
              {#if sd.frames.RouteMap}
                {@render failure("RouteMap", "Where it runs")}
              {:else}
                <div class="route-map">
                  <FocusMap focus={sd.focus} label={`route ${sd.route}`} />
                </div>
              {/if}
            </aside>
          </div>
        {/if}
      {:else if sd.view === "proposal"}
        <h1>
          {planName(sd.activeKey)}
          <span>
            {sd.compareKey
              ? `against ${planName(sd.compareKey)}`
              : "no baseline"}
          </span>
        </h1>
        {#if sd.frames.Comparison}
          {@render failure("Comparison", "Against the baseline")}
        {:else if sd.comparison}
          <ProposalScore
            comparison={sd.comparison}
            vehicles={sd.vehicles}
            vehiclesError={why("Vehicles")}
          />
        {:else}
          <Unavailable
            title="Against the baseline"
            reason="Choose a baseline plan on the bar to compare against."
          />
        {/if}
        <div class="row">
          {#if sd.comparison}<Redline
              comparison={sd.comparison}
              onroute={openRoute}
            />{/if}
          {#if sd.frames.Readiness}
            {@render failure("Readiness", "Ready to publish?")}
          {:else}
            <Readiness
              issues={sd.issues}
              warnings={sd.warnings}
              {framed}
              exported={sd.exported}
              exportError={why("Export")}
              onexport={exportPlan}
              published={sd.published}
              publishRefused={sd.publishRefused}
              publishError={why("Publish")}
              onpublish={publishPlan}
              onhold={gestures.retime}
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
</div>

<style>
  .shell {
    display: grid;
    grid-template-columns: 4.6rem minmax(0, 1fr);
    height: 100dvh;
  }
  .rail {
    min-height: 0;
  }
  .main {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: color-mix(in srgb, var(--hover) 60%, var(--surface));
  }
  .view {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-4) var(--space-4) 2rem;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  h1 {
    margin: 0;
    font-size: var(--type-lg);
  }
  h1 span {
    font-size: var(--type-sm);
    font-weight: 400;
    color: var(--muted);
    margin-left: var(--space-2);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    align-items: flex-start;
  }
  .row > :global(*) {
    flex: 1 1 24rem;
    min-width: 0;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .split {
    display: flex;
    flex-wrap: wrap;
    margin: calc(-1 * var(--space-4)) calc(-1 * var(--space-4)) -2rem;
    flex: 1 1 0;
    min-height: 30rem;
  }
  .split > :global(aside) {
    flex: 0 1 22rem;
    min-width: 18rem;
    max-height: 100%;
  }
  .map-area {
    flex: 999 1 30rem;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2);
    min-width: 0;
    max-height: 100%;
  }
  .map {
    position: relative;
    flex: 1 1 0;
    min-height: 20rem;
    border-radius: var(--radius-lg);
    overflow: hidden;
    border: 1px solid var(--line);
  }
  .map > :global(.coverage-map) {
    position: absolute;
    inset: 0;
    min-height: 0;
  }
  .picker {
    max-width: 28rem;
  }
  .workbench {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    align-items: flex-start;
  }
  .center {
    flex: 999 1 40rem;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .side {
    flex: 1 1 17rem;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .route-map {
    height: 18rem;
    border-radius: var(--radius-lg);
    overflow: hidden;
    border: 1px solid var(--line);
  }
  .dirs {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex-wrap: wrap;
  }
  .mode {
    margin-left: auto;
    font-size: var(--type-sm);
    color: var(--muted);
  }
  @media (max-width: 720px) {
    .shell {
      grid-template-columns: 1fr;
      grid-template-rows: auto minmax(0, 1fr);
    }
  }
</style>
