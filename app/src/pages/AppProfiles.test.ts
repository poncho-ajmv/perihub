import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  profiles: vi.fn(),
  setProfiles: vi.fn(),
  setupFocus: vi.fn(),
  installedApps: vi.fn(),
  chooseApp: vi.fn(),
  chooseFolder: vi.fn(),
  appsSeen: vi.fn(),
  appIcons: vi.fn(),
  mouseState: vi.fn(),
  openProgramFolder: vi.fn(),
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
  api.appsSeen.mockResolvedValue([]);
  api.mouseState.mockResolvedValue({ profiles: [{ number: 2, enabled: true, settings: { dpi_levels: [800, 1600, 0], report_rate_ms: 1 } }] });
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
  const button = (name: RegExp | string) => screen.getByRole("button", { name });
  const open = (name: RegExp | string) => fireEvent.click(button(name));
  /** Chooses in the dialog. */
  const pick = (profile: string) => fireEvent.click(screen.getByRole("radio", { name: profile }));

  it("lists what is installed by kind and gives a profile in one step, saved once even on leaving", async () => {
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockResolvedValue([word, rivals, { ...word, name: "PeriHub", app: "perihub.exe" }]);
    const page = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    expect(screen.queryByText("PeriHub")).toBeNull();
    expect(screen.queryByText("Word")).toBeNull();
    await open(/^Office 1/);
    expect(screen.queryByText("Marvel Rivals")).toBeNull();
    // A search looks in every category.
    await fireEvent.input(screen.getByLabelText("Search apps and games"), { target: { value: "marvel" } });
    expect(screen.queryByText("Word")).toBeNull();
    await open("Marvel Rivals");
    await pick("Slot 2");
    expect(button("Remove rule: Marvel Rivals")).toBeTruthy();
    expect(button(/Marvel Rivals Slot 2/)).toBeTruthy();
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

  it("keeps what the user takes off the list and moves to another category", async () => {
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockResolvedValue([rivals, word]);
    const first = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await open(/^Office 1/);
    await open("Word");
    await fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: "other" } });
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "My Word" } });
    await open("Done");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Office 1/ })).toBeNull();
    await open(/^Other 1/);
    await open("Take My Word off the list");
    expect(screen.queryByText("My Word")).toBeNull();
    first.unmount();

    // The same after a restart, and it can all be brought back.
    reloadAppList();
    render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await open(/^Taken off the list 1/);
    await open("Show again: My Word");
    await open(/^Other 1/);
    expect(screen.getByText("My Word")).toBeTruthy();
    expect(api.setProfiles).not.toHaveBeenCalled();
  });

  it("adds a chosen program to the list, and changes the program of one without a profile", async () => {
    const tool = { ...game, name: "tool", app: "tool.exe", kind: "other", exe: "D:\\tool.exe" };
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockImplementation(async (paths: string[]) => (paths.includes(tool.exe) ? [tool, word] : [word]));
    api.chooseApp.mockResolvedValueOnce(tool).mockResolvedValueOnce({ ...tool, app: "new.exe", exe: "E:\\new.exe" });
    const first = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await open("Add an app");
    await open("Choose the program…");
    await flush();
    expect(screen.getByRole("dialog").textContent).toContain("D:\\tool.exe");
    await open("Change…");
    await flush();
    expect(screen.getByRole("dialog").textContent).toContain("E:\\new.exe");
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.setProfiles).not.toHaveBeenCalled();
    first.unmount();

    // Both are remembered, and a profile is for the new program.
    reloadAppList();
    const again = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await open(/^Other 1/);
    await open("tool");
    await pick("Slot 2");
    again.unmount();
    expect(api.setProfiles.mock.calls.at(-1)![0].rules[0]).toMatchObject({ app: "new.exe", name: "tool", path: "E:\\new.exe", mouse_profile: 2 });
  });

  it("says what each profile of the mouse has in it, and opens the chosen one", async () => {
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockResolvedValue([word]);
    const onslot = vi.fn();
    render(AppProfiles, { status: { ...status, mouse }, onslot });
    await flush();
    await open("Word");
    expect(screen.getByText("800, 1600 DPI, 1000 Hz")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Edit Slot/ })).toBeNull();
    await pick("Slot 2");
    await open("Edit Slot 2");
    expect(onslot).toHaveBeenCalledWith(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers the programs used lately by their name, never PeriHub itself", async () => {
    api.profiles.mockResolvedValue(windows({ recent: ["perihub prueba.exe", "snippingtool.exe", "winword.exe"] }));
    api.installedApps.mockResolvedValue([word]);
    api.appsSeen.mockResolvedValue([{ ...game, name: "SnippingTool", app: "SnippingTool.exe", kind: "other", exe: "C:\\SnippingTool.exe" }]);
    render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await flush();
    await open("Add an app");
    const recent = screen.getByRole("group", { name: "Used recently" });
    expect([...recent.querySelectorAll("button")].map((b) => b.textContent?.trim())).toEqual(["SSnippingTool"]);
  });

  it("looks in the folders the user chose, remembers them and stops when told", async () => {
    api.profiles.mockResolvedValue(windows());
    api.installedApps.mockImplementation(async (folders: string[]) => (folders.length ? [rivals, word] : [word]));
    const first = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    api.chooseFolder.mockResolvedValueOnce(null).mockResolvedValue("D:\\Juegos");
    for (const calls of [1, 2, 3]) {
      await open("Add an app");
      await open("Scan a folder…");
      await flush();
      // Cancelled first; then the same folder twice is kept once.
      expect(api.installedApps).toHaveBeenCalledTimes(calls);
    }
    expect(api.installedApps).toHaveBeenLastCalledWith(["D:\\Juegos"]);
    first.unmount();

    reloadAppList();
    render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    expect(api.installedApps).toHaveBeenLastCalledWith(["D:\\Juegos"]);
    expect(screen.getByText("Marvel Rivals")).toBeTruthy();
    await open("Stop scanning D:\\Juegos");
    await flush();
    expect(api.installedApps).toHaveBeenLastCalledWith([]);
    expect(screen.queryByText("Marvel Rivals")).toBeNull();
  });

  it("gives an app back to the list when its profile is taken away", async () => {
    const rules = [{ app: "Marvel.exe", lighting: null, mouse_profile: 2 }];
    api.profiles.mockResolvedValue(windows({ profiles: { enabled: true, rules } }));
    api.installedApps.mockResolvedValue([rivals]);
    const page = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await open(/^Marvel Rivals/);
    await pick("The same as on the desktop");
    expect(button(/^Games 1/)).toBeTruthy();
    page.unmount();
    expect(api.setProfiles.mock.calls.at(-1)![0].rules).toEqual([]);
  });

  it("starts afresh when the saved list cannot be read", async () => {
    for (const saved of ["{", "null", '{"folders":"C:","programs":{},"edits":{"SteamMarvel.exeMarvel Rivals":"no","x":{"name":3}},"open":{"game":true},"hidden":[1],"kinds":{"marvel.exe":"music"}}']) {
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
    expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
    await open("Marvel Rivals");
    expect(button("Use Rivals")).toBeTruthy();
    page.unmount();
    expect(api.setProfiles).not.toHaveBeenCalled();
    const again = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await open("Marvel Rivals");
    await open("Use Rivals");
    again.unmount();
    expect(api.setProfiles.mock.calls[0][0].rules[0]).toMatchObject({ app: "Marvel.exe", mouse_profile: 3 });
  });

  it("adds any app by hand and lets its name, category and program be changed", async () => {
    api.profiles.mockResolvedValue(windows({ recent: ["perihub.exe", "tool.exe"] }));
    const page = render(AppProfiles, { status: { ...status, mouse } });
    await flush();
    await open("Add an app");
    await open("tool.exe");
    expect((screen.getByLabelText("Program") as HTMLInputElement).value).toBe("tool.exe");
    api.chooseApp.mockResolvedValueOnce(null).mockResolvedValueOnce(rivals);
    const choose = button("Change…");
    await fireEvent.click(choose);
    await flush();
    expect((screen.getByLabelText("Program") as HTMLInputElement).value).toBe("tool.exe");
    await fireEvent.click(choose);
    await flush();
    expect(api.chooseApp).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByRole("group", { name: "Program" }).textContent).toContain("C:\\R\\Marvel.exe");
    // The next one is looked for beside it.
    api.chooseApp.mockResolvedValueOnce({ ...rivals, app: "mine.exe", exe: "C:\\R\\mine.exe", folder: null });
    await open("Change…");
    await flush();
    expect(api.chooseApp).toHaveBeenLastCalledWith("C:\\R\\Marvel.exe");
    api.openProgramFolder.mockResolvedValue(undefined);
    await open("Open folder");
    expect(api.openProgramFolder).toHaveBeenCalledWith("C:\\R\\mine.exe");
    await fireEvent.input(screen.getByLabelText("Name"), { target: { value: "My tool" } });
    await fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: "design" } });
    await open("Done");
    await open(/^Desktop/);
    await pick("Slot 1");
    page.unmount();
    expect(JSON.parse(JSON.stringify(api.setProfiles.mock.calls.at(-1)![0]))).toEqual({
      enabled: false,
      rules: [{ app: "mine.exe", path: "C:\\R\\mine.exe", name: "My tool", kind: "design", lighting: null, mouse_profile: null }],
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
      expect(screen.getByRole("button", { name: new RegExp(`^${name} `) })).toBeTruthy();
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

    await open(/^game.exe/);
    const slot = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;
    expect(slot("Slot 3").disabled).toBe(false);
    expect(slot("Slot 4 (disabled on mouse)").disabled).toBe(true);
    expect(screen.getByText(/Rules set to a disabled profile are skipped/)).toBeTruthy();
  });
});
