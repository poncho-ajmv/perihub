<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import { api, errorText, type ButtonAction, type KeyInfo, type Macro, type SoftwareMacro } from "../lib/api";
  import { COMMANDS, commandOf, CONSUMER_KEYS, keyLabel, MODIFIERS, MOUSE_CLICKS, SPECIAL_FUNCTIONS } from "../lib/keys";
  import { macroSummary, softSummary, type MacroSource } from "../lib/macros";

  interface Props {
    action: ButtonAction;
    keys: KeyInfo[];
    /** Name of the button, for the macro editor. */
    name: string;
    /** Macros on other buttons, to start from. */
    library?: MacroSource[];
    /** Bytes free for new macros in the mouse. */
    macroSpace?: number;
    /** Macros run by PeriHub, and what to do after one is saved. */
    softMacros?: SoftwareMacro[];
    onsoftsaved?: () => void;
    allowDisabledHint?: boolean;
    onchange: (action: ButtonAction) => void;
  }

  let {
    action, keys, name, library = [], macroSpace, softMacros = [], onsoftsaved, allowDisabledHint = false, onchange,
  }: Props = $props();
  /** Macro open in the editor. */
  let editing = $state<Macro | null>(null);
  /** Macro run by PeriHub open in the editor. */
  let editingSoft = $state<SoftwareMacro | null>(null);
  let softError = $state<string | null>(null);
  const EMPTY: Macro = { kind: "once", press: [], release: [] };

  /** The macro run by PeriHub that this button starts: it sends that macro's key, without modifiers. */
  const soft = $derived(
    action.type === "key" && action.modifiers === 0 ? softMacros.find((m) => m.key === action.key) : undefined,
  );

  type Kind = ButtonAction["type"] | "software" | "command";
  const KINDS: { kind: Kind; label: string }[] = [
    { kind: "command", get label() { return t("mouse.action.commands"); } },
    { kind: "mouse", get label() { return t("mouse.g300.fn.mouse"); } },
    { kind: "key", get label() { return t("mouse.g300.fn.key"); } },
    { kind: "consumer", get label() { return t("mouse.action.media"); } },
    { kind: "macro", get label() { return t("mouse.action.macro"); } },
    { kind: "software", get label() { return t("mouse.action.software"); } },
    { kind: "special", get label() { return t("mouse.action.special"); } },
    { kind: "disabled", get label() { return t("mouse.action.disabled"); } },
  ];
  const current = $derived<Kind>(
    soft ? "software" : action.type === "key" && commandOf(action.modifiers, action.key) ? "command" : action.type,
  );
  /** The group whose choices are shown: the button's own until another is opened. Opening one changes nothing yet. */
  let opened = $state<Kind | null>(null);
  const shown = $derived(opened ?? current);

  const commands = $derived(
    COMMANDS.flatMap((c) => {
      const key = keys.find((k) => keyLabel(k.usage) === c.letter);
      return key ? [{ label: c.label, on: action.type === "key" && !soft && commandOf(action.modifiers, action.key) === c,
        action: { type: "key", modifiers: c.modifiers, key: key.usage } satisfies ButtonAction }] : [];
    }),
  );
  function choices(kind: Kind): { label: string; on: boolean; action: ButtonAction }[] {
    switch (kind) {
      case "command": return commands;
      case "mouse": return MOUSE_CLICKS.map((c) => ({ label: c.label, on: action.type === "mouse" && action.button === c.button, action: { type: "mouse", button: c.button } }));
      case "consumer": return CONSUMER_KEYS.map((c) => ({ label: c.label, on: action.type === "consumer" && action.usage === c.usage, action: { type: "consumer", usage: c.usage } }));
      case "special": return SPECIAL_FUNCTIONS.map((f) => ({ label: f.label, on: action.type === "special" && action.function === f.value, action: { type: "special", function: f.value } }));
      default: return [];
    }
  }

  function open(kind: Kind) {
    if (kind === "disabled") {
      opened = null;
      onchange({ type: "disabled" });
    } else if (kind === "macro" && action.type !== "macro") editing = structuredClone(EMPTY);
    else if (kind === "software" && !soft) editingSoft = { key: 0, name, mode: { type: "once" }, steps: [] };
    else opened = kind;
  }

  function toggleModifier(bit: number, on: boolean) {
    if (action.type !== "key") return;
    onchange({ ...action, modifiers: on ? action.modifiers | bit : action.modifiers & ~bit });
  }

  function saveMacro(content: Macro) {
    opened = null;
    // A changed macro keeps its old address: saving the profile writes it to free memory.
    const at = action.type === "macro" ? { sector: action.sector, offset: action.offset } : { sector: 0, offset: 0 };
    onchange({ type: "macro", ...at, content });
    editing = null;
  }

  function cancelMacro() {
    editing = editingSoft = null;
  }

  async function saveSoft(item: SoftwareMacro) {
    softError = null;
    try {
      const saved = await api.saveSoftMacro(item);
      onchange({ type: "key", modifiers: 0, key: saved.key });
      editingSoft = opened = null;
      onsoftsaved?.();
    } catch (e) {
      softError = errorText(e);
    }
  }

  const value = (e: Event) => (e.target as HTMLSelectElement).value;
</script>

{#if action.type === "raw"}<p class="muted small">{t("mouse.action.foreign")}</p>{/if}
<div class="kinds">
  {#each KINDS.filter((k) => k.kind !== "command" || commands.length > 0) as k (k.kind)}
    <button class="kind" class:current={current === k.kind} aria-expanded={k.kind === "disabled" ? undefined : shown === k.kind}
      aria-pressed={k.kind === "disabled" ? current === k.kind : undefined} onclick={() => open(k.kind)}>{k.label}</button>
    {#if shown === k.kind}
      <div class="choices">
        {#each choices(k.kind) as c (c.label)}
          <button class="choice" class:on={c.on} aria-pressed={c.on} onclick={() => { opened = null; onchange(c.action); }}>{c.label}</button>
        {/each}
        {#if k.kind === "key"}
          <div class="row wrap key">
            {#each MODIFIERS as mod (mod.bit)}
              <label class="row small mod">
                <input type="checkbox" checked={action.type === "key" && (action.modifiers & mod.bit) !== 0} disabled={action.type !== "key"}
                  onchange={(e) => toggleModifier(mod.bit, (e.target as HTMLInputElement).checked)} />
                {mod.label}
              </label>
            {/each}
            <select aria-label={k.label} value={action.type === "key" ? String(action.key) : ""}
              onchange={(e) => onchange({ type: "key", modifiers: action.type === "key" ? action.modifiers : 0, key: Number(value(e)) })}>
              {#if action.type !== "key"}<option value="" disabled>{t("mouse.action.chooseKey")}</option>{/if}
              {#each keys as key (key.usage)}
                <option value={String(key.usage)}>{keyLabel(key.usage)}</option>
              {/each}
            </select>
          </div>
        {:else if k.kind === "consumer" && action.type === "consumer" && !CONSUMER_KEYS.some((c) => c.usage === action.usage)}
          <span class="muted small">{t("mouse.action.code", { code: action.usage.toString(16) })}</span>
        {:else if k.kind === "software" && soft}
          <span class="small">{t("mouse.action.sends", { summary: softSummary(soft), key: keyLabel(soft.key) })}</span>
          <button class="tiny" onclick={() => soft && (editingSoft = JSON.parse(JSON.stringify(soft)))}>{t("mouse.action.edit")}</button>
        {:else if k.kind === "macro" && action.type === "macro"}
          <span class="small">{macroSummary(action.content)}</span>
          {#if action.content}
            <button class="tiny" onclick={() => action.type === "macro" && (editing = $state.snapshot(action.content))}>{t("mouse.action.edit")}</button>
          {:else}
            <span class="muted small">{t("mouse.action.foreign")}</span>
          {/if}
        {:else if k.kind === "disabled" && allowDisabledHint}
          <span class="muted small">{t("mouse.action.gshiftNothing")}</span>
        {/if}
      </div>
    {/if}
  {/each}
</div>

{#if softError}<div class="notice error" role="alert">{softError}</div>{/if}

<!-- The macro editor is loaded when first opened. -->
{#if editing}
  {#await import("./MacroEditor.svelte") then { default: MacroEditor }}
    <MacroEditor content={editing} {keys} {library} space={macroSpace} button={name} onsave={saveMacro} oncancel={cancelMacro} />
  {/await}
{/if}
{#if editingSoft}
  {#await import("./MacroEditor.svelte") then { default: MacroEditor }}
    <MacroEditor content={EMPTY} soft={editingSoft} onsavesoft={saveSoft} {keys} {library} button={name}
      onsave={() => {}} oncancel={cancelMacro} />
  {/await}
{/if}

<style>
  .kinds { display: flex; flex-direction: column; }
  .kind, .choice { width: 100%; text-align: left; background: transparent; border-color: transparent; }
  .kind { padding: 7px 10px; color: var(--muted); }
  .kind.current { color: var(--text); font-weight: 600; }
  .kind[aria-expanded]::after { content: "›"; float: right; color: var(--faint); transition: transform 0.12s; }
  .kind[aria-expanded="true"]::after { transform: rotate(90deg); }
  .kind[aria-pressed="true"], .choice.on { background: var(--selection); color: var(--accent-2); border-color: var(--accent); }
  .choices { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 0 0 8px 12px; }
  .choices:empty { display: none; }
  .choice { padding: 5px 10px; font-size: 13px; }
  .key { gap: 8px 12px; padding: 4px 10px; }
  .key select { width: 100%; }
  .mod { gap: 5px; }
  @media (prefers-reduced-motion: reduce) { .kind::after { transition: none; } }
</style>
