<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "../components/Icon.svelte";
  import Menu from "../components/Menu.svelte";
  import { appList, saveAppList } from "../lib/appList.svelte";
  import { copyText } from "../lib/clipboard";
  import { trapFocus } from "../lib/focusTrap";
  import { hzOf } from "../lib/reportWizard";
  import { api, debounce, errorText, type AppKind, type AppProfiles, type AppRule, type DeviceStatus, type InstalledGame, type ProfilesInfo, type MouseProfile } from "../lib/api";
  import { t } from "../lib/i18n/index.svelte";
  import { logitechMouseKey, profileName } from "../lib/profileNames.svelte";

  interface Props {
    status: DeviceStatus;
    /** Opens the page of the mouse on one of its profiles. */
    onslot?: (n: number) => void;
  }

  let { status, onslot }: Props = $props();
  let info = $state<ProfilesInfo | null>(null);
  let profiles = $state<AppProfiles>({ enabled: false, rules: [] });
  let focused = $state<string | null>(null);
  let error = $state<string | null>(null);
  let settingUp = $state(false);
  let setupMessage = $state<string | null>(null);
  let copied = $state(false);
  /** What is installed here; null while it is being looked for. */
  let found = $state<InstalledGame[] | null>(null);
  const idOf = (a: InstalledGame) => a.launcher + a.app + a.name;
  /** The same with what the user changed; `id` stays the one of what was found. */
  const apps = $derived(found?.map((a) => {
    const now = { ...a, ...appList.edits[idOf(a)], id: idOf(a) };
    return { ...now, kind: appList.kinds[now.app.toLowerCase()] ?? now.kind };
  }));
  type Listed = NonNullable<typeof apps>[number];
  let icons = $state<Record<string, string>>({});
  /** The category on screen, once one is chosen. "hidden" is what was taken off the list. */
  let tab = $state<AppKind | "hidden" | null>(null);
  let search = $state("");
  /** What the dialog is about: a rule, an app without one, or the desktop. Nothing while it is closed. */
  let picked = $state<{ rule: number } | { id: string } | "desktop" | null>(null);
  /** The programs used lately, as Windows knows them. */
  let seen = $state<InstalledGame[]>([]);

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
  const isSelf = (app: string) => /^(perihub.*|explorer\.exe)$/i.test(app);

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
    return api.installedApps([...appList.programs, ...appList.folders]).then((all) => {
      found = all.filter((a) => !isSelf(a.app));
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
      if (info && app && !isSelf(app)) info.recent = [app, ...info.recent.filter((a) => a !== app)].slice(0, 12);
    });
    return () => {
      // An edit made just before leaving the page is saved too.
      save.flush();
      unlisten.then((fn) => fn());
    };
  });

  const recentApps = $derived((info?.recent ?? []).filter((a) => !isSelf(a)));
  const mouse = $derived(status.mouse);
  const mouseKey = $derived(mouse && typeof mouse.product_id === "number" ? logitechMouseKey(mouse.product_id) : "");
  /** A tested memory format, through any connection: over Bluetooth too, where the core only calls it tested when it
   * changes the mouse (issue #43). */
  const mouseControllable = $derived(!!mouse && mouse.verified);
  const mouseProfiles = $derived(mouseControllable ? mouse!.onboard.profile_count : 0);
  const profileEnabled = (n: number) => mouse?.enabled_profiles?.[n - 1] ?? true;
  /** What each profile of the mouse has in it, to tell them apart. */
  let slots = $state<MouseProfile[]>([]);
  $effect(() => {
    if (mouseKey && mouseProfiles) api.mouseState().then((m) => (slots = m.profiles), () => (slots = []));
  });
  function slotDetail(n: number) {
    const s = slots.find((p) => p.number === n)?.settings;
    if (!s) return "";
    const hz = hzOf(s);
    return [`${s.dpi_levels.filter(Boolean).join(", ")} DPI`, hz && `${hz} Hz`].filter(Boolean).join(", ");
  }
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

  $effect(() => {
    const wanted = unlisted;
    if (wanted.length) untrack(() => { loadIcons(wanted); api.appsSeen(wanted).then((all) => (seen = all), () => {}); });
  });

  const rule = $derived(picked && typeof picked === "object" && "rule" in picked ? profiles.rules[picked.rule] : undefined);
  const app = $derived.by(() => {
    const id = picked && typeof picked === "object" && "id" in picked ? picked.id : null;
    return id === null ? undefined : withoutRule.find((a) => a.id === id);
  });
  const title = $derived(rule ? nameOf(rule) : (app?.name ?? t("settings.appProfiles.outside")));
  const slot = $derived(rule ? rule.mouse_profile : app ? null : profiles.other_mouse_profile);

  function hide(a: InstalledGame, hidden: boolean) {
    if (hidden) appList.hidden[a.app.toLowerCase()] = true;
    else delete appList.hidden[a.app.toLowerCase()];
    saveAppList();
    if (hidden) picked = null;
  }

  /** What is typed is kept when its field loses the focus. */
  function close() {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    picked = null;
  }

  /** What a rule keeps of an installed app. */
  const keep = (a: InstalledGame) => ({ app: a.app, name: a.name, kind: a.kind, path: a.exe ?? undefined, folder: a.folder ?? undefined });

  /** The rule of an app, made if it has none, and shown in the dialog. */
  function ruleFor(program: string, from?: InstalledGame): AppRule {
    let i = ruleOf(program);
    if (i < 0) i = profiles.rules.push({ ...(from ? keep(from) : { app: program }), lighting: null, mouse_profile: null }) - 1;
    loadIcons([program]);
    picked = { rule: i };
    return profiles.rules[i];
  }

  function setMouse(n: number | null) {
    if (app) ruleFor(app.app, app).mouse_profile = n;
    else if (!rule) profiles.other_mouse_profile = n;
    else {
      rule.mouse_profile = n;
      const back = installed(rule.app);
      // An app of the list with nothing left to do goes back to the list, as the user named it.
      if (n === null && !rule.lighting && back) {
        const { name, kind } = rule;
        profiles.rules.splice(profiles.rules.indexOf(rule), 1);
        picked = { id: back.id };
        if (name) edit(back, { name });
        if (kind) setKind(kind);
      }
    }
    changed();
  }

  function edit(a: Listed, change: (typeof appList.edits)[string]) {
    appList.edits[a.id] = { ...appList.edits[a.id], ...change };
    saveAppList();
  }

  function setName(name: string) {
    if (app) return edit(app, { name });
    if (!rule) return;
    rule.name = name;
    changed();
  }

  /** Another program, typed: its file is not known. */
  function setProgram(program: string) {
    if (app && program.trim()) edit(app, { app: program, exe: null, folder: null });
    if (rule) {
      rule.app = program;
      rule.path = rule.folder = undefined;
      changed();
    }
    loadIcons([program]);
  }

  function setLighting(preset: string | null) {
    const target = rule ?? (app && ruleFor(app.app, app));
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

  /** Adds a program to the list and opens it. One the list cannot show gets a rule at once. */
  async function add(program: string, from?: InstalledGame) {
    if (from?.exe && ruleOf(program) < 0) {
      if (!appList.programs.includes(from.exe)) appList.programs.push(from.exe);
      delete appList.hidden[program.toLowerCase()];
      saveAppList();
      await look();
      const listed = withoutRule.find((a) => same(a.app, program));
      if (listed) {
        picked = { id: listed.id };
        return;
      }
    }
    ruleFor(program, from);
    changed();
  }

  /** Asks for a program's file: to add it, or to change the one of what is open. */
  async function choose(adding: boolean) {
    try {
      const chosen = await api.chooseApp(adding ? null : (rule?.path ?? app?.exe));
      if (!chosen) return;
      if (adding) return await add(chosen.app, chosen);
      const { app: program, exe, folder } = chosen;
      if (app) edit(app, { app: program, exe, folder });
      else if (rule) {
        Object.assign(rule, { app: program, path: exe ?? undefined, folder: folder ?? undefined });
        changed();
      }
      loadIcons([program]);
    } catch (e) {
      error = errorText(e);
    }
  }

  function openFolder(file: string) {
    api.openProgramFolder(file).catch((e) => (error = errorText(e)));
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

<svelte:window onkeydown={(e) => { if (e.key === "Escape" && picked) close(); }} />

{#snippet picture(app: string, name: string)}
  {#if icons[app]}<img class="icon" src={icons[app]} alt="" />{:else}<span class="icon none" aria-hidden="true">{name[0]?.toUpperCase()}</span>{/if}
{/snippet}

{#snippet tile(program: string, name: string, open: () => void, note: string | null, remove: string, onremove: () => void)}
  <li class="tile">
    <button class="open" aria-haspopup="dialog" title={program} onclick={open}>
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
      <div class="main">
          <section>
            <h2>{t("settings.appProfiles.withProfile")}</h2>
            <ul class="grid">
              <li class="tile">
                <button class="open" aria-haspopup="dialog" onclick={() => (picked = "desktop")}>
                  <span class="icon none"><Icon name="mouse" /></span>
                  <span class="name">{t("settings.appProfiles.outside")}</span>
                  <span class="slot">{profiles.other_mouse_profile ? profileLabel(profiles.other_mouse_profile) : t("settings.appProfiles.goBack")}</span>
                </button>
              </li>
              {#each profiles.rules as r, i (i)}
                {@const name = nameOf(r)}
                {@render tile(r.app, name, () => (picked = { rule: i }), r.mouse_profile ? profileLabel(r.mouse_profile) : (r.lighting ?? t("settings.appProfiles.dontChange")),
                  `${t("settings.appProfiles.removeRule")}: ${name}`, () => removeRule(i))}
              {/each}
            </ul>
            {#if usesDisabledProfile}<p class="note muted small">{t("settings.appProfiles.disabledSkipped")}</p>{/if}
            {#if mouse && !mouseControllable}
              <p class="note muted small">
                {mouse.bluetooth !== null ? t("settings.appProfiles.bluetooth", { model: mouse.model }) : t("settings.appProfiles.untested", { model: mouse.model })}
              </p>
            {/if}
          </section>

          <section>
            <div class="bar">
              <h2>{t("settings.appProfiles.addProfile")}</h2>
              <input type="search" placeholder={t("settings.appProfiles.search")} aria-label={t("settings.appProfiles.search")} bind:value={search} />
              <Menu id="add-app" label={t("settings.appProfiles.addApp")}>
                {#snippet children(close)}
                  {#if windows}
                    <button onclick={() => { close(); choose(true); }}>{t("settings.appProfiles.browse")}</button>
                    <button onclick={() => { close(); scan(); }}>{t("settings.appProfiles.scan")}</button>
                  {:else}
                    <button onclick={() => { close(); add(""); }}>{t("settings.appProfiles.appOrGame")}</button>
                  {/if}
                  <button onclick={() => { close(); look(); }}>{t("settings.appProfiles.again")}</button>
                  {#if unlisted.length}
                    <div class="recent" role="group" aria-labelledby="recent-title">
                      <span id="recent-title" class="muted small">{t("settings.appProfiles.recent")}</span>
                      {#each unlisted as recent (recent)}
                        {@const known = seen.find((a) => same(a.app, recent))}
                        <button onclick={() => { close(); add(known?.app ?? recent, known); }}>{@render picture(recent, known?.name ?? recent)}{known?.name ?? recent}</button>
                      {/each}
                    </div>
                  {/if}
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
                  {#each shown as a (a.id)}
                    {#if isHidden(a)}
                      <li class="tile">
                        <button class="open" aria-label={`${t("settings.appProfiles.show")}: ${a.name}`} onclick={() => hide(a, false)}>
                          {@render picture(a.app, a.name)}<span class="name">{a.name}</span><span class="slot">{t("settings.appProfiles.show")}</span>
                        </button>
                      </li>
                    {:else}
                      {@render tile(a.app, a.name, () => (picked = { id: a.id }), null, t("settings.appProfiles.hide", { name: a.name }), () => hide(a, true))}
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

      {#if picked === "desktop" || rule || app}
        {@const open = rule ?? app}
        {@const file = rule ? rule.path : app?.exe}
        <!-- Everything is kept as it is changed, so a click outside only closes. -->
        <div class="backdrop" role="presentation" onpointerdown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div class="dialog" class:one={!open} role="dialog" aria-modal="true" aria-label={t("settings.appProfiles.edit", { name: title })} use:trapFocus>
            <header>
              {#if open}{@render picture(open.app, title)}{:else}<span class="icon none"><Icon name="mouse" size={28} /></span>{/if}
              <div>
                <h2>{title}</h2>
                {#if !open}<p class="muted small">{t("settings.appProfiles.outsideNote")}</p>{:else}<p class="muted small">{KINDS[rule ? kindOf(rule) : app!.kind]}</p>{/if}
              </div>
              <button class="ghost" aria-label={t("dialogs.close")} title={t("dialogs.close")} onclick={close}><Icon name="close" /></button>
            </header>

            <div class="body">
              {#if mouseProfiles}
                {@const n = app && suggested(app)}
                <fieldset>
                  <legend>{open ? t("settings.appProfiles.whileUsed") : t("settings.appProfiles.colMouse")}</legend>
                  {#if n}<button class="suggest" onclick={() => setMouse(n)}>{t("settings.appProfiles.use", { profile: profileLabel(n) })}</button>{/if}
                  {#each [null, ...Array.from({ length: mouseProfiles }, (_, i) => i + 1)] as p (p)}
                    {@const desktop = !p && !!open && (!rule || (!rule.lighting && !!installed(rule.app)))}
                    {@const label = p ? profileLabel(p) : desktop ? t("settings.appProfiles.sameAsDesktop") : open ? t("settings.appProfiles.dontChange") : t("settings.appProfiles.goBack")}
                    {@const detail = p ? slotDetail(p) : desktop && profiles.other_mouse_profile ? profileLabel(profiles.other_mouse_profile) : ""}
                    <label class:on={(slot ?? null) === p}>
                      <input type="radio" name="mouse-profile" aria-label={label} title={detail} checked={(slot ?? null) === p} disabled={p !== null && !profileEnabled(p)} onchange={() => setMouse(p)} />
                      <span>{label}{#if detail}<small>{detail}</small>{/if}</span>
                    </label>
                  {/each}
                  {#if slot && onslot && profileEnabled(slot)}
                    <button class="link" onclick={() => { const n = slot; close(); onslot(n); }}><Icon name="edit" />{t("settings.appProfiles.editSlot", { profile: profileLabel(slot) })}</button>
                  {/if}
                </fieldset>
              {/if}

              {#if open}
                <div class="fields">
                  <label class="field">{t("settings.appProfiles.name")}
                    <input value={rule ? nameOf(rule) : app!.name} oninput={(e) => setName(value(e))} />
                  </label>
                  <label class="field">{t("settings.appProfiles.category")}
                    <select value={rule ? kindOf(rule) : app!.kind} onchange={(e) => setKind(value(e) as AppKind)}>
                      {#each ORDER as k (k)}<option value={k}>{KINDS[k]}</option>{/each}
                    </select>
                  </label>
                  {#if windows && file}
                    <div class="field" role="group" aria-label={t("settings.appProfiles.program")}>{t("settings.appProfiles.program")}
                      <div class="where">
                        <b>{open.app}</b>
                        <span class="small">{file.replace(/^\\\\\?\\/, "")}</span>
                        <div class="row wrap">
                          <button onclick={() => choose(false)}>{t("settings.appProfiles.change")}</button>
                          <button class="ghost" onclick={() => openFolder(file)}>{t("settings.appProfiles.openFolder")}</button>
                        </div>
                      </div>
                    </div>
                  {:else}
                  <div class="program">
                    <label class="field">{t("settings.appProfiles.program")}
                      <input list="recent-apps" placeholder={windows ? "game.exe" : t("settings.appProfiles.windowClass2")} value={open.app} onchange={(e) => setProgram(value(e))} />
                    </label>
                    {#if windows}<button onclick={() => choose(false)}>{t("settings.appProfiles.change")}</button>{/if}
                    <datalist id="recent-apps">
                      {#each recentApps as recent (recent)}<option value={recent}></option>{/each}
                    </datalist>
                  </div>
                  {/if}
                  {#if !windows}
                    <p class="muted small">{t("settings.appProfiles.focus.a")}<code>{focused ?? t("settings.appProfiles.none")}</code> {t("settings.appProfiles.windowClass")}</p>
                  {/if}
                  {#if windows && found && installed(open.app)?.certain === false && !(app && appList.edits[app.id]?.app)}
                    <p class="muted small">{t("settings.appProfiles.biggest")}</p>
                  {:else if !windows && installed(open.app)?.note}<p class="muted small">{installed(open.app)?.note}</p>{/if}
                  {#if status.uses?.keyboard !== false && (info.presets.length || rule?.lighting)}
                    <label class="field">{t("settings.appProfiles.colLighting")}
                      <select value={rule?.lighting ?? ""} onchange={(e) => setLighting(value(e) || null)}>
                        <option value="">{t("settings.appProfiles.dontChange")}</option>
                        {#each info.presets as preset (preset)}<option value={preset}>{preset}</option>{/each}
                      </select>
                    </label>
                  {/if}
                </div>
              {/if}
            </div>

            <footer>
              {#if rule}
                {@const edited = rule}
                <button class="ghost" onclick={() => removeRule(profiles.rules.indexOf(edited))}>{t("settings.appProfiles.removeRule")}</button>
              {:else if app}
                {@const a = app}
                <button class="ghost" onclick={() => hide(a, true)}>{t("settings.appProfiles.hide", { name: a.name })}</button>
              {/if}
              <button class="primary" data-autofocus onclick={close}>{t("settings.appProfiles.done")}</button>
            </footer>
          </div>
        </div>
      {/if}
    {/if}
  {:else if !error}
    <p class="loading">{t("settings.appProfiles.reading")}</p>
  {/if}
</div>

<style>
  .gap { gap: 16px; }
  .command { user-select: all; overflow-wrap: anywhere; }
  code { color: var(--text); overflow-wrap: anywhere; }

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
  .recent { display: flex; flex-direction: column; margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--line-strong); }
  .recent > span { padding: 0 10px 4px; }
  .recent .icon { width: 24px; height: 24px; font-size: 13px; }
  .note { margin: 12px 0 0; }

  .tabs { display: flex; flex-wrap: wrap; gap: 0 15px; margin-top: 10px; border-bottom: 1px solid var(--line); }
  .tabs button { padding: 10px 0; border: none; border-bottom: 2px solid transparent; border-radius: 0; background: none; color: var(--muted); font-size: 13px; }
  .tabs button[aria-pressed="true"] { border-color: var(--accent); color: var(--text); }
  .tabs span { color: var(--faint); font-size: 12px; font-weight: 400; }

  .folders { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 16px 0 0; }
  .folders span { display: inline-flex; align-items: center; color: var(--text); overflow-wrap: anywhere; }
  .folders button { padding: 6px; }

  .backdrop { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; padding: 24px; background: var(--scrim); backdrop-filter: blur(3px); }
  .dialog { display: flex; flex-direction: column; width: min(860px, 100%); max-height: 100%; min-height: 0; border: 1px solid var(--line-strong); border-radius: 14px; background: var(--panel); box-shadow: var(--shadow-modal); }
  .dialog.one { width: min(480px, 100%); }
  header:not(.page-head) { display: flex; align-items: center; gap: 18px; padding: 24px 24px 20px; }
  header > div { flex: 1; min-width: 0; }
  header .icon { width: 84px; height: 84px; font-size: 28px; }
  header > button { align-self: flex-start; }
  .dialog h2 { font-size: 22px; line-height: 1.2; overflow-wrap: anywhere; }
  .dialog p { margin: 0; }
  .body { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 24px 32px; align-items: start; min-height: 0; padding: 4px 24px 24px; overflow-y: auto; }
  .fields { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .where { display: flex; flex-direction: column; gap: 4px; padding: 14px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); }
  .where b { color: var(--text); font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
  .where span { overflow-wrap: anywhere; user-select: text; }
  .where .row { margin-top: 8px; gap: 8px; }
  .program { display: flex; align-items: flex-end; gap: 10px; }
  .program .field { flex: 1; min-width: 0; }
  footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; padding: 16px 24px; border-top: 1px solid var(--line); }
  footer .primary { margin-left: auto; min-width: 110px; }

  fieldset { min-width: 0; margin: 0; padding: 0; border: none; }
  legend { margin-bottom: 10px; padding: 0; color: var(--text); font-size: 15px; font-weight: 600; }
  fieldset label { display: flex; align-items: center; gap: 14px; min-height: 54px; margin-bottom: 8px; padding: 8px 14px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); cursor: pointer; overflow-wrap: anywhere; }
  fieldset label:hover { background: var(--panel-2); }
  fieldset label.on { border-color: var(--accent); background: var(--selection); color: var(--accent-2); font-weight: 600; }
  fieldset label:has(:disabled) { color: var(--faint); cursor: default; }
  fieldset input { flex: none; accent-color: var(--accent); }
  fieldset small { display: block; margin-top: 2px; color: var(--muted); font-size: 12px; font-weight: 400; }
  .link { display: inline-flex; align-items: center; gap: 8px; padding: 8px 0; border: none; background: none; color: var(--accent-2); }
  .suggest { width: 100%; margin-bottom: 8px; border-color: var(--accent); }

  .field { display: flex; flex-direction: column; gap: 6px; color: var(--muted); font-size: 13px; }
  .field :is(input, select) { width: 100%; min-width: 0; }
</style>
