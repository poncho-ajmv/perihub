<script lang="ts">
  // The profiles of the mouse, each with the games that switch to it, in a list under the name of the one on screen.
  import { onMount, type Snippet } from "svelte";
  import { ruleFor } from "../lib/appList.svelte";
  import { api, errorText, type AppProfiles, type InstalledGame, type MouseProfile } from "../lib/api";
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
    /** Opens the page with every app. */
    onmanage?: () => void;
    /** The settings of the selected profile. */
    children: Snippet;
  }

  let { deviceKey, profiles, active, selected, unsaved, disabled, open = false, onselect, onmanage, children }: Props = $props();
  // svelte-ignore state_referenced_locally
  let opened = $state(open);
  let root = $state<HTMLElement>();
  let apps = $state<AppProfiles | null>(null);
  let installed = $state<InstalledGame[]>([]);
  let icons = $state<Record<string, string>>({});
  let error = $state<string | null>(null);

  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const loadIcons = (wanted: string[]) => wanted.length && api.appIcons(wanted).then((found) => Object.assign(icons, found), () => {});

  onMount(() => {
    api.profiles?.()?.then((i) => {
      if (i.support.kind !== "supported") return;
      apps = i.profiles;
      loadIcons(i.profiles.rules.filter((r) => r.mouse_profile).map((r) => r.app));
    }, () => {});
  });
  // Looking for what is installed takes a moment: only once the list is open.
  $effect(() => {
    if (opened && apps && !installed.length) api.installedApps().then((all) => (installed = all), () => {});
  });

  const rulesOf = (n: number) => (apps?.rules ?? []).filter((r) => r.mouse_profile === n);
  const nameOf = (r: { app: string; name?: string }) => r.name || installed.find((a) => same(a.app, r.app))?.name || r.app;
  const title = (n: number) => profileName(deviceKey, n) || rulesOf(n).map(nameOf).join(", ") || t("mouse.page.profileN", { n });
  const free = $derived(installed
    .filter((a) => !rulesOf(selected).some((r) => same(r.app, a.app)))
    .sort((a, b) => Number(b.kind === "game") - Number(a.kind === "game") || a.name.localeCompare(b.name)));

  /** Gives an app to a profile, or takes it away (null). */
  async function give(app: string, mouse_profile: number | null) {
    if (!apps) return;
    const next = $state.snapshot(apps) as AppProfiles;
    const at = next.rules.findIndex((r) => same(r.app, app));
    const found = installed.find((a) => same(a.app, app));
    // The first one turns the switching on: without it the choice would do nothing.
    if (!next.rules.length) next.enabled = true;
    if (at < 0) next.rules.push({ ...(found ? ruleFor(found) : { app }), lighting: null, mouse_profile });
    else if (mouse_profile || next.rules[at].lighting) next.rules[at].mouse_profile = mouse_profile;
    else next.rules.splice(at, 1);
    try {
      await api.setProfiles(next);
      apps = next;
      error = null;
      if (mouse_profile) loadIcons([app]);
    } catch (e) {
      error = errorText(e);
    }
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

{#snippet picture(n: number)}
  {@const icon = rulesOf(n).map((r) => icons[r.app]).find(Boolean)}
  {#if icon}<img src={icon} alt="" />{:else}<span class="number" aria-hidden="true">{n}</span>{/if}
{/snippet}

<div class="picker" bind:this={root}>
  <button class="toggle" aria-expanded={opened} aria-label="{t('mouse.page.profilesLabel')}: {title(selected)}" onclick={() => (opened = !opened)}>
    {@render picture(selected)}<span class="name">{title(selected)}</span>{#if unsaved(selected)}<i></i>{/if}<Icon name="down" size={16} />
  </button>
  {#if opened}
    <div class="pop">
      <div class="list" role="group" aria-label={t("mouse.page.profilesLabel")}>
        {#each profiles as p (p.number)}
          {@const said = [title(p.number), p.number === active && t("mouse.page.onMouse"), unsaved(p.number) && t("mouse.page.unsaved")].filter(Boolean).join(", ")}
          <button class="slot" class:off={!p.enabled} aria-pressed={p.number === selected} aria-label={said} title={said} {disabled} onclick={() => onselect(p.number)}>
            {@render picture(p.number)}<span class="name">{title(p.number)}</span>
            {#if unsaved(p.number)}<i></i>{/if}
            {#if p.number === active}<span class="now">{t("mouse.page.onMouse")}</span>{/if}
          </button>
        {/each}
      </div>
      <div class="edit">
        {#if apps}
          {#if rulesOf(selected).length}
            <div class="apps">
              {#each rulesOf(selected) as r (r.app)}
                <span class="app">{#if icons[r.app]}<img src={icons[r.app]} alt="" />{/if}{nameOf(r)}
                  <button class="ghost" aria-label="{t('mouse.editor.remove')}: {nameOf(r)}" onclick={() => give(r.app, null)}><Icon name="close" size={12} /></button></span>
              {/each}
            </div>
          {/if}
          <select aria-label={t("settings.appProfiles.addApp")} value="" onchange={(e) => { const el = e.currentTarget; if (el.value) give(el.value, selected); el.value = ""; }}>
            <option value="">{t("settings.appProfiles.addApp")}</option>
            {#each free as a, i (i)}<option value={a.app}>{a.name}</option>{/each}
          </select>
          {#if error}<p class="notice error" role="alert">{error}</p>{/if}
        {/if}
        {@render children()}
      </div>
      {#if onmanage}<button class="manage" onclick={onmanage}>{t("settings.appProfiles.title")}</button>{/if}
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
  .list { display: flex; flex-direction: column; padding: 6px; }
  .slot { display: flex; align-items: center; gap: 12px; padding: 10px; font-weight: 500; text-align: left; background: transparent; border-color: transparent; }
  .slot:hover:not(:disabled) { background: var(--panel-2); }
  .slot[aria-pressed="true"] { color: var(--accent-2); background: var(--selection); }
  .off .name { opacity: .55; }
  .now { flex: none; font-size: 12px; color: var(--ok); }

  .edit { display: flex; flex-direction: column; gap: 14px; padding: 16px; border-top: 1px solid var(--line); }
  .edit select, .edit :global(input[type="text"]) { width: 100%; }
  .apps { display: flex; flex-wrap: wrap; gap: 6px; }
  .app { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 4px 3px 8px; font-size: 13px; background: var(--panel-3); border-radius: var(--radius-sm); }
  .app img { width: 16px; height: 16px; }
  .app button { display: flex; padding: 4px; }
  .manage { flex: none; padding: 13px; font-weight: 600; background: transparent; border: 0 solid var(--line); border-top-width: 1px; border-radius: 0; }
  .manage:hover:not(:disabled) { background: var(--panel-2); }
</style>
