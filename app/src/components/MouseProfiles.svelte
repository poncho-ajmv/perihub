<script lang="ts">
  // What the mouse page shows: the apps the user gave a profile, then the profiles of the mouse by themselves.
  import { onMount, type Snippet } from "svelte";
  import { api, type AppRule, type MouseProfile } from "../lib/api";
  import { t } from "../lib/i18n/index.svelte";
  import { profileName } from "../lib/profileNames.svelte";
  import Icon from "./Icon.svelte";

  interface Props {
    deviceKey: string;
    profiles: MouseProfile[];
    /** The one the mouse uses now. */
    active: number;
    selected: number;
    /** The profiles with changes not saved yet. */
    unsaved: (n: number) => boolean;
    disabled: boolean;
    open?: boolean;
    onselect: (n: number) => void;
    /** Makes the selected profile the one the mouse uses, when it can. */
    onactivate?: () => void;
    /** Opens the page where apps get a profile. */
    onapps?: () => void;
    /** The settings of the selected profile. */
    children: Snippet;
  }

  let { deviceKey, profiles, active, selected, unsaved, disabled, open = false, onselect, onactivate, onapps, children }: Props = $props();
  // svelte-ignore state_referenced_locally
  let opened = $state(open);
  // svelte-ignore state_referenced_locally
  let editing = $state(open);
  let root = $state<HTMLElement>();
  /** Null where PeriHub cannot see which app is in front. */
  let apps = $state<AppRule[] | null>(null);
  let icons = $state<Record<string, string>>({});
  /** The app the profile on screen was opened from. */
  let from = $state<AppRule | null>(null);
  const app = $derived(from?.mouse_profile === selected ? from : null);

  onMount(() => {
    api.profiles?.()?.then((i) => {
      if (i.support.kind !== "supported") return;
      apps = i.profiles.rules.filter((r) => r.mouse_profile && profiles.some((p) => p.number === r.mouse_profile));
      if (apps.length) api.appIcons(apps.map((r) => r.app)).then((found) => (icons = found), () => {});
    }, () => {});
  });
  const title = (n: number) => profileName(deviceKey, n) || t("mouse.page.profileN", { n });
  function pick(n: number, rule: AppRule | null) {
    from = rule;
    onselect(n);
  }

  function close(event: Event) {
    if (!opened) return;
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Escape") return;
      root?.querySelector("button")?.focus();
    } else if (root?.contains(event.target as Node)) return;
    opened = false;
  }
</script>

<svelte:window onkeydown={close} onpointerdown={close} />

{#snippet picture(rule: AppRule)}
  {#if icons[rule.app]}<img src={icons[rule.app]} alt="" />{:else}<span class="number"></span>{/if}
{/snippet}

<div class="picker" bind:this={root}>
  <button class="toggle" aria-expanded={opened} aria-label="{t('mouse.page.profilesLabel')}: {app ? app.name || app.app : title(selected)}" onclick={() => (opened = !opened)}>
    {#if app}{@render picture(app)}{:else}<span class="number">{selected}</span>{/if}
    <span class="name">{app ? app.name || app.app : title(selected)}</span>{#if unsaved(selected)}<i></i>{/if}<Icon name="down" size={16} />
  </button>
  {#if opened}
    <div class="pop">
      {#if apps && (apps.length || onapps)}
        <div class="list" role="group" aria-label={t("mouse.page.appsLabel")}>
          <h3>{t("mouse.page.appsLabel")}</h3>
          {#each apps as rule (rule.app)}
            <button class="slot" aria-pressed={app === rule} {disabled} onclick={() => pick(rule.mouse_profile!, rule)}>
              {@render picture(rule)}<span class="name">{rule.name || rule.app}</span><span class="to">{title(rule.mouse_profile!)}</span>
            </button>
          {/each}
          {#if onapps}<button class="slot add" onclick={onapps}><span class="number">+</span>{t("settings.appProfiles.addApp")}</button>{/if}
        </div>
      {/if}
      <div class="list" role="group" aria-label={t("mouse.page.profilesLabel")}>
        <h3>{t("mouse.page.profilesLabel")}</h3>
        {#each profiles as p (p.number)}
          {@const on = p.number === selected}
          {@const said = [title(p.number), p.number === active && t("mouse.page.onMouse"), unsaved(p.number) && t("mouse.page.unsaved")].filter(Boolean).join(", ")}
          <div class="entry">
            <button class="slot" class:off={!p.enabled} aria-pressed={on && !app} aria-label={said} title={said} {disabled} onclick={() => pick(p.number, null)}>
              <span class="number">{p.number}</span><span class="name">{title(p.number)}</span>
              {#if unsaved(p.number)}<i></i>{/if}
              {#if p.number === active}<span class="now">{t("mouse.page.onMouse")}</span>{/if}
            </button>
            {#if on}
              {#if p.number !== active}<button class="tiny" disabled={disabled || !p.enabled || !onactivate} onclick={onactivate}>{t("mouse.page.makeActive")}</button>{/if}
              <button class="ghost" aria-expanded={editing} aria-label={t("mouse.action.edit")} title={t("mouse.action.edit")} onclick={() => (editing = !editing)}><Icon name="edit" size={16} /></button>
            {/if}
          </div>
          {#if on && editing}<div class="edit">{@render children()}</div>{/if}
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .picker { position: relative; }
  .toggle { display: flex; align-items: center; gap: 10px; width: 270px; padding: 9px 12px; font-weight: 600; text-align: left; background: var(--panel); border-color: transparent; }
  .toggle[aria-expanded="true"] { border-color: var(--line-hover); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  img, .number { flex: none; width: 22px; height: 22px; border-radius: 5px; object-fit: contain; }
  .number { display: grid; place-items: center; font-size: 12px; font-weight: 600; color: var(--muted); background: var(--panel-3); }
  i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--warn); }

  .pop { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; display: flex; flex-direction: column; width: 320px; max-height: calc(100vh - 190px); overflow-y: auto; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 12px; box-shadow: var(--shadow-modal); }
  .list { display: flex; flex-direction: column; padding: 10px 8px; }
  .list + .list { border-top: 1px solid var(--line); }
  h3 { padding: 2px 8px 6px; font-size: 13px; font-weight: 600; color: var(--muted); }
  .entry { display: flex; align-items: center; gap: 6px; }
  .slot { display: flex; flex: 1; align-items: center; gap: 12px; min-width: 0; padding: 8px; font-weight: 500; text-align: left; background: transparent; border-color: transparent; }
  .slot:hover:not(:disabled) { background: var(--panel-2); }
  .slot[aria-pressed="true"] { color: var(--accent-2); background: var(--selection); }
  .add { color: var(--muted); }
  .off .name { opacity: .55; }
  .to { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 400; color: var(--muted); }
  .now { flex: none; font-size: 12px; color: var(--ok); }
  .entry .ghost { display: flex; padding: 8px; }
  .edit { display: flex; flex-direction: column; gap: 12px; padding: 8px 8px 14px; }
  .edit :global(input[type="text"]) { width: 100%; }
</style>
