// How the user arranges the list of installed apps on App profiles: the folders to look in, the apps taken off
// the list and those moved to another category. Only a matter of the page, so it stays in its local storage.

import type { AppKind } from "./api";

const STORAGE_KEY = "perihub.appList";
const KINDS: unknown[] = ["game", "office", "design", "code", "internet", "other"] satisfies AppKind[];

interface AppList {
  folders: string[];
  /** By program, in lowercase. */
  hidden: Record<string, boolean>;
  kinds: Record<string, AppKind>;
}

function load(): AppList {
  const list: AppList = { folders: [], hidden: {}, kinds: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Record<keyof AppList, unknown>> | null;
    const flags = (raw: unknown) => Object.fromEntries(Object.entries(raw ?? {}).filter(([, v]) => typeof v === "boolean"));
    if (Array.isArray(saved?.folders)) list.folders = saved.folders.filter((f) => typeof f === "string");
    list.hidden = flags(saved?.hidden);
    list.kinds = Object.fromEntries(Object.entries(saved?.kinds ?? {}).filter(([, v]) => KINDS.includes(v)));
  } catch {
    /* storage unavailable or malformed */
  }
  return list;
}

export const appList = $state(load());

export function saveAppList(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appList));
  } catch {
    /* storage unavailable */
  }
}

/** Reads the list again from local storage (used by tests). */
export function reloadAppList(): void {
  Object.assign(appList, load());
}
