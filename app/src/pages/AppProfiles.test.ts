import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  profiles: vi.fn(),
  setProfiles: vi.fn(),
  setupFocus: vi.fn(),
  installedApps: vi.fn(),
  chooseApp: vi.fn(),
  appIcons: vi.fn(),
  onFocus: vi.fn(),
}));

vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  api,
}));

import type { DeviceStatus, FocusSupport, ProfilesInfo } from "../lib/api";
import { logitechMouseKey, setProfileName } from "../lib/profileNames.svelte";
import { reloadAppList } from "../lib/appList.svelte";
import AppProfiles from "./AppProfiles.svelte";

const status = { keyboard: null, mouse: null } as unknown as DeviceStatus;

function info(support: FocusSupport): ProfilesInfo {
  return { support, focused: null, recent: [], profiles: { enabled: false, rules: [] }, presets: [] };
}

const setup: FocusSupport = {
  kind: "setup",
  desktop: "GNOME",
  reason: "On GNOME, PeriHub needs its small GNOME Shell extension.",
  action: "Enable GNOME integration",
};

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  reloadAppList();
  api.onFocus.mockResolvedValue(() => {});
  api.setProfiles.mockResolvedValue(undefined);
  api.appIcons.mockResolvedValue({});
  api.installedApps.mockResolvedValue([]);
});

afterEach(cleanup);

describe("App profiles", () => {
  it("offers one button when a setup step is needed, then shows the rules", async () => {
    api.profiles.mockResolvedValueOnce(info(setup)).mockResolvedValueOnce(info({ kind: "supported", desktop: "GNOME" }));
    api.setupFocus.mockResolvedValue("GNOME integration is on.");
    render(AppProfiles, { status });
    await flush();
    expect(screen.getByText(setup.reason)).toBeTruthy();
    expect(screen.queryByText("With a profile")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Enable GNOME integration" }));
    await flush();
    expect(api.setupFocus).toHaveBeenCalledTimes(1);
    expect(screen.getByText("GNOME integration is on.")).toBeTruthy();
    expect(screen.getByText("With a profile")).toBeTruthy();
  });

  it("says plainly when a sign-in is still needed", async () => {
    const signIn = "Almost done: log out and back in.";
    api.profiles
      .mockResolvedValueOnce(info(setup))
      .mockResolvedValueOnce(info({ kind: "unsupported", reason: "Log out and back in to finish." }));
    api.setupFocus.mockResolvedValue(signIn);
    render(AppProfiles, { status });
    await flush();
    await fireEvent.click(screen.getByRole("button", { name: "Enable GNOME integration" }));
    await flush();
    expect(screen.getByText(signIn)).toBeTruthy();
    expect(screen.queryByText("Log out and back in to finish.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Enable GNOME integration" })).toBeNull();
  });

  it("shows the error when the setup fails", async () => {
    api.profiles.mockResolvedValue(info(setup));
    api.setupFocus.mockRejectedValue("GNOME Shell could not be reached.");
    render(AppProfiles, { status });
    await flush();
    await fireEvent.click(screen.getByRole("button", { name: "Enable GNOME integration" }));
    await flush();
    expect(screen.getByText("GNOME Shell could not be reached.")).toBeTruthy();
  });

  it("in the Flatpak, shows the command to run on the host instead of the button", async () => {
    const command =
      "gnome-extensions install --force ~/.var/app/io.github.hex_dump.perihub/perihub-focus@hex-dump.github.io.shell-extension.zip && gnome-extensions enable perihub-focus@hex-dump.github.io";
    const reason = "The Flatpak cannot install it by itself: run this command in a terminal, then log out and back in.";
    api.profiles.mockResolvedValue(info({ kind: "host_command", desktop: "GNOME", reason, command }));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(AppProfiles, { status });
    await flush();
    expect(screen.getByText(reason)).toBeTruthy();
    expect(screen.getByText(command)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Enable GNOME integration" })).toBeNull();
    expect(screen.queryByText("With a profile")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
    await flush();
    expect(writeText).toHaveBeenCalledWith(command);
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    expect(api.setupFocus).not.toHaveBeenCalled();
  });

  it("says how to copy by hand when the clipboard refuses", async () => {
    api.profiles.mockResolvedValue(info({ kind: "host_command", desktop: "GNOME", reason: "Run this.", command: "gnome-extensions install x" }));
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) }, configurable: true });
    render(AppProfiles, { status });
    await flush();
    await fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
    await flush();
    expect(screen.getByText("The command could not be copied: select it and copy it by hand.")).toBeTruthy();
  });

  const windows = (over: Partial<ProfilesInfo> = {}) => ({ ...info({ kind: "supported", desktop: "Windows" }), ...over });
  const game = { launcher: "", certain: true, note: null, kind: "game", exe: null, folder: null };
  const rivals = { ...game, name: "Marvel Rivals", launcher: "Steam", app: "Marvel.exe", exe: "C:\\R\\Marvel.exe", folder: "C:\\R" };
  const word = { ...game, name: "Word", app: "WINWORD.EXE", kind: "office" };
  const mouse = { model: "G502", verified: true, bluetooth: null, product_id: 0xc098, onboard: { profile_count: 3 } } as unknown as DeviceStatus["mouse"];
  const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("lists what is installed by kind and gives a profile in one step, saved once even on leaving", async () => {
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockResolvedValue([word, rivals, { ...word, name: "PeriHub", app: "perihub.exe" }]);
    const page = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    expect(screen.queryByText("PeriHub")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Office" }));
    expect(screen.queryByText("Marvel Rivals")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "All" }));
    await fireEvent.input(screen.getByLabelText("Search apps and games"), { target: { value: "marvel" } });
    expect(screen.queryByText("Word")).toBeNull();
    await pick("Mouse profile: Marvel Rivals", "2");
    expect(screen.getByRole("button", { name: "Remove rule: Marvel Rivals" })).toBeTruthy();
    expect(api.setProfiles).not.toHaveBeenCalled();
    page.unmount();
    const rule = { app: "Marvel.exe", name: "Marvel Rivals", kind: "game", path: rivals.exe, folder: rivals.folder, lighting: null, mouse_profile: 2 };
    expect(api.setProfiles).toHaveBeenCalledExactlyOnceWith({ enabled: false, rules: [rule] });
    await new Promise((r) => setTimeout(r, 450));
    expect(api.setProfiles).toHaveBeenCalledOnce();

    // Nothing changed: nothing to save.
    render(AppProfiles, { status }).unmount();
    expect(api.setProfiles).toHaveBeenCalledOnce();
  });

  it("keeps what the user folds, takes off the list and moves to another category", async () => {
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockResolvedValue([rivals, word]);
    const first = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    const group = (name: RegExp) => screen.getByRole("button", { name });
    // Only the games start open.
    expect(screen.getByText("Marvel Rivals")).toBeTruthy();
    expect(screen.queryByText("Word")).toBeNull();
    await fireEvent.click(group(/^Games 1/));
    expect(screen.queryByText("Marvel Rivals")).toBeNull();
    await fireEvent.click(group(/^Office 1/));
    await fireEvent.change(screen.getByLabelText("Category: Word"), { target: { value: "other" } });
    expect(screen.queryByRole("button", { name: /^Office 1/ })).toBeNull();
    await fireEvent.click(group(/^Other 1/));
    await fireEvent.click(group(/^Take Word off the list/));
    expect(screen.queryByText("Word")).toBeNull();
    first.unmount();

    // The same after a restart, and it can all be brought back.
    reloadAppList();
    render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    expect(screen.queryByText("Marvel Rivals")).toBeNull();
    await fireEvent.click(group(/^Taken off the list 1/));
    await fireEvent.click(group(/^Show again: Word/));
    expect(group(/^Other 1/)).toBeTruthy();
    expect(screen.getByText("Word")).toBeTruthy();
    expect(api.setProfiles).not.toHaveBeenCalled();
  });

  it("starts afresh when the saved list cannot be read", async () => {
    for (const saved of ["{", "null", '{"open":{"game":"no"},"hidden":[1],"kinds":{"marvel.exe":"music"}}']) {
      localStorage.setItem("perihub.appList", saved);
      reloadAppList();
      api.profiles.mockResolvedValue(windows());
      api.installedApps.mockResolvedValue([rivals]);
      const page = render(AppProfiles, { status });
      await flush();
      expect(screen.getByText("Marvel Rivals")).toBeTruthy();
      page.unmount();
    }
  });

  it("suggests the mouse profile named after the game, and changes nothing by itself", async () => {
    setProfileName(logitechMouseKey(0xc098), 3, "Rivals");
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockResolvedValue([rivals, word]);
    const page = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    expect(screen.getAllByRole("button", { name: /^Use / })).toHaveLength(1);
    page.unmount();
    expect(api.setProfiles).not.toHaveBeenCalled();
    const again = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await fireEvent.click(screen.getByRole("button", { name: "Use Profile 3 — Rivals" }));
    again.unmount();
    expect(api.setProfiles.mock.calls[0][0].rules[0]).toMatchObject({ app: "Marvel.exe", mouse_profile: 3 });
  });

  it("adds any app by hand and lets its name, category and program be changed", async () => {
    api.profiles.mockResolvedValue(windows({ recent: ["perihub.exe", "tool.exe"] }));
    const page = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await fireEvent.click(screen.getByRole("button", { name: "Add an app" }));
    expect((screen.getByLabelText("Program") as HTMLInputElement).value).toBe("tool.exe");
    api.chooseApp.mockResolvedValueOnce(null).mockResolvedValueOnce(rivals);
    const choose = screen.getByRole("button", { name: "Choose the program…" });
    await fireEvent.click(choose);
    await flush();
    expect((screen.getByLabelText("Program") as HTMLInputElement).value).toBe("tool.exe");
    await fireEvent.click(choose);
    await flush();
    expect((screen.getByLabelText("Program") as HTMLInputElement).value).toBe("Marvel.exe");
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "My tool" } });
    await fireEvent.change(screen.getByLabelText(/^Category: /), { target: { value: "design" } });
    // Another program is not the file and folder chosen before.
    await fireEvent.input(screen.getByLabelText("Program"), { target: { value: "mine.exe" } });
    await pick("Mouse profile: Everywhere else", "1");
    page.unmount();
    expect(JSON.parse(JSON.stringify(api.setProfiles.mock.calls.at(-1)![0]))).toEqual({
      enabled: false,
      rules: [{ app: "mine.exe", name: "My tool", kind: "design", lighting: null, mouse_profile: null }],
      other_mouse_profile: 1,
    });
  });

  it("shows the icon and name of a rule's app, or its program when two share it or nothing can be read", async () => {
    const rules = [{ app: "launcher.exe", lighting: null, mouse_profile: null }];
    api.profiles.mockResolvedValue(windows({ profiles: { enabled: true, rules } }));
    api.appIcons.mockResolvedValue({ "launcher.exe": "data:image/x-icon;base64,AAAB" });
    const one = { ...game, name: "One", app: "Launcher.exe" };
    api.installedApps.mockResolvedValueOnce([one]).mockResolvedValueOnce([one, { ...one, name: "Two" }]).mockRejectedValueOnce("no");
    for (const name of ["One", "launcher.exe", "launcher.exe"]) {
      const page = render(AppProfiles, { status });
      await flush();
      expect(screen.getByText(name)).toBeTruthy();
      expect(page.container.querySelector("img.icon")).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
      page.unmount();
    }
    expect(api.setProfiles).not.toHaveBeenCalled();
  });

  it("marks disabled mouse profiles unavailable and warns if a rule points to one", async () => {
    const g502 = {
      model: "G502 HERO Wireless",
      verified: true,
      bluetooth: null,
      onboard: { profile_count: 5 },
      enabled_profiles: [true, true, true, false, false],
    } as unknown as DeviceStatus["mouse"];
    api.profiles.mockResolvedValue({
      ...info({ kind: "supported", desktop: "Windows" }),
      profiles: { enabled: true, rules: [{ app: "game.exe", lighting: null, mouse_profile: 4 }] },
    });
    render(AppProfiles, { status: { ...status, mouse: g502 } });
    await flush();

    const options = screen.getAllByRole("option") as HTMLOptionElement[];
    expect(options.find((o) => o.textContent?.includes("Profile 3"))?.disabled).toBe(false);
    const p4 = options.find((o) => o.textContent?.includes("Profile 4 (disabled on mouse)"));
    expect(p4?.disabled).toBe(true);
    expect(screen.getByText(/Rules set to a disabled profile are skipped/)).toBeTruthy();
  });
});
