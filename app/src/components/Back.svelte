<script lang="ts">
  // The way back from a device's page to the list of devices, before the device's name.
  import { t } from "../lib/i18n/index.svelte";
  import { prefs } from "../lib/prefs.svelte";
  import Icon from "./Icon.svelte";
</script>

<!-- The sidebar lists the devices already. -->
{#if prefs.layout === "topbar"}
  <a href="#devices" aria-label={t("shell.nav.devices")} title={t("shell.nav.devices")}><Icon name="back" /></a>
{/if}

<style>
  a {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    margin-left: -10px;
    border-radius: 10px;
    color: var(--muted);
  }
  a:hover, a:focus-visible { color: var(--text); background: var(--panel-2); }
</style>
