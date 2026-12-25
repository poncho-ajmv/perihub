<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "../components/Icon.svelte";
  import Menu from "../components/Menu.svelte";
  import { appList, saveAppList } from "../lib/appList.svelte";
  import { copyText } from "../lib/clipboard";
  import { api, debounce, errorText, type AppKind, type AppProfiles, type AppRule, type DeviceStatus, type InstalledGame, type ProfilesInfo } from "../lib/api";
  import { t } from "../lib/i18n/index.svelte";
  import { logitechMouseKey, profileName } from "../lib/profileNames.svelte";

  interface Props {
    status: DeviceStatus;
  }

  let { status }: Props = $props();
  let info = $state<ProfilesInfo | null>(null);
  let profiles = $state<AppProfiles>({ enabled: false, rules: [] });
  let focused = $state<string | null>(null);
  let error = $state<string | null>(null);
  let settingUp = $state(false);
  let setupMessage = $state<string | null>(null);
  let copied = $state(false);
  /** What is installed here; null while it is being looked for. */
  let found = $state<InstalledGame[] | null>(null);
  /** The same, each in the category the user moved it to. */
  const apps = $derived(found?.map((a) => ({ ...a, kind: appList.kinds[a.app.toLowerCase()] ?? a.kind })));
  let icons = $state<Record<string, string>>({});
  /** The category on screen, once one is chosen. "hidden" is what was taken off the list. */
  let tab = $state<AppKind | "hidden" | null>(null);
  let search = $state("");
  /** What the panel at the side is about: a rule, an app without one, or the desktop. */
  let picked = $state<{ rule: number } | { id: string } | null>(null);
  /** The rule's name and program are in view. */
  let editing = $state(false);

  const KINDS: Record<AppKind, string> = $derived({
    game: t("settings.appProfiles.kind.game"),
    office: t("settings.appProfiles.kind.office"),
    design: t("settings.appProfiles.kind.design"),
    code: t("settings.appProfiles.kind.code"),
    internet: t("settings.appProfiles.kind.internet"),
    other: t("settings.appProfiles.kind.rest"),
  });
  const ORDER: AppKind[] = ["game", "office", "design", "code", "internet", "other"];

  /** An icon is only a help: without one, the name is enough. */
  function loadIcons(wanted: string[]) {
    const missing = wanted.filter((a) => a.trim() && !icons[a]);
    if (missing.length) api.appIcons(missing).then((found) => Object.assign(icons, found), () => {});
  }

  /** PeriHub's own window and the Windows desktop: never a useful rule. */
  const SELF = ["perihub", "perihub.exe", "explorer.exe"];

  const save = debounce((p: AppProfiles) => {
    api.setProfiles(p).then(() => (error = null), (e) => (error = errorText(e)));
  }, 400);

  function changed() {
    save($state.snapshot(profiles));
  }

  function load() {
    return api.profiles().then((i) => {
      info = i;
      profiles = i.profiles;
      focused = i.focused;
      if (i.support.kind !== "supported") return;
      loadIcons(i.profiles.rules.map((r) => r.app));
      look();
    }, (e) => (error = errorText(e)));
  }

  function look() {
    found = null;
    return api.installedApps($state.snapshot(appList.folders)).then((all) => {
      found = all.filter((a) => !SELF.includes(a.app.toLowerCase()));
      loadIcons(found.map((a) => a.app));
    }, () => (found = []));
  }

  async function scan() {
    try {
      const folder = await api.chooseFolder();
      if (!folder) return;
      if (!appList.folders.includes(folder)) appList.folders.push(folder);
      saveAppList();
      await look();
    } catch (e) {
      error = errorText(e);
    }
  }

  function forget(folder: string) {
    appList.folders = appList.folders.filter((f) => f !== folder);
    saveAppList();
    look();
  }

  /** E.g. on GNOME: installs and enables PeriHub's Shell extension. */
  async function setUp() {
    settingUp = true;
    error = null;
    try {
      setupMessage = await api.setupFocus();
      await load();
    } catch (e) {
      error = errorText(e);
    } finally {
      settingUp = false;
    }
  }

  async function copyCommand(command: string) {
    try {
      await copyText(command);
      error = null;
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      error = t("settings.appProfiles.copyFailed");
    }
  }

  onMount(() => {
    load();
    const unlisten = api.onFocus((app) => {
      focused = app;
      if (info && app && !SELF.includes(app)) info.recent = [app, ...info.recent.filter((a) => a !== app)].slice(0, 12);
    });
    return () => {
      // An edit made just before leaving the page is saved too.
      save.flush();
      unlisten.then((fn) => fn());
    };
  });

  const recentApps = $derived((info?.recent ?? []).filter((a) => !SELF.includes(a)));
  const mouse = $derived(status.mouse);
  const mouseKey = $derived(mouse && typeof mouse.product_id === "number" ? logitechMouseKey(mouse.product_id) : "");
  /** A tested memory format, through any connection: over Bluetooth too, where the core only calls it tested when it
   * changes the mouse (issue #43). */
  const mouseControllable = $derived(!!mouse && mouse.verified);
  const mouseProfiles = $derived(mouseControllable ? mouse!.onboard.profile_count : 0);
  const profileEnabled = (n: number) => mouse?.enabled_profiles?.[n - 1] ?? true;
  const usesDisabledProfile = $derived(
    mouseControllable && [profiles.other_mouse_profile, ...profiles.rules.map((r) => r.mouse_profile)].some((n) => n && !profileEnabled(n)),
  );

  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const ruleOf = (app: string) => profiles.rules.findIndex((r) => same(r.app, app));

  /** The installed app of a rule, unless two share its program. */
  function installed(app: string) {
    const found = (apps ?? []).filter((a) => same(a.app, app));
    return found.length === 1 ? found[0] : undefined;
  }
  const nameOf = (rule: AppRule) => rule.name || installed(rule.app)?.name || rule.app || t("settings.appProfiles.appOrGame");
  const kindOf = (rule: AppRule): AppKind => rule.kind ?? installed(rule.app)?.kind ?? "other";

  const byName = (a: InstalledGame, b: InstalledGame) => a.name.localeCompare(b.name);
  const withoutRule = $derived((apps ?? []).filter((a) => ruleOf(a.app) < 0).sort(byName));
  const isHidden = (a: InstalledGame) => !!appList.hidden[a.app.toLowerCase()];
  const free = $derived(withoutRule.filter((a) => !isHidden(a)));
  const hiddenApps = $derived(withoutRule.filter(isHidden));
  const kinds = $derived(ORDER.filter((k) => free.some((a) => a.kind === k)));
  const at = $derived(tab === "hidden" ? (hiddenApps.length ? tab : kinds[0]) : tab && kinds.includes(tab) ? tab : kinds[0]);
  const query = $derived(search.trim().toLowerCase());
  const matches = (name: string, app: string) => name.toLowerCase().includes(query) || app.toLowerCase().includes(query);
  /** A search looks in every category. */
  const shown = $derived(query ? free.filter((a) => matches(a.name, a.app)) : at === "hidden" ? hiddenApps : free.filter((a) => a.kind === at));
  /** Used lately, and in no list: the way to add an app that nothing here finds. */
  const unlisted = $derived(recentApps.filter((a) => ruleOf(a) < 0 && !withoutRule.some((w) => same(w.app, a))).slice(0, 3));

  const idOf = (a: InstalledGame) => a.launcher + a.app + a.name;
  const rule = $derived(picked && "rule" in picked ? profiles.rules[picked.rule] : undefined);
  const app = $derived.by(() => {
    const id = picked && "id" in picked ? picked.id : null;
    return id === null ? undefined : withoutRule.find((a) => idOf(a) === id);
  });
  const title = $derived(rule ? nameOf(rule) : (app?.name ?? t("settings.appProfiles.outside")));
  const slot = $derived(rule ? rule.mouse_profile : app ? null : profiles.other_mouse_profile);

  function hide(a: InstalledGame, hidden: boolean) {
    if (hidden) appList.hidden[a.app.toLowerCase()] = true;
    else delete appList.hidden[a.app.toLowerCase()];
    saveAppList();
    if (picked && "id" in picked && picked.id === idOf(a)) picked = null;
  }

  /** What a rule keeps of an installed app. */
  const keep = (a: InstalledGame) => ({ app: a.app, name: a.name, kind: a.kind, path: a.exe ?? undefined, folder: a.folder ?? undefined });

  /** The rule of an app, made if it has none, and shown in the panel. */
  function ruleFor(program: string, from?: InstalledGame): AppRule {
    let i = ruleOf(program);
    if (i < 0) i = profiles.rules.push({ ...(from ? keep(from) : { app: program }), lighting: null, mouse_profile: null }) - 1;
    loadIcons([program]);
    picked = { rule: i };
    editing = !program;
    return profiles.rules[i];
  }

  function setMouse(n: number | null) {
    if (app) ruleFor(app.app, installed(app.app)).mouse_profile = n;
    else if (!rule) profiles.other_mouse_profile = n;
    // An app of the list with nothing left to do goes back to the list.
    else if (n === null && !rule.lighting && installed(rule.app)) return removeRule(profiles.rules.indexOf(rule));
    else rule.mouse_profile = n;
    changed();
  }

  function setLighting(preset: string | null) {
    const target = rule ?? (app && ruleFor(app.app, installed(app.app)));
    if (!target) return;
    target.lighting = preset;
    changed();
  }

  function setKind(to: AppKind) {
    if (rule) {
      rule.kind = to;
      changed();
    } else if (app) {
      appList.kinds[app.app.toLowerCase()] = to;
      saveAppList();
    }
  }

  function add(program: string, from?: InstalledGame) {
    ruleFor(program, from);
    changed();
  }

  /** Asks for a program's file: for a new rule, or for the one given. */
  async function choose(target?: AppRule) {
    try {
      const chosen = await api.chooseApp();
      if (!chosen) return;
      if (!target) return add(chosen.app, chosen);
      Object.assign(target, keep(chosen));
      loadIcons([chosen.app]);
      changed();
    } catch (e) {
      error = errorText(e);
    }
  }

  const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  /** The mouse profile the user named after this game. */
  function suggested(a: InstalledGame) {
    if (a.kind !== "game" || !mouseKey) return undefined;
    const game = letters(a.name);
    return Array.from({ length: mouseProfiles }, (_, i) => i + 1).find((n) => {
      const name = letters(profileName(mouseKey, n));
      return profileEnabled(n) && name.length > 3 && game.length > 3 && (game.includes(name) || name.includes(game));
    });
  }

  function profileLabel(n: number): string {
    const base = (mouseKey && profileName(mouseKey, n)) || t("settings.appProfiles.profile", { n });
    return profileEnabled(n) ? base : t("settings.appProfiles.profileDisabled", { profile: base });
  }

  function removeRule(i: number) {
    profiles.rules.splice(i, 1);
    picked = null;
    changed();
  }

  const value = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
</script>

{#snippet picture(app: string, name: string)}
  {#if icons[app]}<img class="icon" src={icons[app]} alt="" />{:else}<span class="icon none" aria-hidden="true">{name[0]?.toUpperCase()}</span>{/if}
{/snippet}

{#snippet tile(program: string, name: string, on: boolean, open: () => void, note: string | null, remove: string, onremove: () => void)}
  <li class="tile">
    <button class="open" aria-pressed={on} title={program} onclick={open}>
      {@render picture(program, name)}
      <span class="name">{name}</span>
      {#if note}<span class="slot">{note}</span>{/if}
    </button>
    <button class="ghost off" aria-label={remove} title={remove} onclick={onremove}><Icon name="close" size={14} /></button>
  </li>
{/snippet}

<header class="page-head">
  <h1 class="grow">{t("settings.appProfiles.title")}</h1>
  {#if info?.support.kind === "supported"}
    <label class="master">
      <span>{t("settings.appProfiles.switch")}</span>
      <input type="checkbox" class="switch big" bind:checked={profiles.enabled} onchange={changed} />
    </label>
  {/if}
</header>

<div class="col gap">

  {#if error}<div class="notice error" role="alert">{error}</div>{/if}

  {#if info}
    {#if setupMessage}<div class="notice info">{setupMessage}</div>{/if}
    {#if info.support.kind === "unsupported"}
      {#if !setupMessage}<div class="notice info">{info.support.reason}</div>{/if}
    {:else if info.support.kind === "setup"}
      <div class="card col">
        <p>{info.support.reason}</p>
        <div class="row">
          <button onclick={setUp} disabled={settingUp}>{info.support.action}</button>
        </div>
      </div>
    {:else if info.support.kind === "host_command"}
      {@const command = info.support.command}
      <div class="card col">
        <p>{info.support.reason}</p>
        <code class="command">{command}</code>
        <div class="row">
          <button onclick={() => copyCommand(command)}>{copied ? t("settings.testReport.copied") : t("settings.appProfiles.copyCommand")}</button>
        </div>
      </div>
    {:else}
      {@const windows = info.support.desktop === "Windows"}
      <div class="page">
        <div class="main">
          <section>
            <h2>{t("settings.appProfiles.withProfile")}</h2>
            <ul class="grid">
              <li class="tile">
                <button class="open" aria-pressed={!rule && !app} onclick={() => (picked = null)}>
                  <span class="icon none"><Icon name="mouse" /></span>
                  <span class="name">{t("settings.appProfiles.outside")}</span>
                  <span class="slot">{profiles.other_mouse_profile ? profileLabel(profiles.other_mouse_profile) : t("settings.appProfiles.goBack")}</span>
                </button>
              </li>
              {#each profiles.rules as r, i (i)}
                {@const name = nameOf(r)}
                {@render tile(r.app, name, r === rule, () => (picked = { rule: i }), r.mouse_profile ? profileLabel(r.mouse_profile) : (r.lighting ?? t("settings.appProfiles.dontChange")),
                  `${t("settings.appProfiles.removeRule")}: ${name}`, () => removeRule(i))}
              {/each}
            </ul>
          </section>

          <section>
            <div class="bar">
              <h2>{t("settings.appProfiles.addProfile")}</h2>
              <input type="search" placeholder={t("settings.appProfiles.search")} aria-label={t("settings.appProfiles.search")} bind:value={search} />
              <Menu id="add-app" label={t("settings.appProfiles.addApp")}>
                {#snippet children(close)}
                  {#if windows}
                    <button onclick={() => { close(); choose(); }}>{t("settings.appProfiles.browse")}</button>
                    <button onclick={() => { close(); scan(); }}>{t("settings.appProfiles.scan")}</button>
                  {:else}
                    <button onclick={() => { close(); add(""); }}>{t("settings.appProfiles.appOrGame")}</button>
                  {/if}
                  {#each unlisted as recent (recent)}
                    <button onclick={() => { close(); add(recent); }}>{recent}</button>
                  {/each}
                  <button onclick={() => { close(); look(); }}>{t("settings.appProfiles.again")}</button>
                {/snippet}
              </Menu>
            </div>
            {#if !apps}
              <p class="loading">{t("settings.appProfiles.looking")}</p>
            {:else}
              <div class="tabs" role="group" aria-label={t("settings.appProfiles.category")}>
                {#each kinds as k (k)}
                  <button aria-pressed={!query && at === k} onclick={() => { tab = k; search = ""; }}>{KINDS[k]} <span>{free.filter((a) => a.kind === k).length}</span></button>
                {/each}
                {#if hiddenApps.length}
                  <button aria-pressed={!query && at === "hidden"} onclick={() => { tab = "hidden"; search = ""; }}>{t("settings.appProfiles.hidden")} <span>{hiddenApps.length}</span></button>
                {/if}
              </div>
              {#if shown.length}
                <ul class="grid">
                  {#each shown as a (idOf(a))}
                    {#if isHidden(a)}
                      <li class="tile">
                        <button class="open" aria-label={`${t("settings.appProfiles.show")}: ${a.name}`} onclick={() => hide(a, false)}>
                          {@render picture(a.app, a.name)}<span class="name">{a.name}</span><span class="slot">{t("settings.appProfiles.show")}</span>
                        </button>
                      </li>
                    {:else}
                      {@render tile(a.app, a.name, a === app, () => (picked = { id: idOf(a) }), null, t("settings.appProfiles.hide", { name: a.name }), () => hide(a, true))}
                    {/if}
                  {/each}
                </ul>
              {:else}
                <p class="muted small">{t("settings.appProfiles.noMatch")}</p>
              {/if}
            {/if}
            {#if appList.folders.length}
              <p class="folders muted small">{t("settings.appProfiles.folders")}
                {#each appList.folders as folder (folder)}
                  <span>{folder}<button class="ghost" aria-label={t("settings.appProfiles.forget", { folder })} title={t("settings.appProfiles.forget", { folder })} onclick={() => forget(folder)}><Icon name="close" size={12} /></button></span>
                {/each}
              </p>
            {/if}
          </section>
        </div>

        <section class="side" aria-label={title}>
          <div class="who">
            {#if rule || app}{@render picture((rule ?? app)!.app, title)}{:else}<span class="icon none"><Icon name="mouse" /></span>{/if}
            <div>
              <h2>{title}</h2>
              {#if rule || app}
                <select class="category" aria-label={`${t("settings.appProfiles.category")}: ${title}`} value={rule ? kindOf(rule) : app!.kind} onchange={(e) => setKind(value(e) as AppKind)}>
                  {#each ORDER as k (k)}<option value={k}>{KINDS[k]}</option>{/each}
                </select>
              {:else}
                <p class="muted small">{t("settings.appProfiles.outsideNote")}</p>
              {/if}
            </div>
          </div>

          {#if mouseProfiles}
            {@const n = app && suggested(app)}
            <fieldset>
              <legend>{t("settings.appProfiles.colMouse")}</legend>
              {#if n}<button class="suggest" onclick={() => setMouse(n)}>{t("settings.appProfiles.use", { profile: profileLabel(n) })}</button>{/if}
              {#each [null, ...Array.from({ length: mouseProfiles }, (_, i) => i + 1)] as p (p)}
                <label class:on={(slot ?? null) === p}>
                  <input type="radio" name="mouse-profile" checked={(slot ?? null) === p} disabled={p !== null && !profileEnabled(p)} onchange={() => setMouse(p)} />
                  {p ? profileLabel(p) : rule || app ? t("settings.appProfiles.noProfile") : t("settings.appProfiles.goBack")}
                </label>
              {/each}
            </fieldset>
          {/if}
          {#if usesDisabledProfile}<p class="muted small">{t("settings.appProfiles.disabledSkipped")}</p>{/if}
          {#if mouse && !mouseControllable}
            <p class="muted small">
              {mouse.bluetooth !== null ? t("settings.appProfiles.bluetooth", { model: mouse.model }) : t("settings.appProfiles.untested", { model: mouse.model })}
            </p>
          {/if}

          {#if (rule || app) && (info.presets.length || rule?.lighting)}
            <label class="field">{t("settings.appProfiles.colLighting")}
              <select value={rule?.lighting ?? ""} onchange={(e) => setLighting(value(e) || null)}>
                <option value="">{t("settings.appProfiles.dontChange")}</option>
                {#each info.presets as preset (preset)}<option value={preset}>{preset}</option>{/each}
              </select>
            </label>
          {/if}

          {#if rule}
            {@const edited = rule}
            <details bind:open={editing}>
              <summary>{t("settings.appProfiles.edit", { name: title })}</summary>
              <label class="field">{t("settings.appProfiles.name")}
                <input value={edited.name ?? installed(edited.app)?.name ?? ""} oninput={(e) => { edited.name = value(e); changed(); }} />
              </label>
              <label class="field">{t("settings.appProfiles.program")}
                <input list="recent-apps" placeholder={windows ? "game.exe" : t("settings.appProfiles.windowClass2")} value={edited.app}
                  oninput={(e) => { edited.app = value(e); edited.path = edited.folder = undefined; changed(); }} onblur={() => loadIcons([edited.app])} />
              </label>
              <datalist id="recent-apps">
                {#each recentApps as recent (recent)}<option value={recent}></option>{/each}
              </datalist>
              {#if windows}<button onclick={() => choose(edited)}>{t("settings.appProfiles.browse")}</button>{/if}
              <p class="muted small">
                {t("settings.appProfiles.focus.a")}<code>{focused ?? t("settings.appProfiles.none")}</code>
                {windows ? t("settings.appProfiles.exeName") : t("settings.appProfiles.windowClass")}
                {installed(edited.app)?.note ?? ""}
              </p>
            </details>
            <button class="ghost wide" onclick={() => removeRule(profiles.rules.indexOf(edited))}>{t("settings.appProfiles.removeRule")}</button>
          {:else if app}
            {@const a = app}
            <button class="ghost wide" onclick={() => hide(a, true)}>{t("settings.appProfiles.hide", { name: a.name })}</button>
          {/if}
        </section>
      </div>
    {/if}
  {:else if !error}
    <p class="loading">{t("settings.appProfiles.reading")}</p>
  {/if}
</div>

<style>
  .gap { gap: 16px; }
  .command { user-select: all; overflow-wrap: anywhere; }
  code { color: var(--text); overflow-wrap: anywhere; }

  .page { display: grid; grid-template-columns: minmax(0, 1fr) 280px; gap: 28px; align-items: start; }
  .main { display: flex; flex-direction: column; gap: 32px; min-width: 0; }
  h2 { margin: 0; font-size: 17px; }

  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)); gap: 10px; margin: 12px 0 0; padding: 0; list-style: none; }
  .tile { position: relative; display: flex; }
  .open {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 128px;
    padding: 16px 8px 12px;
    border-color: transparent;
    border-radius: var(--radius);
    background: var(--panel);
    font-weight: 500;
    text-align: center;
  }
  .open:hover { background: var(--panel-2); }
  .open[aria-pressed="true"] { border-color: var(--accent); background: var(--panel-2); }
  .icon { width: 44px; height: 44px; flex: none; }
  .icon.none { display: grid; place-items: center; border-radius: var(--radius-sm); background: var(--panel-3); font-size: 18px; }
  .name { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; font-size: 13px; line-height: 1.3; overflow-wrap: anywhere; }
  .slot { max-width: 100%; margin-top: auto; overflow: hidden; color: var(--accent-2); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }

  /* The cross waits until the app is pointed at or reached with the keyboard: there are dozens. */
  .off { position: absolute; top: 4px; right: 4px; padding: 6px; }
  @media (hover: hover) {
    .off { opacity: 0; }
    .tile:is(:hover, :focus-within) .off { opacity: 1; }
  }

  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; }
  .bar input { flex: 1; min-width: 150px; max-width: 340px; margin-left: auto; }
  .bar :global(.pop) { right: 0; left: auto; }

  .tabs { display: flex; flex-wrap: wrap; gap: 0 15px; margin-top: 10px; border-bottom: 1px solid var(--line); }
  .tabs button { padding: 10px 0; border: none; border-bottom: 2px solid transparent; border-radius: 0; background: none; color: var(--muted); font-size: 13px; }
  .tabs button[aria-pressed="true"] { border-color: var(--accent); color: var(--text); }
  .tabs span { color: var(--faint); font-size: 12px; font-weight: 400; }

  .folders { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 16px 0 0; }
  .folders span { display: inline-flex; align-items: center; color: var(--text); overflow-wrap: anywhere; }
  .folders button { padding: 6px; }

  .side { position: sticky; top: 20px; display: flex; flex-direction: column; gap: 18px; min-width: 0; padding: 20px; border-radius: 14px; background: var(--panel); }
  .side > p { margin: 0; }
  .who { display: flex; align-items: center; gap: 14px; }
  .who .icon { width: 56px; height: 56px; }
  .who div { min-width: 0; }
  .who h2 { line-height: 1.25; overflow-wrap: anywhere; }
  .who p { margin: 4px 0 0; }
  /* Reads as a line of text until it is pointed at. */
  .category { width: auto; max-width: 100%; margin: 2px 0 0 -6px; padding: 2px 26px 2px 6px; border-color: transparent; background-color: transparent; color: var(--muted); font-size: 13px; }
  .category:hover { border-color: var(--line-strong); color: var(--text); }

  fieldset { min-width: 0; margin: 0; padding: 0; border: none; }
  legend { margin-bottom: 8px; padding: 0; color: var(--muted); font-size: 14px; font-weight: 600; }
  fieldset label { display: flex; align-items: center; gap: 12px; min-height: 42px; padding: 4px 10px; border-radius: var(--radius-sm); cursor: pointer; overflow-wrap: anywhere; }
  fieldset label:hover { background: var(--panel-2); }
  fieldset label.on { background: var(--selection); color: var(--accent-2); font-weight: 600; }
  fieldset label:has(:disabled) { color: var(--faint); cursor: default; }
  fieldset input { flex: none; accent-color: var(--accent); }
  .suggest { width: 100%; margin-bottom: 8px; border-color: var(--accent); }

  .field { display: flex; flex-direction: column; gap: 6px; color: var(--muted); font-size: 13px; }
  .field :is(input, select) { width: 100%; min-width: 0; }
  details > :global(* + *) { margin-top: 12px; }
  summary { color: var(--muted); font-size: 13px; cursor: pointer; overflow-wrap: anywhere; }
  .wide { width: 100%; }

  @media (max-width: 1000px) { .page { grid-template-columns: minmax(0, 1fr) 240px; gap: 18px; } .side { padding: 16px; } }
</style>
