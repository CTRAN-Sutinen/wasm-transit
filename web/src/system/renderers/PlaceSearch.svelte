<script lang="ts">
  type Place = {
    id: string;
    name: string;
    lat?: number;
    lon?: number;
    detail?: string;
  };

  let {
    label,
    placeholder,
    value = "",
    found,
    addresses = null,
    limit,
    off,
    icon = "search",
    ontype,
    onpick,
    onclose,
  }: {
    label: string;
    placeholder: string;
    value?: string;
    found: { text: string; places: Place[] } | null;
    addresses?: { text: string; places: Place[] } | null;
    limit: number;
    off: boolean;
    icon?: "search" | "from" | "to";
    ontype: (text: string) => void;
    onpick: (place: Place) => void;
    onclose: () => void;
  } = $props();

  let text = $state("");
  let editing = $state(false);
  let active = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listId = `ps-${crypto.randomUUID()}`;

  const open = $derived(
    editing && text.trim().length > 0 && (found !== null || addresses !== null),
  );
  const items = $derived([
    ...(found?.places ?? []),
    ...(addresses?.places ?? []),
  ]);
  const stopCount = $derived(found?.places.length ?? 0);

  function input(e: Event) {
    text = (e.currentTarget as HTMLInputElement).value;
    editing = true;
    active = 0;
    clearTimeout(timer);
    timer = setTimeout(() => ontype(text), 120);
  }

  function pick(place: Place) {
    clearTimeout(timer);
    editing = false;
    text = "";
    onpick(place);
  }

  function close() {
    clearTimeout(timer);
    editing = false;
    text = "";
    onclose();
  }

  function key(e: KeyboardEvent) {
    const places = items;
    if (e.key === "ArrowDown") {
      active = Math.min(active + 1, places.length - 1);
      e.preventDefault();
    } else if (e.key === "ArrowUp") {
      active = Math.max(active - 1, 0);
      e.preventDefault();
    } else if (e.key === "Enter" && places[active]) {
      pick(places[active]);
      e.preventDefault();
    } else if (e.key === "Escape") {
      close();
    }
  }

  function marked(
    name: string,
    typedText: string,
  ): { s: string; hit: boolean }[] {
    const words = typedText
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (words.length === 0) return [{ s: name, hit: false }];
    // A capturing split puts every match at an odd index.
    return name
      .split(new RegExp(`(${words.join("|")})`, "i"))
      .map((s, i) => ({ s, hit: i % 2 === 1 }))
      .filter((p) => p.s);
  }
</script>

<div class="ps" class:open data-testid="search-{icon}">
  <label class="field">
    <span class="icon {icon}" aria-hidden="true">
      {#if icon === "search"}
        <svg viewBox="0 0 24 24" width="18" height="18">
          <circle
            cx="11"
            cy="11"
            r="6.5"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          /><path
            d="M16 16l4.5 4.5"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      {/if}
    </span>
    <input
      type="search"
      aria-label={label}
      {placeholder}
      autocomplete="off"
      spellcheck="false"
      role="combobox"
      aria-expanded={open}
      aria-controls={listId}
      aria-activedescendant={open && items[active]
        ? `${listId}-${active}`
        : undefined}
      value={editing ? text : value}
      oninput={input}
      onkeydown={key}
      onfocus={(e) => e.currentTarget.select()}
      onblur={() =>
        setTimeout(() => {
          if (editing && !text.trim()) close();
        }, 150)}
      disabled={off}
    />
  </label>

  {#if off}
    <p class="off">
      Stop search is unavailable right now — tap a stop on the map instead.
    </p>
  {:else if open}
    <ul class="results" id={listId} role="listbox">
      {#if found}
        {#each found.places as p, i (p.id)}
          <!-- The input owns the keys (arrows, Enter, Escape); a pointer picks with a click. -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li
            role="option"
            id="{listId}-{i}"
            aria-selected={i === active}
            class:active={i === active}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => pick(p)}
          >
            <span class="pin" aria-hidden="true"></span>
            <span class="name">
              {#each marked(p.name, found.text) as part, j (j)}{#if part.hit}<b>
                    {part.s}
                  </b>{:else}{part.s}{/if}{/each}
            </span>
            <span class="id">#{p.id}</span>
          </li>
        {:else}
          {#if !addresses?.places.length}
            <li class="none">
              No stop is named “{found.text}”. Stop names follow the sign — try
              another word, the stop number, or tap the map.
            </li>
          {/if}
        {/each}
        {#if found.places.length === limit}
          <li class="more">
            Showing the first {limit} — keep typing to narrow it.
          </li>
        {/if}
      {/if}
      {#if addresses?.places.length}
        <li class="head" role="presentation">Addresses and places</li>
        {#each addresses.places as p, k (p.id)}
          {@const i = stopCount + k}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <li
            role="option"
            id="{listId}-{i}"
            aria-selected={i === active}
            class:active={i === active}
            data-testid="address-result"
            onmousedown={(e) => e.preventDefault()}
            onclick={() => pick(p)}
          >
            <span class="pin addr" aria-hidden="true"></span>
            <span class="name">
              {#each marked(p.name, addresses.text) as part, j (j)}{#if part.hit}<b>
                    {part.s}
                  </b>{:else}{part.s}{/if}{/each}
            </span>
            {#if p.detail}<span class="id">{p.detail}</span>{/if}
          </li>
        {/each}
      {/if}
    </ul>
  {/if}
</div>

<style>
  .ps {
    position: relative;
  }
  .field {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    background: var(--hover);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: 0 var(--space-3);
  }
  /* The ring is an outline: forced colors keep it (a box-shadow is dropped). */
  .field:focus-within {
    border-color: var(--accent);
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    background: var(--surface);
  }
  .icon {
    display: grid;
    place-items: center;
    color: var(--muted);
    width: 18px;
    flex: none;
  }
  .icon.from::before,
  .icon.to::before {
    content: "";
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 2.5px solid var(--accent);
  }
  .icon.to::before {
    background: var(--accent);
  }
  input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--type-md);
    padding: var(--space-3) 0;
    outline: none;
  }
  input::-webkit-search-cancel-button {
    cursor: pointer;
  }
  .results {
    list-style: none;
    margin: var(--space-1) 0 0;
    padding: var(--space-1);
    position: absolute;
    left: 0;
    right: 0;
    z-index: 5;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.16);
    max-height: min(22rem, 50dvh);
    overflow-y: auto;
  }
  .results li[role="option"] {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    text-align: left;
    color: var(--text);
    padding: var(--space-2);
    border-radius: var(--radius-lg);
    cursor: pointer;
  }
  .results li[role="option"].active,
  .results li[role="option"]:hover {
    background: var(--hover);
  }
  .pin {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    border: 2px solid var(--muted);
    flex: none;
  }
  .pin.addr {
    border-radius: 2px;
  }
  .head {
    padding: var(--space-2) var(--space-2) var(--space-1);
    color: var(--muted);
    font-size: var(--type-sm);
    font-weight: 650;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    border-top: 1px solid var(--line);
    margin-top: var(--space-1);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name b {
    color: var(--accent);
    font-weight: 650;
  }
  .id {
    color: var(--muted);
    font-size: var(--type-sm);
    font-variant-numeric: tabular-nums;
  }
  .none,
  .more {
    padding: var(--space-2);
    color: var(--muted);
    font-size: var(--type-sm);
    line-height: 1.45;
  }
  .more {
    border-top: 1px solid var(--line);
  }
  .off {
    color: var(--bad);
    font-size: var(--type-sm);
    margin: var(--space-2) 0 0;
  }
</style>
