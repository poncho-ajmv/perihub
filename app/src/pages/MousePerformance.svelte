<script lang="ts">
  import { onDestroy } from "svelte";
  import { t } from "../lib/i18n/index.svelte";
  import { api, debounce, type MouseInfo, type ProfileSettings } from "../lib/api";
  import { reportRateLabel } from "../lib/keys";
  import Term from "../components/Term.svelte";

  interface Props {
    info: MouseInfo;
    settings: ProfileSettings;
    onpreview: () => void;
    /** Level the mouse is using now, if this profile is the active one. */
    activeLevel?: number | null;
    /** Polling interval already saved in this profile, kept selectable even if 0x8060 omits it (issue #363). */
    savedRateMs?: number | null;
  }

  let { info, settings = $bindable(), onpreview, activeLevel = null, savedRateMs = null }: Props = $props();

  const caps = $derived(info.dpi);
  const rateOptions = $derived.by(() => {
    if (!info.report_rates_ms.length) return [];
    const rates = new Set(info.report_rates_ms);
    if (info.receiver && info.product_id === 0x4074 && rates.size === 1 && rates.has(8) && savedRateMs === 1) rates.add(1);
    return [...rates].sort((a, b) => a - b);
  });
  const MAX_LEVELS = 5;

  const snap = (value: number) => {
    const step = caps.step || 1;
    const snapped = Math.round((value - caps.min) / step) * step + caps.min;
    return Math.min(caps.max, Math.max(caps.min, snapped));
  };

  const preview = debounce((dpi: number) => {
    // Marked before sending, so that reverting also covers a preview on its way.
    onpreview();
    api.previewDpi(dpi).catch(() => {});
  }, 150);

  function setLevel(i: number, value: number) {
    settings.dpi_levels[i] = snap(value);
    preview(settings.dpi_levels[i]);
  }

  function addLevel() {
    const last = settings.dpi_levels[settings.dpi_levels.length - 1] ?? 800;
    settings.dpi_levels.push(snap(Math.min(caps.max, last * 2)));
  }

  function removeLevel(i: number) {
    settings.dpi_levels.splice(i, 1);
    const n = settings.dpi_levels.length;
    if (settings.default_dpi_index >= n) settings.default_dpi_index = n - 1;
    if (settings.shift_dpi_index >= n) settings.shift_dpi_index = 0;
  }

  // The scale is even up to 4000, the values people actually use, over most of its length; the rest is squeezed after it.
  const knee = $derived(caps.max > 6000 ? 4000 : caps.max);
  const share = $derived(knee < caps.max ? 0.7 : 1);
  const toScale = (dpi: number) =>
    dpi <= knee ? ((dpi - caps.min) / (knee - caps.min || 1)) * share : share + ((dpi - knee) / (caps.max - knee)) * (1 - share);
  const fromScale = (x: number) =>
    x <= share ? caps.min + (x / share) * (knee - caps.min) : knee + ((x - share) / (1 - share)) * (caps.max - knee);
  const ticks = $derived([caps.min, ...[1000, 2000, 3000, 4000].filter((n) => n > caps.min + 300 && n <= knee),
    ...(knee < caps.max ? [Math.round((knee + caps.max) / 200) * 100] : []), ...(ticksEnd(caps.max) ? [caps.max] : [])]);
  function ticksEnd(max: number) { return ![1000, 2000, 3000, 4000].includes(max); }
  /** How high each number stands over the scale: levels close together take turns, so none covers another. */
  const rows = $derived.by(() => {
    const height: number[] = [];
    let before = -1;
    let row = 0;
    for (const { dpi, i } of settings.dpi_levels.map((dpi, i) => ({ dpi, i })).sort((a, b) => a.dpi - b.dpi || a.i - b.i)) {
      const x = toScale(dpi);
      row = before >= 0 && x - before < 0.075 ? (row + 1) % 3 : 0;
      before = x;
      height[i] = row;
    }
    return height;
  });
  const color = (i: number) => `var(--dpi-${(i % 5) + 1})`;
  /** The arrow keys move by the mouse's own step, whatever the place on the scale. */
  function onkey(e: KeyboardEvent, i: number) {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!way) return;
    e.preventDefault();
    setLevel(i, settings.dpi_levels[i] + way * (caps.step || 1));
  }
  let picked = $state<number | null>(null);
  const shown = $derived(Math.min(picked ?? activeLevel ?? settings.default_dpi_index, settings.dpi_levels.length - 1));
  onDestroy(() => preview.cancel());
</script>

<div class="bench">
<div class="side">
<section>
  <h2><Term term="dpi">DPI</Term></h2>
  <div class="levels">
    {#each settings.dpi_levels as dpi, i (i)}
      <button class="level mono" style:--c={color(i)} class:on={i === shown} aria-pressed={i === shown} onclick={() => (picked = i)}>
        {dpi}
        <span>{i === settings.default_dpi_index ? "●" : i === settings.shift_dpi_index && info.onboard.has_dpi_shift ? "◆" : ""}</span>
      </button>
    {/each}
    {#if settings.dpi_levels.length < MAX_LEVELS}
      <button class="level" onclick={addLevel} aria-label={t("mouse.perf.add")} title={t("mouse.perf.add")}>+</button>
    {/if}
  </div>
  <div class="tune">
    <input type="number" class="mono" aria-label="DPI" min={caps.min} max={caps.max} step={caps.step || 1} value={settings.dpi_levels[shown]}
      onchange={(e) => setLevel(shown, Number((e.target as HTMLInputElement).value))} />
    <span class="muted small">DPI</span>
    <button class="ghost" disabled={settings.dpi_levels.length <= 1} onclick={() => removeLevel(shown)} aria-label={t("mouse.perf.remove")} title={t("mouse.perf.remove")}>✕</button>
  </div>
  <div class="roles small">
    <label><input type="radio" name="default-dpi" checked={settings.default_dpi_index === shown} onchange={() => (settings.default_dpi_index = shown)} />
      {t("mouse.perf.default")} <span class="mark">●</span></label>
    {#if info.onboard.has_dpi_shift}
      <label><input type="radio" name="shift-dpi" checked={settings.shift_dpi_index === shown} onchange={() => (settings.shift_dpi_index = shown)} />
        {t("mouse.perf.sniper")} <span class="mark">◆</span></label>
    {/if}
  </div>
</section>
<section>
  <h2><Term term="polling">{t("mouse.perf.pollingRate")}</Term></h2>
    {#if typeof info.bluetooth === "number"}
      <div class="notice info" data-testid="polling-bluetooth">{t("mouse.perf.pollingBluetooth")}</div>
    {/if}
    {#if rateOptions.length > 0}
      <div class="segmented mono">
        {#each rateOptions as ms (ms)}
          <button class:active={settings.report_rate_ms === ms} onclick={() => (settings.report_rate_ms = ms)}>
            {reportRateLabel(ms)}
          </button>
        {/each}
      </div>
    {:else}
      <div class="notice info">
        {t("mouse.perf.pollingFixed")}
        {#if settings.report_rate_hz}{t("mouse.perf.pollingUses", { hz: settings.report_rate_hz })}{/if}
      </div>
    {/if}
</section>
</div>

<div class="stage">
  <p class="now mono" style:--c={color(shown)} aria-hidden="true">{settings.dpi_levels[shown]}<span>DPI</span></p>
  <div class="scale">
    {#each ticks as n (n)}<span class="tick mono" style:--x={toScale(n)}>{n}</span>{/each}
    {#each settings.dpi_levels as dpi, i (i)}
      <button class="tag mono" class:on={i === shown} style:--c={color(i)} style:--x={toScale(dpi)} style:--row={rows[i]} tabindex="-1" aria-hidden="true"
        onclick={() => (picked = i)}>{dpi}</button>
      <input type="range" min="0" max="1" step="0.0005" aria-label="DPI {i + 1}" aria-valuetext={String(dpi)} value={toScale(dpi)}
        class:sniper={i === settings.shift_dpi_index && info.onboard.has_dpi_shift} class:on={i === shown} style:--c={color(i)}
        onpointerdown={() => (picked = i)} onfocus={() => (picked = i)} onkeydown={(e) => onkey(e, i)}
        oninput={(e) => setLevel(i, fromScale(Number((e.target as HTMLInputElement).value)))} />
    {/each}
  </div>
  <p class="muted small">{t("mouse.perf.scale")}</p>
</div>
</div>

<style>
  .mono { font-variant-numeric: tabular-nums; }
  .bench { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 14px 40px; align-items: start; }
  .side { padding: 16px; background: var(--panel); border-radius: 14px; }
  section { display: flex; flex-direction: column; gap: 14px; }
  section + section { margin-top: 28px; }
  h2 { font-size: 16px; }

  .stage { display: flex; flex-direction: column; align-items: center; gap: 44px; padding: 40px 12px 0; }
  .now { font-size: 76px; font-weight: 650; line-height: 1; letter-spacing: -.03em; color: var(--c); }
  .now span { margin-left: 10px; font-size: 18px; font-weight: 500; letter-spacing: 0; color: var(--muted); }

  /* One range for each level over the same line; only their knobs take the pointer. */
  .scale { --knob: 20px; position: relative; width: 100%; max-width: 980px; height: 130px; }
  .scale::before { content: ""; position: absolute; left: calc(var(--knob) / 2); right: calc(var(--knob) / 2); top: 88px; height: 4px; border-radius: 2px; background: var(--line-strong); }
  .tick, .tag { position: absolute; left: calc(var(--x) * (100% - var(--knob)) + var(--knob) / 2); transform: translateX(-50%); }
  .tick { top: 112px; font-size: 12px; color: var(--faint); }
  .tick::before { content: ""; position: absolute; left: 50%; top: -28px; width: 2px; height: 12px; background: var(--line-hover); }
  .tag { top: calc(48px - var(--row) * 24px); padding: 0 4px; font-size: 16px; font-weight: 600; line-height: 24px; color: var(--c); background: transparent; border: 0; border-radius: 0; }
  .tag:hover:not(:disabled) { background: transparent; }
  .tag.on, .level.on { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 4px; }
  .scale input { position: absolute; inset: 80px 0 auto; width: 100%; height: 20px; margin: 0; padding: 0; appearance: none; background: none; border: 0; pointer-events: none; }
  .scale input::-webkit-slider-runnable-track { height: 20px; background: none; border: 0; }
  .scale input::-webkit-slider-thumb { appearance: none; width: var(--knob); height: var(--knob); margin: 0; background: var(--c); border: 3px solid var(--bg); border-radius: 50%; box-shadow: none; pointer-events: auto; cursor: grab; }
  .scale input.sniper::-webkit-slider-thumb { border-radius: 3px; transform: rotate(45deg) scale(.86); }
  .scale input.on { z-index: 1; }
  .scale input.on::-webkit-slider-thumb { outline: 2px solid var(--c); }
  .scale input:focus-visible { outline: none; }
  .scale input:focus-visible::-webkit-slider-thumb { outline: 3px solid var(--text); }

  .levels { display: flex; gap: 4px; }
  .level { flex: 1; min-width: 0; padding: 7px 0 3px; font-size: 15px; font-weight: 600; line-height: 1.3; color: var(--c, var(--muted)); background: transparent; border-color: transparent; }
  /* A box of its own, or the line under the number goes under the mark too. */
  .level span { display: inline-block; width: 100%; height: 14px; font-size: 10px; }
  .level.on { background: var(--panel-3); }
  .tune { display: flex; align-items: center; gap: 12px; }
  .tune .ghost { margin-left: auto; padding: 3px 8px; }
  .tune input[type="number"] { width: 84px; text-align: right; }
  .roles { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
  .roles label { display: flex; align-items: center; gap: 6px; }
  .mark { color: var(--accent-2); font-size: 10px; }
  .segmented { align-self: stretch; }
  .segmented button { flex: 1; padding-inline: 4px; }
  @media (min-width: 1500px) { .bench { grid-template-columns: 380px minmax(0, 1fr); } }
  @media (max-width: 1100px) { .bench { grid-template-columns: 270px minmax(0, 1fr); column-gap: 20px; } .now { font-size: 56px; } .tag { font-size: 14px; } }
</style>
