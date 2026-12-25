<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "../components/Icon.svelte";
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
  let kind = $state<AppKind | "all">("all");
  let search = $state("");
  /** The rule whose name, category and program are being changed. */
  let editing = $state<number | null>(null);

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
      loadIcons([...i.profiles.rules.map((r) => r.app), ...i.recent.slice(0, 2)]);
      api.installedApps().then((all) => {
        found = all.filter((a) => !SELF.includes(a.app.toLowerCase()));
        loadIcons(found.map((a) => a.app));
      }, () => (found = []));
    }, (e) => (error = errorText(e)));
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

  const shown = (name: string, app: string, k: AppKind) => {
    const q = search.trim().toLowerCase();
    return (kind === "all" || kind === k) && (!q || name.toLowerCase().includes(q) || app.toLowerCase().includes(q));
  };
  /** A rule being changed stays on the page whatever the filter says. */
  const shownRules = $derived(
    profiles.rules.map((rule, i) => ({ rule, i })).filter(({ rule, i }) => i === editing || shown(nameOf(rule), rule.app, kindOf(rule))),
  );
  const withoutRule = $derived((apps ?? []).filter((a) => ruleOf(a.app) < 0).sort((a, b) => a.name.localeCompare(b.name)));
  const isHidden = (a: InstalledGame) => !!appList.hidden[a.app.toLowerCase()];
  const free = $derived(withoutRule.filter((a) => !isHidden(a)));
  const shownFree = $derived(free.filter((a) => shown(a.name, a.app, a.kind)));
  const shownHidden = $derived(withoutRule.filter((a) => isHidden(a) && shown(a.name, a.app, a.kind)));

  /** Only the games start open. What is searched or filtered is always in view. */
  const forced = $derived(kind !== "all" || !!search.trim());
  const isOpen = (group: string) => (forced && group !== "hidden") || (appList.open[group] ?? group === "game");
  function toggle(group: string) {
    appList.open[group] = !isOpen(group);
    saveAppList();
  }
  function hide(app: string, hidden: boolean) {
    if (hidden) appList.hidden[app.toLowerCase()] = true;
    else delete appList.hidden[app.toLowerCase()];
    saveAppList();
  }
  function move(app: string, to: AppKind) {
    appList.kinds[app.toLowerCase()] = to;
    saveAppList();
  }
  const kinds = $derived(ORDER.filter((k) => free.some((a) => a.kind === k) || profiles.rules.some((r) => kindOf(r) === k)));
  const last = $derived(recentApps[0]);

  /** What a rule keeps of an installed app. */
  const keep = (a: InstalledGame) => ({ app: a.app, name: a.name, kind: a.kind, path: a.exe ?? undefined, folder: a.folder ?? undefined });

  function assign(app: string, mouse_profile: number | null) {
    const i = ruleOf(app);
    const found = installed(app);
    if (i >= 0) profiles.rules[i].mouse_profile = mouse_profile;
    else profiles.rules.push({ ...(found ? keep(found) : { app }), lighting: null, mouse_profile });
    changed();
  }

  function addApp() {
    const app = recentApps.find((a) => ruleOf(a) < 0) ?? "";
    assign(app, null);
    loadIcons([app]);
    editing = profiles.rules.length - 1;
  }

  async function choose(rule: AppRule) {
    try {
      const chosen = await api.chooseApp();
      if (!chosen) return;
      Object.assign(rule, keep(chosen));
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
    const customName = mouseKey ? profileName(mouseKey, n) : "";
    const base = customName ? t("settings.appProfiles.profileNamed", { n, name: customName }) : t("settings.appProfiles.profile", { n });
    return profileEnabled(n) ? base : t("settings.appProfiles.profileDisabled", { profile: base });
  }

  function removeRule(i: number) {
    profiles.rules.splice(i, 1);
    editing = null;
    changed();
  }

  const value = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
</script>

{#snippet picture(app: string)}
  {#if icons[app]}<img class="icon" src={icons[app]} alt="" />{:else}<span class="icon none"></span>{/if}
{/snippet}

{#snippet mousePicker(chosen: number | null | undefined, name: string, empty: string, pick: (n: number | null) => void)}
  <select aria-label={`${t("settings.appProfiles.colMouse")}: ${name}`} value={chosen ? String(chosen) : ""} disabled={!mouseProfiles}
    onchange={(e) => pick(value(e) ? Number(value(e)) : null)}>
    <option value="">{empty}</option>
    {#each Array.from({ length: mouseProfiles }, (_, n) => n + 1) as n (n)}
      <option value={String(n)} disabled={!profileEnabled(n)}>{profileLabel(n)}</option>
    {/each}
  </select>
{/snippet}

{#snippet kindPicker(chosen: AppKind, name: string, pick: (k: AppKind) => void)}
  <select class="category" aria-label={`${t("settings.appProfiles.category")}: ${name}`} value={chosen} onchange={(e) => pick(value(e) as AppKind)}>
    {#each ORDER as k (k)}<option value={k}>{KINDS[k]}</option>{/each}
  </select>
{/snippet}

{#snippet groupHead(group: string, label: string, count: number)}
  <button class="group" aria-expanded={isOpen(group)} disabled={forced && group !== "hidden"} onclick={() => toggle(group)}>
    <span class="arrow" aria-hidden="true"></span>{label} <span class="muted small">{count}</span>
  </button>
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

<p class="lead">
  {t("settings.appProfiles.lead")}
</p>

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
      {#if last}
        {@const at = ruleOf(last)}
        {@const name = at < 0 ? (installed(last)?.name ?? last) : nameOf(profiles.rules[at])}
        <section>
          <h2>{t("settings.appProfiles.last")}</h2>
          <div class="card item last">
            {@render picture(last)}
            <span class="name"><strong>{name}</strong></span>
            {@render mousePicker(at < 0 ? null : profiles.rules[at].mouse_profile, name, t("settings.appProfiles.choose"), (n) => assign(last, n))}
          </div>
        </section>
      {/if}

      <div class="row wrap tools">
        <input class="grow" type="search" placeholder={t("settings.appProfiles.search")} aria-label={t("settings.appProfiles.search")} bind:value={search} />
        <button onclick={addApp}>{t("settings.appProfiles.addApp")}</button>
      </div>
      {#if kinds.length > 1}
        <div class="row wrap" role="group" aria-label={t("settings.appProfiles.category")}>
          <button class="kind" aria-pressed={kind === "all"} onclick={() => (kind = "all")}>{t("settings.appProfiles.kind.all")}</button>
          {#each kinds as k (k)}
            <button class="kind" aria-pressed={kind === k} onclick={() => (kind = k)}>{KINDS[k]}</button>
          {/each}
        </div>
      {/if}

      <section>
        <h2>{t("settings.appProfiles.withProfile")} <span class="muted small">{shownRules.length}</span></h2>
        {#if !profiles.rules.length}
          <p class="empty">{t("settings.appProfiles.noProfiles")}</p>
        {:else if !shownRules.length}
          <p class="muted small">{t("settings.appProfiles.noMatch")}</p>
        {:else}
          <ul class="card list">
            {#each shownRules as { rule, i } (i)}
              {@const name = nameOf(rule)}
              <li>
                <div class="item">
                  {@render picture(rule.app)}
                  <span class="name"><strong title={rule.app}>{name}</strong>{@render kindPicker(kindOf(rule), name, (k) => { rule.kind = k; changed(); })}</span>
                  <div class="controls">
                  {#if info.presets.length || rule.lighting}
                    <select aria-label={`${t("settings.appProfiles.colLighting")}: ${name}`} value={rule.lighting ?? ""} onchange={(e) => { rule.lighting = value(e) || null; changed(); }}>
                      <option value="">{t("settings.appProfiles.colLighting")}</option>
                      {#each info.presets as preset (preset)}
                        <option value={preset}>{preset}</option>
                      {/each}
                    </select>
                  {/if}
                  {@render mousePicker(rule.mouse_profile, name, t("settings.appProfiles.dontChange"), (n) => { rule.mouse_profile = n; changed(); })}
                  <button class="ghost" aria-label={t("settings.appProfiles.edit", { name })} title={t("settings.appProfiles.edit", { name })} aria-expanded={editing === i}
                    onclick={() => (editing = editing === i ? null : i)}><Icon name="edit" /></button>
                  <button class="ghost" aria-label={`${t("settings.appProfiles.removeRule")}: ${name}`} title={t("settings.appProfiles.removeRule")} onclick={() => removeRule(i)}><Icon name="close" /></button>
                  </div>
                </div>
                {#if editing === i}
                  <div class="edit">
                    <label>{t("settings.appProfiles.name")}
                      <input value={rule.name ?? installed(rule.app)?.name ?? ""} oninput={(e) => { rule.name = value(e); changed(); }} />
                    </label>
                    <label>{t("settings.appProfiles.program")}
                      <input list="recent-apps" placeholder={info.support.desktop === "Windows" ? "game.exe" : t("settings.appProfiles.windowClass2")} value={rule.app}
                        oninput={(e) => { rule.app = value(e); rule.path = rule.folder = undefined; changed(); }} onblur={() => loadIcons([rule.app])} />
                    </label>
                    {#if info.support.desktop === "Windows"}<button onclick={() => choose(rule)}>{t("settings.appProfiles.browse")}</button>{/if}
                    <button class="primary" onclick={() => (editing = null)}>{t("settings.appProfiles.done")}</button>
                    <p class="muted small">
                      {t("settings.appProfiles.focus.a")}<code>{focused ?? t("settings.appProfiles.none")}</code>
                      {info.support.desktop === "Windows" ? t("settings.appProfiles.exeName") : t("settings.appProfiles.windowClass")}
                      {installed(rule.app)?.note ?? ""}
                    </p>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
          <datalist id="recent-apps">
            {#each recentApps as app (app)}<option value={app}></option>{/each}
          </datalist>
        {/if}
        <div class="card item outside">
          <span class="name"><strong>{t("settings.appProfiles.outside")}</strong><span class="muted small">{t("settings.appProfiles.outsideNote")}</span></span>
          {@render mousePicker(profiles.other_mouse_profile, t("settings.appProfiles.outside"), t("settings.appProfiles.goBack"), (n) => { profiles.other_mouse_profile = n; changed(); })}
        </div>
        {#if !info.presets.length}
          <p class="muted small">{t("settings.appProfiles.needPreset")}</p>
        {/if}
        {#if usesDisabledProfile}
          <p class="muted small">
            {t("settings.appProfiles.disabledSkipped")}
          </p>
        {/if}
        {#if mouse && !mouseControllable}
          <p class="muted small">
            {#if mouse.bluetooth !== null}
              {t("settings.appProfiles.bluetooth", { model: mouse.model })}
            {:else}
              {t("settings.appProfiles.untested", { model: mouse.model })}
            {/if}
          </p>
        {/if}
      </section>

      {#if !apps}
        <p class="loading">{t("settings.appProfiles.looking")}</p>
      {:else if withoutRule.length}
        <section>
          <h2>{t("settings.appProfiles.withoutProfile")} <span class="muted small">{shownFree.length}</span></h2>
          {#each ORDER as k (k)}
            {@const group = shownFree.filter((a) => a.kind === k)}
            {#if group.length}
            <div class="card folder">
            {@render groupHead(k, KINDS[k], group.length)}
            {#if isOpen(k)}
            <ul class="list">
              {#each group as app (app.launcher + app.app + app.name)}
                {@const n = suggested(app)}
                <li class="item">
                  {@render picture(app.app)}
                  <span class="name"><strong title={app.app}>{app.name}</strong>{@render kindPicker(app.kind, app.name, (to) => move(app.app, to))}</span>
                  {#if n}<button class="suggest" onclick={() => assign(app.app, n)}>{t("settings.appProfiles.use", { profile: profileLabel(n) })}</button>{/if}
                  {#if mouseProfiles}
                    {@render mousePicker(null, app.name, t("settings.appProfiles.choose"), (n) => assign(app.app, n))}
                  {:else}
                    <button onclick={() => assign(app.app, null)}>{t("settings.appProfiles.addApp")}</button>
                  {/if}
                  <button class="ghost" aria-label={t("settings.appProfiles.hide", { name: app.name })} title={t("settings.appProfiles.hide", { name: app.name })} onclick={() => hide(app.app, true)}><Icon name="close" /></button>
                </li>
              {/each}
            </ul>
            {/if}
            </div>
            {/if}
          {/each}
          {#if !shownFree.length}
            <p class="muted small">{t("settings.appProfiles.noMatch")}</p>
          {/if}
          {#if shownHidden.length}
            <div class="card folder">
              {@render groupHead("hidden", t("settings.appProfiles.hidden"), shownHidden.length)}
              {#if isOpen("hidden")}
                <ul class="list">
                  {#each shownHidden as app (app.launcher + app.app + app.name)}
                    <li class="item">
                      {@render picture(app.app)}
                      <span class="name"><strong title={app.app}>{app.name}</strong></span>
                      <button aria-label={`${t("settings.appProfiles.show")}: ${app.name}`} onclick={() => hide(app.app, false)}>{t("settings.appProfiles.show")}</button>
                    </li>
                  {/each}
                </ul>
              {/if}
            </div>
          {/if}
        </section>
      {/if}
    {/if}
  {:else if !error}
    <p class="loading">{t("settings.appProfiles.reading")}</p>
  {/if}
</div>

<style>
  .gap {
    gap: 16px;
  }

  h2 {
    margin: 0 0 8px;
  }

  code {
    color: var(--text);
  }

  .list {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .list li + li {
    border-top: 1px solid var(--line);
  }

  .item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 14px;
    padding: 10px 16px;
  }

  .item select {
    width: 245px;
    min-width: 0;
  }

  /* Reads as a line of text until it is pointed at. */
  .item .category {
    align-self: flex-start;
    width: auto;
    max-width: 100%;
    margin-left: -6px;
    padding: 1px 26px 1px 6px;
    border-color: transparent;
    background-color: transparent;
    color: var(--muted);
    font-size: 13px;
  }

  .item .category:hover {
    border-color: var(--line-strong);
    color: var(--text);
  }

  .folder .name { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 2px 14px; }
  .folder .item .category { align-self: center; }

  /* The category and the cross wait until the row is pointed at or reached with the keyboard: there are dozens. */
  @media (hover: hover) {
    .folder .item :is(.category, .ghost) { opacity: 0; }
    .folder .item:is(:hover, :focus-within) :is(.category, .ghost) { opacity: 1; }
  }

  .folder {
    padding: 0;
  }

  .folder + .folder {
    margin-top: 10px;
  }

  .group {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 12px 16px;
    border: none;
    background: transparent;
    font-weight: 600;
    text-align: left;
  }

  .group:disabled {
    opacity: 1;
    cursor: default;
  }

  .group + .list {
    border-top: 1px solid var(--line);
  }

  .arrow {
    width: 8px;
    height: 8px;
    border: solid currentColor;
    border-width: 0 2px 2px 0;
    transform: rotate(-45deg);
  }

  .group[aria-expanded="true"] .arrow {
    transform: translateY(-2px) rotate(45deg);
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    margin-left: auto;
  }

  .name {
    display: flex;
    flex: 1 1 180px;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .icon {
    width: 40px;
    height: 40px;
    flex: none;
  }

  .icon.none {
    border: 1px dashed var(--line-strong);
    border-radius: var(--radius-sm);
  }

  .last {
    border-radius: 14px;
    background: var(--panel-2);
  }

  .last .icon {
    width: 56px;
    height: 56px;
  }

  .last strong {
    font-size: 18px;
  }

  .outside {
    margin-top: 12px;
  }

  .kind {
    border-color: transparent;
    background: var(--panel);
    padding: 6px 14px;
    border-radius: 999px;
  }

  .kind[aria-pressed="true"] {
    background: var(--selection);
    color: var(--accent-2);
  }

  .suggest {
    border-color: var(--accent);
  }

  .edit {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px;
    padding: 4px 16px 16px 70px;
  }

  .edit label {
    display: flex;
    flex: 1 1 170px;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--muted);
  }

  .edit p {
    flex-basis: 100%;
    margin: 0;
  }

  .command {
    user-select: all;
    overflow-wrap: anywhere;
  }
</style>
