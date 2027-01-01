/** How the app says something: a button answers for itself, and the rest is a sheet. Nothing drops in at the top. */
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { ANSWER_MS, answer } from "../chrome";
import { openSheet, tell } from "../sheet";

afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });
const host = (): HTMLElement => {
  const app = document.createElement("div"); app.id = "app";
  document.body.replaceChildren(app);
  return app;
};

it("has no message that drops in at the top and goes by itself, anywhere", () => {
  const files = readdirSync("src/ui").filter((f) => /\.(ts|css)$/.test(f) && f !== "game.css");
  expect(files.length).toBeGreaterThan(50);
  for (const f of files) expect(readFileSync(`src/ui/${f}`, "utf8"), f).not.toMatch(/toast/i);
});

it("lets what was pressed say what came of it, and is then itself again", () => {
  vi.useFakeTimers();
  const b = document.createElement("button"), mark = document.createElement("i");
  b.append(mark, "Copy");
  answer(b, "Could not copy"); answer(b, "Copied"); answer(b, "Copied");
  expect(b.textContent).toBe("Copied");
  vi.advanceTimersByTime(ANSWER_MS);
  expect([b.textContent, b.firstChild]).toEqual(["Copy", mark]);
  answer(b, "Copied");
  b.textContent = "Something else";
  vi.advanceTimersByTime(ANSWER_MS);
  expect(b.textContent, "it took back what it was given since").toBe("Something else");
});

it("stays until it is put away, by the button, the dark round it or Escape", () => {
  const app = host(), up = (): HTMLElement | null => document.querySelector(".sheet");
  for (const away of [
    () => up()!.querySelector<HTMLButtonElement>(".buyask-no")!.click(), () => up()!.click(),
    () => up()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  ]) {
    tell(app, "The match was cancelled", "Nothing was lost.");
    expect(up()!.textContent).toBe("The match was cancelledNothing was lost.OK");
    up()!.querySelector<HTMLElement>(".buyask-card")!.click();
    expect(up()).not.toBeNull();
    away();
    expect(up()).toBeNull();
  }
  openSheet(app, "Open it?", [], document.createElement("button"));
  expect(up()!.querySelector(".buyask-no")!.textContent).toBe("Cancel");
});
