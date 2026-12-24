import { expect, it } from "vitest";
import { models } from "../../../site/catalog-index.json";
import { nameOf } from "./MouseDrawing.svelte";

const files = Object.keys(import.meta.glob("../assets/mice/*.svg"));
const mice = models.filter((m) => m.kind === "mouse");
const drawing = (brand: string, name: string) => {
  const m = mice.find((x) => x.brand === brand && x.name === name)!;
  return nameOf(0, m.name);
};

it("gives each model the drawing of its own shell, and a plain mouse to the ones without one", () => {
  expect(drawing("Razer", "DeathAdder Essential")).toBe("deathadder");
  expect(drawing("Razer", "DeathAdder V3 Pro (Wireless)")).toBe("deathadder-v3");
  expect(drawing("Razer", "DeathAdder V2")).toBe("generic");
  expect(drawing("Razer", "Naga Left Handed Edition 2020")).toBe("naga-left");
  expect(drawing("SteelSeries", "Rival 3")).toBe("rival-3");
  expect(drawing("SteelSeries", "Rival 300S")).toBe("generic");
  expect(nameOf(0xc09a)).toBe("pro-2");
});

it("has a file for every drawing it names", () => {
  for (const m of mice) expect(files, m.name).toContain(`../assets/mice/${nameOf(0, m.name)}.svg`);
});
