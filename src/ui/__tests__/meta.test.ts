/**
 * The progression screens, driven the way a player drives them.
 *
 * jsdom gives no canvas, so portraits come back null — that is deliberate: it proves the
 * screens survive a context they cannot draw into, which is the same failure mode as a
 * hidden tab (PROJECT_GUIDE.md §10). Everything asserted here is structure and state, never looks.
 */
import { speciesCoverFor } from "../species-covers";
import { App } from "../app";
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  chamberGain, CHAMBER_MAX, DEF, HIVE_COOLDOWN, HIVE_GROW_EVERY, KEEP_NORMAL, PROD, SPECIES_LEVEL_MAX,
  SPECIES, TIERS as RARITY, TRAVEL_RANGE, chamberCost, researchCost,
} from "../../engine";
import type { SpeciesId } from "../../engine";
import {
  COLONY_START, GRANARY_LEVELS, MemoryStore, ProfileStore, REGIONS,
  QUESTS_PER_DAY, RESEARCH_TOTAL_MAX, ROAD_AVATARS, ROAD_CHAPTERS, ROAD_CHAPTER_STOPS, ROAD_STOPS, SPECIES_UNLOCK, TIERS, TOUR_VERSION, productForSpecies,
  traitDef, avatarName, chapterOf, compact, exact, freeReward, granaryFull, passReward, regionName, regionOf, roadKey, stopColony, tierOf,
} from "../../platform";
import { chamberArt, roomArt } from "../anthill-art";
import type { RoomId } from "../anthill-art";
import { buildAnthill } from "../anthill";
import { CHAMBERS, CHAMBER_UNLOCK_AT, UNLOCK_PARTS } from "../../platform";
import { buildProfile } from "../profile";
import { clockOf, colonyBanner, granaryPill } from "../chrome";
import { LEVEL_MAX, buildAntarium, levelOf } from "../antarium";
import { buildSpeciesPage } from "../species";
import type { EngineEvent } from "../../engine";
import { dayIndex, questDef } from "../../platform";
import { scoreQuestEvents } from "../../platform";
import { AVATAR_IDS, FREE_AVATARS } from "../../platform";
import { buildQuests } from "../quests";
import { buildDaily } from "../daily";
import { LEVEL_UP_MS, ROOM_OPENS_MS } from "../level-up";
import { buildColonyRoad } from "../road";
import { shelfArt } from "../shelf";
import { buildRules } from "../rules";

/**
 * A profile with exactly the balances a test asks for. Set explicitly rather than topped
 * up, because a new profile arrives with a starting grant of mycelium.
 */
const store = (mycel = 0, pheromone = 0, colony = COLONY_START): ProfileStore => {
  const s = new ProfileStore(new MemoryStore());
  s.update((p) => { p.mycel = mycel; p.pheromone = pheromone; p.colony = colony; });
  return s;
};

const click = (el: Element | null | undefined): void => {
  expect(el, "expected a clickable element").toBeTruthy();
  (el as HTMLElement).click();
};

// jsdom has no 2D context and logs a "not implemented" error for every portrait. Returning
// null is exactly what the screens must already handle, so make it explicit and quiet.
HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];

beforeEach(() => { document.body.replaceChildren(); });

/**
 * THE ANTHILL IS A PLACE, so the screen is a picture of one.
 *
 * It was five cards down a page — an honest table of upgrades with nothing whatever to do
 * with an ant colony. Then it was a cross-section: a shaft with chambers either side of
 * it. It is a SOIL PROFILE now — one band of earth per upgrade, top to bottom, lighter to
 * darker, with the whole of each upgrade on its own band.
 */
describe("anthill screen", () => {
  /**
   * THE NEST IS A SOIL PROFILE NOW, and the band is where everything happens.
   *
   * It was a shaft with rooms either side of it, each a button onto a panel that held the
   * description, the comparison, the squares and the price. The redesign puts all of that
   * ON the layer — "block should also show immediately what the upgrade is and it should
   * also have button for upgrade immediately there" — and leaves the description behind a
   * `!`. These tests follow the thing, not the markup it used to wear.
   */
  it("lays the nest out as one layer per upgrade, top to bottom", () => {
    const root = buildAnthill(store());
    const bands = Array.from(root.querySelectorAll<HTMLElement>(".hz:not(.hz-surface)"));
    // The granary is the first layer down and is NOT a chamber: it changes the colony
    // between matches rather than changing a match (platform/granary.ts).
    expect(bands.length).toBe(Object.keys(CHAMBER_MAX).length + 1);
    expect(bands.map((b) => b.dataset.chamber))
      .toEqual(["granary", ...CHAMBERS.map((c) => c.id)]);
    expect(root.textContent).toContain("Royal Chamber");
    // ...and the title's own band is the first of them all, so the screen is ground from
    // its first pixel rather than a page with ground under it.
    expect(root.querySelector(".hzs")?.firstElementChild?.className)
      .toContain("hz-surface");
    expect(root.querySelector(".hz-surface .screenh")?.textContent).toBe("Anthill");
  });

  /**
   * EVERYTHING THE BAND OWES, on the band: what the upgrade is, how far it is dug, what
   * it does, and the price. Nothing here is behind a tap.
   */
  it("states the upgrade, its squares, its effect and its price on the layer", () => {
    const s = store(100_000);
    s.buyChamber("royal");
    const band = buildAnthill(s).querySelector<HTMLElement>('[data-chamber="royal"]');
    expect(band?.querySelector(".hz-nm")?.textContent).toBe("Royal Chamber");
    expect(band?.querySelectorAll(".pip")).toHaveLength(CHAMBER_MAX.royal);
    expect(band?.querySelectorAll(".pip.on")).toHaveLength(1);
    /*
     * AND A STAT ROW OF ITS OWN UNDER THE BLOCK — a mark, what the stat reads NOW, and in
     * green what one more level would add. "Under it should be dedicated full width area
     * for what is actually increased. We need a bold simple icon on the left and nmbered
     * value next to it."
     *
     * The green figure is the INCREASE, never the total: it is the only number on the
     * screen that answers "what does this button actually buy me". It used to be a grey
     * sentence inside the row — "Base hatches +1 soldier per turn" — which read as the
     * small print beside a name and a price.
     */
    /*
     * ...AND THE SQUARES AND THE STRIP SHARE ONE CARD, the app's standard block: "that
     * part needs to be same width as the levels indicator. That one and level should be
     * wrapped in our standard block template." They are one fact — how far along this
     * room is and what the next step of it is worth — so they cannot be two widths.
     */
    const card = band?.querySelector(".hz-block");
    expect(card?.querySelector(".pips"), "the squares left the block").toBeTruthy();
    expect(card?.querySelector(".hz-gain"), "the stat row left the block").toBeTruthy();
    /*
     * ...AT THE SAME WIDTH — "value box is lenger then levels for some reason, should be
     * the same width". jsdom measures nothing, so what is held is the MECHANISM: the
     * squares stretch uncapped inside the block, which is the only way a row of five and
     * the strip under it come out the same. The cap existed because the granary had
     * seven levels and a chamber five; the granary has five now, so it is gone. Measured
     * in a browser at 390: 191.5 against 191.5.
     */
    const sheetWidth = readFileSync(resolve(__dirname, "..", "anthill.css"), "utf8");
    const pipRule = /#app #anthill \.hz \.pip \{([^}]*)\}/.exec(sheetWidth)?.[1] ?? "";
    expect(pipRule.replace(/\/\*[\s\S]*?\*\//g, ""),
      "the squares are capped and no longer fill the block")
      .toMatch(/max-width:\s*none/);

    const gain = band?.querySelector(".hz-gain");
    expect(gain?.querySelector("svg"), "no mark on the stat row").toBeTruthy();
    expect(gain?.querySelector(".hz-gain-k")?.textContent).toBe("At start");
    expect(gain?.querySelector(".hz-gain-v")?.textContent, "the figure is not what it reads now")
      .toBe("1");
    expect(gain?.querySelector(".hz-gain-up")?.textContent, "the green figure is not the increase")
      .toBe("+1");
    expect(band?.querySelector(".hz-eff"), "the sentence came back").toBeNull();

    /*
     * THE GREEN FIGURE IS THE SAME SIZE AS THE WHITE ONE, and it PULSES: "that indicator
     * for how much they get on the next level should be same font size and should
     * slightly and slowly pulse in opacity change indicating that it's only after you
     * upgrade." They are two halves of one reading — what you have and what you would
     * have — and set smaller the second half read as a footnote on the first. The pulse
     * is the only thing on the strip that says one of them has not happened yet.
     *
     * jsdom runs no animations and computes no cascade, so this is read out of the file:
     * both figures take their size from the same expression, and the green one carries a
     * slow opacity keyframe that a reduced-motion reader does not get.
     */
    const sheet = readFileSync(resolve(__dirname, "..", "anthill.css"), "utf8");
    const sizeOf = (cls: string): string | undefined =>
      new RegExp(`\\.${cls} \\{[^}]*font-size:\\s*([^;]+);`).exec(sheet)?.[1];
    expect(sizeOf("hz-gain-v"), "the figure has no size").toBeTruthy();
    expect(sizeOf("hz-gain-up"), "the two figures are set at different sizes")
      .toBe(sizeOf("hz-gain-v"));
    const pulse = /\.hz-gain-up \{[^}]*animation:\s*([\w-]+)\s+([\d.]+)s/.exec(sheet);
    expect(pulse, "the increase does not pulse").toBeTruthy();
    expect(Number(pulse![2]), "the pulse is not slow").toBeGreaterThanOrEqual(2);
    const frames = sheet.slice(sheet.indexOf(`@keyframes ${pulse![1]!}`));
    expect(frames.slice(0, 120), "the pulse is not an opacity change")
      .toMatch(/opacity:\s*\.?\d/);
    const quiet = sheet.indexOf("prefers-reduced-motion");
    expect(sheet.slice(quiet, quiet + 200), "the pulse ignores reduced motion")
      .toMatch(/\.hz-gain-up \{ animation: none/);
    expect(band?.querySelector(".buybtn"), "no price on the band").toBeTruthy();
    // ...and NOTHING ELSE. The "Level n / max" caption lasted one build: the squares
    // already say how far along a room is, and a line of words saying it again was the
    // second thing on a band whose whole point is that nothing on it is spare.
    expect(band?.querySelector(".hz-lv"), "the level caption came back").toBeNull();
    // The description is nowhere: the `!` and the panel it opened are gone, so
    // every upgrade states itself on its own layer and nothing is behind a tap.
    expect(band?.textContent, "the whole description came back to the band")
      .not.toContain("A deeper chamber lets the queen");
    expect(band?.querySelector(".hz-why"), "the ! came back").toBeNull();
  });

  it("has nothing left to open on a layer", () => {
    const root = buildAnthill(store(100_000));
    document.body.replaceChildren(root);
    expect(root.querySelector(".hz-why"), "a control to open something came back").toBeNull();
    expect(document.querySelector(".hill-popup"), "a panel came back").toBeNull();
  });

  it("buys a level from the band and redraws it with the new one", () => {
    const s = store(chamberCost(0));
    const root = buildAnthill(s);
    click(root.querySelector<HTMLButtonElement>('[data-chamber="royal"] .buybtn'));
    expect(s.get().hill.royal).toBe(1);
    expect(root.querySelectorAll('[data-chamber="royal"] .pip.on')).toHaveLength(1);
    // Spent down to nothing, so the button must now be dead rather than merely wrong.
    expect(root.querySelector<HTMLButtonElement>('[data-chamber="royal"] .buybtn')?.disabled)
      .toBe(true);
  });

  it("does not spend when the player cannot afford the level", () => {
    const s = store(chamberCost(0) - 1);
    const root = buildAnthill(s);
    const btn = root.querySelector<HTMLButtonElement>('[data-chamber="royal"] .buybtn');
    expect(btn?.disabled).toBe(true);
    click(btn);                                  // a disabled button still takes the tap
    expect(s.get().hill.royal ?? 0).toBe(0);
    expect(s.get().mycel).toBe(chamberCost(0) - 1);
  });

  it("shows MAX instead of a price once a chamber is capped", () => {
    const s = store(100_000);
    for (let i = 0; i < CHAMBER_MAX.royal; i++) s.buyChamber("royal");
    const root = buildAnthill(s);
    expect(root.querySelector('[data-chamber="royal"] .buybtn')?.textContent).toBe("MAX");
    expect(root.querySelector('[data-chamber="royal"]')?.className).toContain("maxed");
    // ...and nothing green either: there is no next level, so there is no increase to
    // offer, and a figure there would be the screen selling what it has run out of.
    expect(root.querySelector('[data-chamber="royal"] .hz-gain-up'),
      "a capped room still offers an increase").toBeNull();
    // The figure is what the room is WORTH, not how many squares are lit: ten levels pay
    // six soldiers (engine/config.ts chamberGain), and the squares already say "ten".
    expect(root.querySelector('[data-chamber="royal"] .hz-gain-v')?.textContent)
      .toBe(String(chamberGain.royal(CHAMBER_MAX.royal)));
  });

  /**
   * ONE DARK GROUND. It was seven soils with wavy edges; straight edges and then no colours
   * at all were asked for: "put it same dark gray as it is in the background in the daily
   * challenges".
   */
  it("lies on the same dark ground as every other screen, with nothing painted on it", () => {
    const root = buildAnthill(store());
    expect(root.querySelector(".hzs")?.parentElement).toBe(root);

    const sheet = readFileSync(resolve(__dirname, "..", "anthill.css"), "utf8");
    const rules = [...sheet.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const painted = rules.filter(([, on, what]) => /\.hzs?(?:-surface|\.locked|:[\w-]+)?\s*$/.test(on!.trim())
      && /background|filter|mask/.test(what!)).map(([, on]) => on!.trim());
    expect(painted, "a room has a ground of its own").toEqual([]);
    expect(sheet).toMatch(/--hill-ground: var\(--hud-face, #1c1e25\);\s*background: var\(--hill-ground\)/);
    // Its blocks wear the frame the buttons and every other block do, and nothing of their own.
    const framed = /#app :is\(([^)]*)\),\s*#app #setupBoard \{/.exec(
      readFileSync(resolve(__dirname, "..", "panels.css"), "utf8"))![1]!.split(/,\s*/);
    expect(framed).toEqual(expect.arrayContaining([".hz-block", ".hz-lock"]));
    for (const [, on, what] of rules) {
      if (/\.hz-(?:block|lock)$/.test(on!.trim())) expect(what).not.toMatch(/box-shadow|border|outline/);
    }
    expect(sheet, "a room that is locked is not a card").toMatch(/\.hz-lock \{[^}]*background: var\(--hud-card\)/);

    /*
     * AND THE LEVEL SQUARES ARE THE SPECIES PAGE'S — "level indicator needs to be the
     * same as in the species. Maybe just that yellow instead of green. But should be
     * clear squares." That row is `flex: 1 1 0` squares filling what holds them, not a
     * line of small ones at a fixed size.
     *
     * `height: auto` is the part worth holding. The legacy stylesheet is verbatim and
     * gives every `.pip` in the app `height: 5px`; a declared height beats `aspect-ratio`
     * however specific the ratio's selector is, so without it the row draws DASHES. It
     * was measured that way twice — once at the legacy 5px and once at a fixed 30.
     */
    const pip = (/#app #anthill \.hz \.pip \{([^}]*)\}/.exec(sheet)?.[1] ?? "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(pip, "the squares do not stretch the way the species page's do")
      .toMatch(/flex:\s*1 1 0/);
    expect(pip, "the squares are not square").toMatch(/aspect-ratio:\s*1/);
    expect(pip, "the legacy 5px height still wins and the row draws dashes")
      .toMatch(/[^-]height:\s*auto/);
    expect(sheet, "the filled squares are not the app's gold")
      .toMatch(/#app #anthill \.hz \.pip\.on \{ background: var\(--gold\); \}/);
  });

  /* ------------------------------------------------------- THE LAYERS OPEN DOWNWARD */

  /**
   * ASKED FOR DIRECTLY: "first one is unlocked from the start, second only unlocks when
   * you upgrade first one to level 3, third one unlock when you upgrade second to level
   * 3, and so on for the rest. Locked layers should be dimmed with lock icon in the
   * middle."
   *
   * The gate is the STORE's, not the screen's: a rule a screen enforces holds only until
   * something else calls the store.
   */
  it("opens each layer only once the one above it is dug three levels deep", () => {
    const s = store(100_000);
    const bandFor = (root: HTMLElement, id: string): HTMLElement | null =>
      root.querySelector<HTMLElement>(`[data-chamber="${id}"]`);

    let root = buildAnthill(s);
    expect(bandFor(root, "royal")?.className, "the first chamber is not open from the start")
      .not.toContain("locked");
    expect(bandFor(root, "brood")?.className, "the second is open before the first is dug")
      .toContain("locked");
    // A LOCKED LAYER HOLDS THE LOCK AND NOTHING ELSE: no name, no squares, no effect,
    // no picture and no price — "no content should be in that layer except the lock and
    // note of what they need to do to unlock it".
    const shut = bandFor(root, "brood");
    expect(shut?.querySelector(".hz-lock svg"), "no lock on a locked layer").toBeTruthy();
    expect(shut?.textContent).toBe(`Royal Chamber Lv ${CHAMBER_UNLOCK_AT}`);
    for (const sel of [".hz-nm", ".pip", ".hz-eff", ".buybtn", ".hz-art", ".hz-why"]) {
      expect(shut?.querySelector(sel), `a locked layer still carries ${sel}`).toBeNull();
    }
    // ...and the store refuses it, whatever the screen draws.
    expect(s.buyChamber("brood"), "a locked chamber was sold").toBe(false);

    for (let i = 0; i < CHAMBER_UNLOCK_AT; i++) s.buyChamber("royal");
    root = buildAnthill(s);
    expect(bandFor(root, "brood")?.className, "three levels did not open the next layer")
      .not.toContain("locked");
    expect(bandFor(root, "soldierCaste")?.className, "it opened the whole nest")
      .toContain("locked");
  });

  describe("a level going up", () => {
    const hill = (royal: number) => {
      const s = store(100_000);
      for (let i = 0; i < royal; i++) s.buyChamber("royal");
      vi.useFakeTimers();
      const heard: string[] = [], root = buildAnthill(s, (cue) => heard.push(cue));
      const room = (id: string): HTMLElement => root.querySelector<HTMLElement>(`[data-chamber="${id}"]`)!;
      return { s, root, room, heard, later: (ms: number) => { vi.advanceTimersByTime(ms); },
        buy: (id: string) => { room(id).querySelector<HTMLButtonElement>(".buybtn")!.click(); } };
    };
    const rows = (root: HTMLElement): string[] =>
      Array.from(root.querySelectorAll<HTMLElement>(".lv-up"), (r) => r.closest<HTMLElement>("[data-chamber]")!.dataset.chamber!);
    afterEach(() => { vi.useRealTimers(); });

    it("fills the square that was bought, and runs its light over the levels there are", () => {
      const { root, room, buy } = hill(3);
      expect(root.querySelector(".lv-up, .lv-new, .lv-shine"), "opening the screen is not a level").toBeNull();
      buy("royal");
      expect(rows(root)).toEqual(["royal"]);
      const squares = Array.from(room("royal").querySelectorAll(".pip"));
      expect(squares.map((p) => p.classList.contains("lv-new")).indexOf(true)).toBe(3);
      expect(squares.filter((p) => p.classList.contains("lv-new"))).toHaveLength(1);
      expect(room("royal").querySelectorAll(".lv-shine")).toHaveLength(1);
      expect(room("royal").querySelector<HTMLElement>(".pips")!.style.getPropertyValue("--share")).toBe("0.4");
    });

    it("is not cut short by the next thing bought", () => {
      const { s, root, room, buy, later } = hill(3);
      buy("royal");
      const line = room("royal").querySelector(".lv-shine");
      later(300);
      buy("brood");
      expect(rows(root)).toEqual(["royal", "brood"]);
      expect(room("royal").querySelector(".lv-shine"), "it began again").toBe(line);
      later(LEVEL_UP_MS - 300);
      expect(rows(root), "it was left on, and would play again with the screen").toEqual(["brood"]);
      expect(room("royal").querySelector(".lv-new, .lv-shine")).toBeNull();
      // Two in one room: the first is full, and the second is the one that fills.
      buy("brood");
      later(100);
      buy("brood");
      expect(room("brood").querySelectorAll(".lv-shine")).toHaveLength(1);
      const squares = Array.from(room("brood").querySelectorAll(".pip"), (p) => p.classList.contains("lv-new"));
      expect([squares.filter(Boolean).length, squares.indexOf(true)]).toEqual([1, s.get().hill.brood! - 1]);
      later(LEVEL_UP_MS);
      expect(rows(root)).toEqual([]);
    });

    it("is heard, and so is the room that opens", () => {
      const { heard, buy, root } = hill(CHAMBER_UNLOCK_AT - 2);
      expect(heard).toEqual([]);
      buy("royal");
      expect(heard).toEqual(["levelUp"]);
      buy("royal");
      expect(heard.splice(0)).toEqual(["levelUp", "levelUp", "unlock"]);
      root.querySelector<HTMLButtonElement>('[data-chamber="granary"] .buybtn')!.click();
      expect(heard).toEqual(["levelUp"]);
    });

    it("opens the room under it from the lock it was, once", () => {
      const { root, room, buy, later } = hill(CHAMBER_UNLOCK_AT - 1);
      const said = room("brood").textContent;
      buy("royal");
      expect(Array.from(root.querySelectorAll<HTMLElement>(".opens"), (r) => r.dataset.chamber)).toEqual(["brood"]);
      const lock = room("brood").querySelector(".hz-block > .hz-unlock")!;
      expect(lock.textContent).toBe(said);
      expect(lock.querySelectorAll("svg")).toHaveLength(2);
      expect(lock.getAttribute("aria-hidden")).toBe("true");
      later(500);
      buy("royal");
      expect(room("brood").className, "buying on cut it short").toContain("opens");
      expect(room("brood").querySelector(".hz-unlock"), "it began again").toBe(lock);
      later(ROOM_OPENS_MS - 500);
      expect(root.querySelector(".opens, .hz-unlock")).toBeNull();
    });

    it("is over when it says it is, starts as the locked room was, and is only for who wants movement", () => {
      const sheet = readFileSync(resolve(__dirname, "..", "level-up.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      const ends = (of: string): number => Math.max(...[...sheet.matchAll(
        new RegExp(`animation: ${of}-[\\w-]+ (\\d+)ms[^;]*?(?:calc\\(var\\(--at\\) \\+ (\\d+)ms|var\\(--at\\)| (\\d+)ms)`, "g"))]
        .map(([, lasts, after, plain]) => Number(lasts) + Number(after ?? plain ?? 0)));
      expect(ends("lv")).toBe(LEVEL_UP_MS);
      const begins = Number(/--at: (\d+)ms/.exec(sheet)![1]), last = Number(/animation-delay: calc\(var\(--at\) \+ (\d+)ms/.exec(sheet)![1]);
      expect(begins + Math.max(ends("hz"), last + 320)).toBeLessThanOrEqual(ROOM_OPENS_MS);
      // The sound has its parts where the picture does.
      const after = (name: string): number => Number(new RegExp(`${name} [^;]*?var\\(--at\\) \\+ (\\d+)ms`).exec(sheet)![1]);
      expect([begins, begins + after("hz-sprung"), begins + after("hz-card-in")])
        .toEqual([UNLOCK_PARTS.rattle, UNLOCK_PARTS.spring, UNLOCK_PARTS.room].map((t) => t * 1000));
      const tall = /\.hz-lock \{[^}]*min-height: (\d+px)/.exec(readFileSync(resolve(__dirname, "..", "anthill.css"), "utf8"))![1]!;
      expect(sheet).toContain(`@keyframes hz-card-in { from { height: ${tall}; }`);
      expect(/\.opens \.hz-unlock \{[^}]*\sheight: (\d+px)/.exec(sheet)![1]).toBe(tall);
      const still = sheet.split("@media (prefers-reduced-motion: no-preference) {")[0]!;
      expect(still).toMatch(/\.lv-shine, \.hz-unlock \{ display: none; \}/);
      expect(still).not.toContain("animation");
    });
  });

  it("says what each room does from the mark at the end of its name", () => {
    const s = store(100_000), root = buildAnthill(s), said = new Set<string>();
    document.body.replaceChildren(root);
    for (let i = 0; i < CHAMBER_UNLOCK_AT; i++) for (const c of CHAMBERS) s.buyChamber(c.id);
    const all = buildAnthill(s);
    document.body.replaceChildren(all);
    const rooms = Array.from(all.querySelectorAll<HTMLElement>("[data-chamber]:not(.locked)"));
    expect(rooms.length).toBeGreaterThan(2);
    for (const room of rooms) {
      const mark = room.querySelector(".hz-head")!.lastElementChild as HTMLButtonElement;
      expect(mark.className, "not the mark the ant picker has").toContain("setup-info");
      mark.click();
      const popup = document.querySelector(".says")!;
      expect(popup.querySelector("h2")?.textContent).toBe(room.querySelector(".hz-nm")?.textContent);
      const words = popup.querySelector(".trait-detail-note")!.textContent!;
      const chamber = CHAMBERS.find((c) => c.id === room.dataset.chamber);
      expect(words).toMatch(chamber ? new RegExp(`^${chamber.desc}$`) : /grows by itself.*home screen/);
      said.add(words);
      const id = room.dataset.chamber as RoomId, scene = popup.querySelector<HTMLImageElement>(".says-art > img")!;
      expect(scene.getAttribute("src"), "not this room's painting").toBe(roomArt[id]);
      expect(scene.width / scene.height, "not the shape of its frame").toBe(5 / 4);
      expect(room.querySelector(".hz-head > img.hz-art")?.getAttribute("src"), "no picture beside its name").toBe(chamberArt[id]);
      popup.querySelector<HTMLButtonElement>(".trait-detail-close")!.click();
      expect(document.querySelector(".says")).toBeNull();
    }
    expect(said.size, "two rooms say the same").toBe(rooms.length);
    expect(new Set([...Object.values(roomArt), ...Object.values(chamberArt)]).size).toBe(2 * (CHAMBERS.length + 1));
    expect(readFileSync(resolve(__dirname, "..", "anthill.css"), "utf8"))
      .toMatch(/says-art:has\(> \.hz-scene\) \{ aspect-ratio: 5 \/ 4; \}/);
    expect(root.querySelector(".hz.locked .hz-info"), "a locked room has nothing to say yet").toBeNull();
  });

  /**
   * ...AND LEVELS ALREADY DUG DO NOT OPEN IT.
   *
   * There was a clause keeping a chamber reachable once a save had any level in it, so
   * nobody who played before the chain would meet a room they could no longer buy. It is
   * gone, asked for directly: "you can see that I already have all upgrades somewhat done
   * since i did it before the changes. That shouldn't matter, it should be locked anyway."
   *
   * The LEVELS are kept and go on working in a match — the gate is about what can be
   * bought, not about taking anything away — and that is the half worth holding, because
   * it is the half a careless fix would break.
   */
  it("locks a chamber the nest has not reached, however many levels a save has in it", () => {
    const s = store(100_000);
    s.update((p) => { p.hill = { ...p.hill, gland: 2 }; });
    expect(s.chamberUnlocked("gland"), "old levels opened a layer the chain has not")
      .toBe(false);
    expect(s.buyChamber("gland"), "a locked chamber was sold to an old save").toBe(false);
    expect(buildAnthill(s).querySelector('[data-chamber="gland"]')?.className)
      .toContain("locked");
    // Kept, not taken: the chamber still has its levels and still does its job.
    expect(s.get().hill.gland).toBe(2);
  });

  /* -------------------------------------------------------------- THE GRANARY */

  /**
   * THE COLONY GROWS WHILE NOBODY IS PLAYING, and the granary's layer is the one with a
   * chapter on it as well as a price — a level the road has not reached must say WHEN
   * rather than offering a price it would refuse.
   */
  /**
   * THE GRANARY IS A PERCENTAGE — "granary should be percentage based. Therefore it
   * meaningfully impacts at every stage of the game."
   *
   * What it shows is a FULL STORE as a share of one win, and the point of the figure is
   * that it does not move with the colony: the rate has always been `winnings(colony) /
   * hours`, so a store has always been the same fraction of a victory whatever the
   * colony — it just did not SAY so while it read "+15/h". That it reads the same on a
   * tiny colony and a huge one is the assertion worth having, because it is the whole
   * claim.
   */
  it("states the granary as a share of a win an hour, the same at any colony size", () => {
    const figure = (colony: number): string | undefined => {
      const s = store(0, 0, colony);
      s.update((p) => { p.granary = 2; });
      return buildAnthill(s).querySelector('[data-chamber="granary"] .hz-gain-v')
        ?.textContent ?? undefined;
    };
    expect(figure(400)).toMatch(/^\d+\.\d%$/);
    expect(figure(400), "the share moved with the colony").toBe(figure(5_000_000));

    const s = store(0, 0, 10_000);
    s.update((p) => { p.granary = 2; });
    const gain = buildAnthill(s).querySelector('[data-chamber="granary"] .hz-gain');
    // PER HOUR, NOT PER STORE — "granary is not of a win per store. Should be small flat
    // percentage of what it generates per hour." The limit is the same at every level; it is
    // simply not the thing the upgrade button is selling.
    //
    // ...AND NAMED FOR WHERE IT LANDS: "it's just per hour, it's collected here where it
    // says foraging". The home pill reads "+0.3/h FORAGING", so the word is the same on
    // both screens and neither of them explains a ratio.
    expect(gain?.querySelector(".hz-gain-k")?.textContent).toBe("Foraging/h");
    // AND WHAT THE NEXT LEVEL ADDS, in the same units.
    expect(gain?.querySelector(".hz-gain-up")?.textContent).toMatch(/^\+\d+\.\d%$/);
  });

  // An undug granary is a hole: it stores nothing, so it is worth none of a win.
  it("reads zero on a granary nobody has dug", () => {
    const root = buildAnthill(store(0, 0, 10_000));
    expect(root.querySelector('[data-chamber="granary"] .hz-gain-v')?.textContent)
      .toBe("0.0%");
  });

  it("names the chapter that opens the next level instead of pricing it", () => {
    const s = store(100_000);
    s.update((p) => { p.granary = 1; });      // dug once; the gate is on the second
    expect(chapterOf(s.get().colony)).toBeLessThan(GRANARY_LEVELS[1]!.chapter);
    const band = buildAnthill(s).querySelector('[data-chamber="granary"]');
    expect(band?.querySelector(".glock")?.textContent)
      .toBe(`Chapter ${GRANARY_LEVELS[1]!.chapter}`);
    expect(band?.querySelector(".buybtn"), "priced a level the road has not reached")
      .toBeNull();
  });

  it("sells the next level once the chapter is open, and digs it", () => {
    const s = store(100_000);
    s.update((p) => {
      p.granary = 1;
      p.colony = stopColony((GRANARY_LEVELS[1]!.chapter - 1) * ROAD_CHAPTER_STOPS + 1);
    });
    const root = buildAnthill(s);
    expect(root.querySelector(".glock"), "still gated with the chapter reached").toBeNull();
    click(root.querySelector<HTMLButtonElement>('[data-chamber="granary"] .buybtn'));
    expect(s.get().granary).toBe(2);
    expect(root.querySelectorAll('[data-chamber="granary"] .pip.on')).toHaveLength(2);
  });

  /**
   * The word "MYCEL" after the figure named the currency its own mark already names, and it
   * was the widest thing in the header — which pushed the centred title off the middle.
   */
  it("shows the currency as a mark and a figure, not a word", () => {
    const chip = buildAnthill(store()).querySelector(".mycelchip");
    // The mark is a picture either way, so the chip's text is the figure and nothing else.
    expect(chip?.textContent?.trim()).toBe("0");
    // `svg, .hudmark`, never the tag alone: a resource is the PAINTED mark now and a
    // painted one is an `<img>` (§ A RESOURCE IS ALWAYS THE PAINTED MARK). This test
    // named `svg` and failed the day the currency was painted, with the chip correct —
    // the same two-tag trap the stylesheet is swept for. What the chip owes is A MARK.
    expect(chip?.querySelector("svg, .hudmark"), "the mark went with the word").not.toBeNull();
  });

  /**
   * THE BLUE ARROW ON A COLONY THAT CAN BE LEVELLED, asked for directly: "I want arrow
   * up tag for any owned species that player has enough resources to upgrade. Should be
   * blue tag. Same animation and size."
   *
   * The thing worth holding is that it is the SAME OBJECT as the red ones — it carries
   * `.newtag`, so the circle, the hairline and the four-second juggle come from one
   * rule — and that it never appears on a tile the purchase would refuse.
   */
  it("flags a colony the player can afford to level, and only that one", () => {
    const s = store(0, researchCost(0));
    s.grantSpecies("ghost");
    s.grantSpecies("pharaoh");
    // Pharaoh is already at the cap, so there is nothing left to buy on it.
    s.update((p) => { p.research = { pharaoh: { level: SPECIES_LEVEL_MAX } }; });
    // ...and one colony was never bought at all, so it cannot be levelled.
    const unowned = Object.keys(SPECIES).find((id) => !s.isUnlocked(id as SpeciesId))!;

    const root = buildAntarium(s, { onOpenSpecies: () => {} });
    const flagged = (id: string): Element | null =>
      root.querySelector(`.ccard[data-ant="${id}"] .uptag`);
    expect(flagged("ghost"), "an affordable level is not flagged").toBeTruthy();
    expect(flagged("pharaoh"), "a maxed colony is flagged anyway").toBeNull();
    expect(flagged(unowned), "an unowned colony is flagged anyway").toBeNull();

    // ONE OBJECT WITH THE RED ONES: the shape and the juggle come from `.newtag`.
    expect(flagged("ghost")?.classList.contains("newtag"),
      "the arrow is not the same badge as the red ones").toBe(true);
    expect(flagged("ghost")?.getAttribute("aria-hidden")).toBe("true");
    expect(flagged("ghost")?.querySelector("svg"), "the arrow is not drawn").toBeTruthy();

    // ...and one crystal short of the price says nothing.
    const broke = store(0, researchCost(0) - 1);
    broke.grantSpecies("ghost");
    expect(buildAntarium(broke, { onOpenSpecies: () => {} })
      .querySelector(`.ccard[data-ant="ghost"] .uptag`),
    "a colony the player cannot afford to level is flagged").toBeNull();

    // BLUE, AND A CIRCLE. jsdom paints nothing, so this is read out of the file.
    const sheet = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    const rule = sheet.slice(sheet.indexOf("\n.uptag {"));
    const body = rule.slice(0, rule.indexOf("}"));
    /*
     * ONE TOKEN FOR THE UPGRADE BLUE. The trait slot's "ADD" and the nest tab's trait
     * mark take the same colour — "let's actually have it same blue as the one in the
     * upgrade" — so the colour is named once and the badge reads it; a literal spelled
     * out twice is two places for it to drift.
     */
    expect(body, "the arrow badge is not the upgrade blue").toMatch(/background:\s*var\(--upmark\)/);
    expect(sheet, "the upgrade blue is not defined").toMatch(/--upmark:\s*#[0-9a-f]{6}/);
    expect(body, "the arrow badge is not a circle").toMatch(/border-radius:\s*50%/);
    expect(body, "the arrow badge is not the red badges' size").toMatch(/width:\s*22px/);
  });

  /**
   * THE SAME BLUE ARROW IN THE NEST, asked for directly: "we need to have that in anthill
   * as well." Both of the Anthill's purchases wear it — a chamber and the granary — and
   * the granary is the one with a SECOND gate on it, a chapter as well as a price.
   */
  /**
   * THE NEST'S "SOMETHING IS AFFORDABLE" LIVES ON THE TAB, NOT ON A BAND.
   *
   * A band carried the blue arrow for two builds — on its corner, then on the room's own
   * picture — and lost it ("no need for upgrade tag on the icons"). It was redundant the
   * moment the price moved onto the band: a green button with a figure on it already
   * says the level can be bought. What the mark is actually FOR is a screen the player
   * is not looking at, which is the bottom bar's job (`paintNavTags` in app.ts).
   *
   * So what the Anthill owes is the two predicates that bar reads, and that no band
   * draws one of its own.
   */
  it("leaves the upgrade arrow to the tab, and answers it from the store", () => {
    const rich = store(100_000, 0, COLONY_START);
    expect(rich.canUpgradeChamber(CHAMBERS[0]!.id), "an affordable chamber says no")
      .toBe(true);
    expect(rich.anthillUpgradable(), "a full purse digs nothing").toBe(true);
    expect(buildAnthill(rich).querySelector(".uptag"), "a band grew an arrow of its own")
      .toBeNull();

    // An empty purse can buy nothing, so the tab says nothing.
    expect(store(0, 0, COLONY_START).anthillUpgradable()).toBe(false);

    // A LOCKED LAYER IS NEVER AFFORDABLE, however full the purse: `canUpgradeChamber`
    // asks the gate as well as the price, so the tab cannot point at a refusal.
    expect(rich.canUpgradeChamber("brood"), "a layer the nest has not reached is sold")
      .toBe(false);

    // THE GRANARY'S CHAPTER GATE. All the mycelium in the game does not open a level the
    // colony has not grown into — and both answers are exercised, because a predicate
    // checked only where it says yes is a predicate nothing has checked.
    // THE FIRST LEVEL IS CHAPTER 1, so a one-ant colony can buy it — the price is all
    // that stands in the way. The gate bites on the second, which wants chapter 8.
    const dug = store(100_000, 0, 1);
    dug.update((p) => { p.granary = 1; });
    expect(dug.canUpgradeGranary(),
      "a one-ant colony can already buy a SECOND granary level").toBe(false);
    expect(store(100_000, 0, 500_000).canUpgradeGranary(),
      "a grown colony still cannot buy one").toBe(true);
  });

  /** Nav tabs carry no back arrow — the bottom nav is the way out (legacy behaviour). */
  it("carries no back button, being a bottom-nav tab", () => {
    expect(buildAnthill(store()).querySelector(".backbtn")).toBeNull();
    expect(buildAntarium(store(), { onOpenSpecies: () => {} }).querySelector(".backbtn")).toBeNull();
    expect(buildDaily(store(), () => {}, () => {}).querySelector(".backbtn")).toBeNull();
  });
});

/** A stopwatch reads the same width whatever it says, which is why seconds pad. */
/**
 * THE PROFILE. The avatar used to open the Colony screen — a level badge and today's three
 * quests — so the one place a player goes to look at THEMSELVES showed a to-do list, while
 * every number the game kept about their career sat in the save and on no screen at all.
 */
describe("profile screen", () => {
  const nowhere = { onBack: () => {}, onColonies: () => {}, onChambers: () => {}, onQuests: () => {}, onHistory: () => {}, onTraits: () => {}, onAvatars: () => {} };
  const played = (over: Partial<Record<string, number>> = {}): ProfileStore => {
    const s = store();
    s.update((p) => {
      Object.assign(p.stats, {
        games: 10, wins: 6, conquered: 120, abilities: 30, tunnels: 4,
        winStreak: 2, bestStreak: 5, turns: 300, playedMs: 1_800_000, bestMs: 214_000,
        queens: 3, nests: 2, ...over,
      });
    });
    return s;
  };

  it("reports the career, including what the save could never show", () => {
    const text = buildProfile(played(), nowhere).textContent ?? "";
    for (const said of ["Played", "10", "Won", "6", "Lost", "4", "Win rate", "60%",
      "Ground taken", "120", "Queens taken", "Time at the board", "30:00",
      "Fastest win", "3:34"]) {
      expect(text, `the profile never said "${said}"`).toContain(said);
    }
    // Still counted into the save, deliberately not reported. Each is a tally rather than
    // an achievement — a number that only goes up with time played, which the clock above
    // already says.
    for (const gone of ["Tunnels dug", "Nests cracked", "Abilities cast", "Turns played"]) {
      expect(text, `"${gone}" came back onto the profile`).not.toContain(gone);
    }
  });

  /**
   * THE COLONY IS WRITTEN OUT IN FULL HERE, asked for directly: "we need to see the
   * exact colony number, not 2K — that's shortened for other screens like the home
   * screen." `compact()` is for a 30px banner and a chip in the chrome; this card is
   * what the screen is about, and 2K is any number between 2,000 and 2,099.
   */
  it("prints the colony exactly rather than rounded", () => {
    const s = played();
    s.update((p) => { p.colony = 1_234_567; });
    const fig = buildProfile(s, nowhere).querySelector(".pf-colony-n");
    expect(fig?.textContent).toBe(exact(1_234_567));
    expect(fig?.textContent, "the profile still rounds the colony").not.toBe(compact(1_234_567));
  });

  /*
   * NO COMBAT RATING ON THE PROFILE, asked for directly: "that's only for species."
   *
   * The tag is a COLONY's rating, so it belongs where a colony is picked or improved —
   * the Antarium, a colony's own page, the setup preview, the seat across the board.
   * This screen is about the PLAYER, and a rating for whichever colony they last
   * fielded is a fact about something else parked in the corner of it. The hero also
   * drops the 44px of head room that held the badge, or the card keeps a band of
   * nothing above the face.
   */
  it("leaves the colony's combat rating to the screens about a colony", () => {
    const root = buildProfile(played(), nowhere);
    expect(root.querySelector(".power-tag"), "the power tag is back on the profile").toBeNull();
    expect(root.querySelector(".pf-hero")?.classList.contains("power-host"),
      "the hero still reserves room for a badge it does not carry").toBe(false);
    // And it is still where it belongs: a colony's own page has not lost it.
    expect(buildSpeciesPage(played(), { species: "fire", onBack: () => {} }).querySelector(".power-tag"),
      "removing it from the profile took it off the species page too").toBeTruthy();
  });

  /** "No text current level... and leafcutter ant... level number next to progress bar." */
  it("says the level once, beside a bar as thick as it is", () => {
    const s = store(0);
    const root = buildProfile(s, { onBack: () => {}, onSpecies: () => {}, onHill: () => {},
      onQuests: () => {}, onHistory: () => {}, onTraits: () => {}, onAvatars: () => {} } as never);
    const hero = root.querySelector(".pf-hero");
    expect(hero?.textContent).not.toMatch(/colony level/i);
    expect(hero?.textContent, "the colony is named again").not.toContain(SPECIES[s.get().lastSpecies].name);
    expect(hero?.querySelector(".pf-face .pf-level"), "it is back on the portrait").toBeNull();
    const row = hero?.querySelector(".pf-levelrow");
    expect(Array.from(row?.children ?? []).map((c) => c.className)).toEqual(["pf-level", "pf-bar"]);
    expect(row?.querySelector(".pf-level")?.textContent).toBe(String(s.level().level));
    const css = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    expect(css).toMatch(/#profile \.pf-levelrow \.pf-bar \{[^}]*height: var\(--pf-level-h\)/);
    expect(css).toMatch(/#profile \.pf-level \{[^}]*\n {2}height: var\(--pf-level-h\)/);
  });

  it("says nothing rather than zero for a win that has never happened", () => {
    const root = buildProfile(played({ bestMs: 0 }), nowhere);
    const cell = Array.from(root.querySelectorAll<HTMLElement>(".pf-stat"))
      .find((c) => c.querySelector(".pf-k")?.textContent === "Fastest win");
    expect(cell, "the fastest win is not reported at all").toBeTruthy();
    expect(cell?.querySelector(".pf-v")?.textContent,
      "a win that never happened was reported as a time").toBe("—");
  });

  it("counts a fresh player's record honestly", () => {
    const text = buildProfile(store(), nowhere).textContent ?? "";
    expect(text).toContain("Win rate");
    expect(text, "a rate out of no games").toContain("0%");
  });

  /** The collection block is the one with room in it: another thing to collect is a row. */
  it("shows the collection as counts against what there is to collect", () => {
    const s = store(100000);
    s.buyChamber("royal");
    const root = buildProfile(s, nowhere);
    const rows = Array.from(root.querySelectorAll<HTMLElement>(".pf-row-coll"));
    expect(rows.length, "the collection block is not there").toBe(5);
    expect(rows[0]?.textContent).toContain("Colonies");
    expect(rows[0]?.textContent).toContain(`/ ${Object.keys(SPECIES).length}`);
    expect(rows[1]?.textContent).toContain("Nest chambers");
    expect(rows[1]?.textContent, "the chamber just bought is not counted").toContain("1 / ");
    expect(rows[2]?.textContent).toContain("Research levels");
    // The faces, which are the one row here that is NEVER gated: a colony that has
    // collected nothing already has the ten it starts with.
    expect(rows[3]?.textContent).toContain("Traits equipped");
    expect(rows[4]?.textContent).toContain("Avatars");
    expect(rows[4]?.textContent).toContain(`${FREE_AVATARS.length} / ${AVATAR_IDS.length}`);
    // One head per colony, so the row says WHICH rather than only how many.
    expect(root.querySelectorAll(".pf-head").length).toBe(Object.keys(SPECIES).length);
  });

  it("opens the screen that fills each row", () => {
    const seen: string[] = [];
    const root = buildProfile(store(), {
      onBack: () => seen.push("back"),
      onColonies: () => seen.push("colonies"),
      onChambers: () => seen.push("chambers"),
      onQuests: () => seen.push("quests"),
      onHistory: () => seen.push("history"),
      onTraits: () => seen.push("traits"),
      onAvatars: () => seen.push("avatars"),
    });
    const rows = Array.from(root.querySelectorAll<HTMLButtonElement>(".pf-row"));
    for (const r of rows) r.click();
    // The avatars are the one collection row that is NEVER gated — a new colony already
    // has ten of them, so the door is open before anything has been earned.
    expect(seen).toEqual(["history", "quests", "colonies", "chambers", "colonies", "traits", "avatars"]);
  });

  /**
   * THE MATCH LIST RIDES WITH THE HERO, above everything the record says about it. It sat
   * under the COLLECTION — three doors and a strip of heads deep — so from the top
   * of the screen it did not exist at all, and the record stayed a count with no way into
   * the matches it was counting. Everything under "Record" is a summary of these matches,
   * and the way into a summary belongs beside the thing it summarises.
   */
  it("puts the match list under the hero, above the record", () => {
    const root = buildProfile(played(), nowhere);
    const order = Array.from(root.querySelectorAll<HTMLElement>(".pf-hero, .secthead, #pfHistory"))
      .map((e) => e.id === "pfHistory" ? "matches" : e.classList.contains("pf-hero") ? "who" : e.textContent);
    expect(order).toEqual(["who", "matches", "Record", "Infinite", "In the field", "Collection"]);
  });

  it("has a place of its own for Infinite", () => {
    const kv = new MemoryStore(), s = new ProfileStore(kv);
    s.recordClimb(6242, 210, 4000, { tiles: 500 });
    s.recordClimb(1000, 90, 48_210, { tiles: 250 });
    const lead = buildProfile(s, nowhere).querySelector("#pfClimb")!, most = lead.nextElementSibling!, rest = most.nextElementSibling!;
    expect(lead.textContent).toBe("Best score6,242points");
    // Not the run with the best score: the biggest the colony has ever been in one.
    expect(most.textContent).toBe("Biggest colony48,210troops");
    s.recordClimb(0, 0, 50);
    expect(new ProfileStore(kv).get().climb).toEqual({ best: 6242, rows: 210, most: 48_210, runs: 2, tiles: 750 });
    expect(Array.from(rest.querySelectorAll(".pf-v"), (v) => v.textContent)).toEqual(["210", "6,242", "2", "750"]);
  });

  // A door with a count behind it, not a label: how many there are to look at is the
  // reason to open it, and "none yet" is what an empty one has to say for itself.
  it("says how many matches are stored", () => {
    const s = played();
    const built = (): HTMLElement => buildProfile(s, nowhere);
    expect(built().querySelector("#pfHistory")?.textContent).toContain("none yet");
    s.rememberMatch({
      id: "m:1", at: 1, map: "small", you: "fire", foe: "ghost", foeName: "Vela",
      human: false, winner: "you", reason: null, turns: 4, playedMs: 1000,
      colonyBefore: 40, colonyAfter: 48,
    });
    expect(built().querySelector("#pfHistory")?.textContent).toContain("1");
  });

  /**
   * `.pname` is the legacy build's name INPUT — a bordered text field. Borrowing it drew a
   * box round the player's name, and `.qbar` has a height only inside `.qhero`, so the XP
   * bar was a track with none. Everything on this screen is prefixed for that reason.
   */
  it("uses its own class names, not the legacy sheet's", () => {
    const root = buildProfile(store(), nowhere);
    const classes = new Set(Array.from(root.querySelectorAll("*"))
      .flatMap((e) => Array.from(e.classList)));
    for (const legacy of ["pname", "qbar", "pk", "pv", "prow"]) {
      expect(classes.has(legacy), `.${legacy} belongs to the legacy stylesheet`).toBe(false);
    }
    expect(classes.has("pf-name"), "the profile lost its own name class").toBe(true);
  });
});

describe("the match clock", () => {
  it("reads like a clock, and keeps its width", () => {
    expect(clockOf(0)).toBe("0:00");
    expect(clockOf(7_000)).toBe("0:07");
    expect(clockOf(67_000)).toBe("1:07");
    expect(clockOf(600_000)).toBe("10:00");
    // Past an hour the minutes pad too, or "1:2:03" is not a time.
    expect(clockOf(3_723_000)).toBe("1:02:03");
  });

  it("rounds to the nearest second and never goes backwards", () => {
    expect(clockOf(1_400)).toBe("0:01");
    expect(clockOf(1_600)).toBe("0:02");
    expect(clockOf(-500), "a negative clock").toBe("0:00");
  });
});

describe("antarium collection", () => {
  const openAntarium = (store: ProfileStore): HTMLElement =>
    buildAntarium(store, { onOpenSpecies: () => {} });

  const cardFor = (root: HTMLElement, name: string): HTMLElement | undefined =>
    Array.from(root.querySelectorAll<HTMLElement>(".ccard")).find((c) => c.textContent?.includes(name));

  /**
   * ONE RARITY LADDER. The colonies used to have their own — "Founding castes / Rare
   * colonies / Elite castes" in their own colours — so the same rung had two names and the
   * top one had two colours. They read off the game's ladder now, and Common is held open
   * because there is no grey colony yet and there will be.
   */
  it("shows every species, grouped by the game's own rarity tiers", () => {
    const root = openAntarium(store());
    expect(root.querySelectorAll(".ccard").length).toBe(Object.keys(SPECIES).length);
    expect(root.querySelectorAll(".tierhead").length).toBe(4);
    const said = root.textContent ?? "";
    for (const name of ["Uncommon", "Rare", "Exceptional", "Mythic"]) {
      expect(said, `the Antarium does not use the ladder's "${name}"`).toContain(name);
    }
    expect(said, "a colony took the rung being held open").not.toContain("Common");
    expect(said, "the old species-only ladder is still here").not.toContain("Founding castes");
  });

  /**
   * Counts read the catalogue's explicit rarities. Retuning a price must not move a
   * species between headings or change its artwork colour.
   */
  it("counts owned colonies per tier", () => {
    const root = openAntarium(store());
    const heads = Array.from(root.querySelectorAll(".tierhead"));
    const ids = Object.keys(SPECIES) as SpeciesId[];
    // The headings run in tier order, so the nth heading is the nth tier that has any
    // colony in it at all — an empty rung is held open in the ladder (common) and draws
    // no heading here.
    const rungs = [...new Set(TIERS.map((t) => t.k))].filter(
      (k) => ids.some((id) => tierOf(id).k === k),
    );
    const sizeOf = (k: string): number => ids.filter((id) => tierOf(id).k === k).length;
    // A new profile owns exactly the free colonies, and they are the first rung.
    expect(heads[0]?.textContent).toContain(`${sizeOf(rungs[0]!)}/${sizeOf(rungs[0]!)}`);
    expect(ids.filter((id) => SPECIES_UNLOCK[id] === 0).length).toBe(sizeOf(rungs[0]!));
    // Nothing on any later rung is owned yet.
    expect(heads[1]?.textContent).toContain(`0/${sizeOf(rungs[1]!)}`);
  });

  it("starts both owned and unowned colonies at zero, with ownership shown separately", () => {
    const s = store(10_000, 10_000);
    const root = openAntarium(s);
    expect(cardFor(root, "Army Ant")?.className).toContain("locked");
    expect(cardFor(root, "Army Ant")?.querySelector(".an-lv")).toBeNull();
    expect(levelOf(s, "army")).toBe(0);
    expect(cardFor(root, "Fire Ant")?.className).not.toContain("locked");
    expect(cardFor(root, "Fire Ant")?.querySelector(".an-lv")).toBeNull();
    expect(levelOf(s, "fire")).toBe(0);
    s.unlockSpecies("army");
    expect(levelOf(s, "army")).toBe(0);
    s.buyResearch("army");
    expect(levelOf(s, "army")).toBe(1);
  });

  it("draws the ten shared rungs while leaving portraits free of level badges", () => {
    const s = store(100_000, 100_000);
    const root = openAntarium(s);
    expect(root.querySelectorAll("#antBanner .rb-pip")).toHaveLength(10);
    expect(LEVEL_MAX).toBe(RESEARCH_TOTAL_MAX);
    expect(root.querySelectorAll("#antBanner .rb-pip.on")).toHaveLength(0);
    const id = s.get().lastSpecies;
    for (let i = 0; i < 3; i++) s.buyResearch(id);
    const again = openAntarium(s);
    expect(again.querySelectorAll("#antBanner .rb-pip.on")).toHaveLength(3);
    expect(again.querySelector("#antBanner .an-lv")).toBeNull();
    expect(again.querySelector(".an-lv")).toBeNull();
    expect(levelOf(s, id)).toBe(3);
  });

  /** A colony you do not own lights none of its research rungs. */
  it("lights no rung on a colony you do not own", () => {
    const root = openAntarium(store());
    click(cardFor(root, "Bullet Ant"));
    expect(root.querySelectorAll("#antBanner .rb-pip.on").length).toBe(0);
    expect(root.querySelector("#antBanner .an-lv")).toBeNull();
    expect(root.querySelector(".an-lv")).toBeNull();
  });

  /**
   * A TILE IS PAINTED IN ITS RARITY, AND THE SCREEN IS WHAT SAYS SO.
   *
   * The stylesheet only knows `var(--fill, …)`, so this is the half that decides WHICH
   * colour — and it is the half nothing visual would catch: every locked card is grey
   * whatever the screen hands it, so a tier wired to the wrong fill shows up only on a
   * colony somebody has actually bought.
   */
  it("paints an owned tile in its rarity and leaves a locked one to the stylesheet", () => {
    const s = store(100_000);
    for (const id of Object.keys(SPECIES) as SpeciesId[]) {
      if (!SPECIES[id].premium) s.unlockSpecies(id);
    }
    const root = openAntarium(s);
    for (const card of Array.from(root.querySelectorAll<HTMLElement>(".ccard"))) {
      const id = card.dataset.ant as SpeciesId;
      const tile = card.querySelector<HTMLElement>(".an-tile");
      const fill = tile?.style.getPropertyValue("--fill") ?? "";
      if (s.isUnlocked(id)) {
        expect(fill, `${id} is not painted in its rarity`).toBe(tierOf(id).fill);
      } else {
        // A LOCKED TILE IS HANDED NO COLOUR AT ALL, so one rule owns what "not yours"
        // looks like. Setting a grey here would be the second place deciding it.
        expect(fill, `${id} was painted while locked`).toBe("");
      }
    }
  });

  /**
   * THE PRICE IS ON THE CONTROL THAT CAN ACT ON IT, and nowhere else.
   *
   * It used to be printed on a veil over every locked card — eight prices on screen at
   * once, none of them pressable. A price is a thing to act on, so it belongs on the one
   * button that acts, which names it the moment that colony is selected.
   */
  it("prints no price on the cards themselves", () => {
    const root = openAntarium(store());
    expect(root.querySelector(".cveil"), "the price veil came back").toBeNull();
    expect(cardFor(root, "Army Ant")?.textContent)
      .not.toContain(String(SPECIES_UNLOCK.army));
  });

  it("re-points the banner and the call to action at the colony you tap", () => {
    const root = openAntarium(store());
    click(cardFor(root, "Bullet Ant"));
    expect(root.querySelector(".rb-name")?.textContent).toBe("Bullet Ant");
    expect(root.querySelector("#antCTA")?.textContent).toContain(String(SPECIES_UNLOCK.bullet));
    // Neither the listing nor the large portrait carries a level badge.
    expect(root.querySelector(".rb-nl"), "the old level line came back").toBeNull();
    expect(root.querySelector("#antBanner .an-lv")).toBeNull();
    expect(root.querySelector(".an-lv")).toBeNull();
    // Total power replaces the individual combat chips in the preview.
    expect(root.querySelectorAll(".rb-meta .statchip")).toHaveLength(0);
    expect(root.querySelector("#antBanner .rb-meta .power-tag")).not.toBeNull();
  });

  it("opens an owned colony's page through the call to action", () => {
    let opened = "";
    const root = buildAntarium(store(), { onOpenSpecies: (id) => { opened = id; } });
    click(cardFor(root, "Carpenter"));
    expect(root.querySelector("#antCTA")?.textContent).toContain("Upgrade");
    click(root.querySelector("#antCTA"));
    expect(opened).toBe("carpenter");
  });

  it("buys a locked colony with mycelium and flips it to owned", () => {
    const s = store(SPECIES_UNLOCK.army);
    const root = buildAntarium(s, { onOpenSpecies: () => {} });
    click(cardFor(root, "Army Ant"));
    const price = root.querySelector<HTMLButtonElement>("#antCTA");
    expect(price?.textContent?.trim()).toBe(String(SPECIES_UNLOCK.army));
    expect(price?.querySelector("img.hudmark")).toBeTruthy();
    expect(price?.disabled).toBe(false);
    click(price);
    expect(s.isUnlocked("army")).toBe(true);
    expect(s.get().mycel).toBe(0);
    expect(root.querySelector('.screentop [data-purse="mycel"] .mycelv')?.textContent).toBe("0");
    expect(root.querySelector("#antCTA")?.textContent).toBe("Upgrade & research");
    expect(cardFor(root, "Army Ant")?.className).not.toContain("locked");
  });

  /** Premium is a shop purchase (roadmap step 5) — soft currency must not reach it. */
  it("never sells a premium colony for mycelium", () => {
    const s = store(100000);
    const root = buildAntarium(s, { onOpenSpecies: () => {} });
    click(cardFor(root, "Demon Ant"));
    click(root.querySelector("#antCTA"));
    expect(s.isUnlocked("demon")).toBe(false);
    expect(s.get().mycel).toBe(100000);
  });

  /*
   * "Demon ant is purchased in the shop for real life currency." The button used to read
   * 700 mycelium, a price nobody could pay, and be dead. Both places that offer the
   * colony now name the shop's own price, and lead there.
   */
  it("sends a buyer of the Demon Ant to the shop, at the shop's price", () => {
    const price = productForSpecies("demon")?.price ?? "";
    expect(price).toMatch(/\d/);
    const s = store(10);
    s.update((p) => { p.tourSeen = TOUR_VERSION; p.newsSeen = Date.now(); });
    const host = document.createElement("div");
    host.id = "app";
    document.body.replaceChildren(host);
    const app = new App(host, s);
    app.start();
    const tab = (): string | undefined => host.querySelector<HTMLElement>(".navitem.active")?.dataset.nav;
    try {
      host.querySelector<HTMLElement>('.navitem[data-nav="antarium"]')?.click();
      host.querySelector<HTMLElement>('#antarium .ccard[data-ant="demon"]')?.click();
      const cta = host.querySelector<HTMLButtonElement>("#antCTA");
      expect(cta?.textContent).toContain(price);
      expect(cta?.textContent, "it still asks for mycelium").not.toContain(String(SPECIES_UNLOCK.demon));
      expect(cta?.querySelector(".hudmark"), "a mycelium mark on a price in money").toBeNull();
      expect(cta?.disabled, "the button is dead").toBe(false);
      cta?.click();
      expect(tab(), "it does not lead to the shop").toBe("shop");

      host.querySelector<HTMLElement>('.navitem[data-nav="home"]')?.click();
      host.querySelector<HTMLElement>(".playbtn")?.click();
      host.querySelector<HTMLElement>("#modeBoard")?.click();
      const go = (): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>("#setupGo");
      go()?.click();
      for (let i = 0; i < 12; i++) host.querySelector<HTMLElement>("#pickNext")?.click();
      expect(go()?.textContent, "the picker's last colony is not the Demon Ant").toContain(price);
      go()?.click();
      expect(tab(), "the picker does not lead to the shop").toBe("shop");
      expect(s.isUnlocked("demon")).toBe(false);
      const tile = host.querySelector('[data-product="species.demon"]');
      expect(tile?.querySelector("img.sc-scene")?.getAttribute("src"),
        "the shop does not show the whole ant, as the Antarium does").toBe(speciesCoverFor("demon"));
    } finally {
      app.destroy();
    }
  });

  it("shows only the disabled icon price and current balance when unaffordable", () => {
    const s = store(10);
    const root = buildAntarium(s, { onOpenSpecies: () => {} });
    click(cardFor(root, "Army Ant"));
    const price = root.querySelector<HTMLButtonElement>("#antCTA");
    expect(price?.textContent?.trim()).toBe(String(SPECIES_UNLOCK.army));
    expect(price?.querySelector("img.hudmark")).toBeTruthy();
    expect(price?.disabled).toBe(true);
    expect(price?.getAttribute("aria-label")).toContain("mycelium");
    expect(root.querySelector('.screentop [data-purse="mycel"] .mycelv')?.textContent).toBe("10");
    click(root.querySelector("#antCTA"));
    expect(s.get().mycel).toBe(10);
    expect(s.isUnlocked("army")).toBe(false);
  });
});

/**
 * A COLONY'S PAGE.
 *
 * It was four grey cards of the same shape with the cooldown printed in three of them and
 * "combat profile" bars measured against a made-up ceiling. What the rebuild is for: the
 * research comes first and states what you HAVE against what the next level buys, the bars
 * are measured against the other colonies, and the cooldown is stated once.
 */
describe("species page", () => {
  const openPage = (s: ProfileStore, species: SpeciesId = "fire"): HTMLElement =>
    buildSpeciesPage(s, { species, onBack: () => {} });

  it("shows one shared level and three bounded stats instead of separate research tracks", () => {
    const root = openPage(store());
    expect(root.querySelector("#aupTitle")?.textContent).toBe("Fire Ant");
    expect(root.querySelectorAll(".spgtrack")).toHaveLength(0);
    expect(root.querySelectorAll(".spgdone .rb-pip")).toHaveLength(10);
    expect(root.querySelector(".spgdone-v")?.textContent).toBe("0 / 10");
    expect(Array.from(root.querySelectorAll(".spgstat-v")).map((n) => n.textContent))
      .toEqual([SPECIES.fire.atk.toFixed(2), SPECIES.fire.def.toFixed(2), "0%"]);
  });

  it("buys all three gains together and rerenders the price, balance and squares", () => {
    const s = store(500, researchCost(0));
    const heard: string[] = [];
    const root = buildSpeciesPage(s, { species: "fire", onBack: () => {}, play: (cue) => heard.push(cue) });
    click(root.querySelector("#spgUpgrade"));
    expect(heard).toEqual(["levelUp"]);
    expect(s.get().research.fire?.level).toBe(1);
    expect(s.get().pheromone).toBe(0);
    expect(s.get().mycel).toBe(500);
    expect(root.querySelectorAll(".spgdone .rb-pip.on")).toHaveLength(1);
    expect(root.querySelector(".spgdone .rb-seg.lv-up > .rb-pip.on.lv-new"), "the new level did not fill").toBeTruthy();
    expect(openPage(s).querySelector(".lv-up"), "opening the page is not a level").toBeNull();
    expect(root.querySelector(".spgdone-v")?.textContent).toBe("1 / 10");
    expect(Array.from(root.querySelectorAll(".spgstat-v")).map((n) => n.textContent))
      .toEqual([(SPECIES.fire.atk * 1.025).toFixed(2), (SPECIES.fire.def * 1.025).toFixed(2), "1%"]);
    expect(root.querySelector<HTMLButtonElement>("#spgUpgrade")?.disabled).toBe(true);
    expect(root.querySelector("#spgUpgrade")?.textContent).toContain(String(researchCost(1)));
  });

  it("shows the crystal purse and uses a disabled price when unaffordable", () => {
    const s = store(500, 0);
    const root = openPage(s);
    const chip = root.querySelector<HTMLElement>(".screentop .mycelchip");
    expect(chip?.dataset.purse).toBe("pheromone");
    expect(root.querySelector<HTMLButtonElement>("#spgUpgrade")?.disabled).toBe(true);
    click(root.querySelector("#spgUpgrade"));
    expect(s.get().research.fire?.level).toBe(0);
    expect(s.get().mycel).toBe(500);
  });

  it("places the single upgrade below the stats with individual trait slots outside", () => {
    const root = openPage(store());
    const hero = root.querySelector(".spghero")!;
    const upgrade = hero.querySelector("#spgUpgrade")!;
    const stats = hero.querySelector(".spgstats")!;
    const traits = root.querySelector("#spgTraits")!;
    expect(stats.compareDocumentPosition(upgrade) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hero.lastElementChild).toBe(upgrade);
    expect(hero.nextElementSibling).toBe(traits);
    expect(traits.closest(".panel-group")).toBeNull();
  });

  it("updates the three icon stat cards together when research is upgraded", () => {
    const s = store(0, 100000);
    const before = openPage(s);
    const read = (root: HTMLElement): string[] =>
      Array.from(root.querySelectorAll(".spgstat-v")).map(n => n.textContent ?? "");
    s.buyResearch("fire");
    const after = openPage(s);
    expect(Number(read(after)[0])).toBeGreaterThan(Number(read(before)[0]));
    expect(Number(read(after)[1])).toBeGreaterThan(Number(read(before)[1]));
    expect(read(after)[2]).toBe("1%");
    expect(after.querySelectorAll(".spgstats .spgstat > .combat-stat-icon")).toHaveLength(3);
    expect(Array.from(after.querySelectorAll<SVGSVGElement>(".combat-stat-icon")).map(icon => icon.dataset.kind))
      .toEqual(["attack","defence","cooldown"]);
    expect(after.querySelectorAll(".spgstat-k")).toHaveLength(0);
    expect(after.querySelector('[data-stat="cooldown"]')?.getAttribute("aria-label")).toBe("CDR chance: 1%");
    expect(after.querySelectorAll(".spgtags > *")).toHaveLength(2);
  });

  it("caps all three stats at level ten and disables further purchases", () => {
    const s = store(0, 100000);
    for (let i = 0; i < SPECIES_LEVEL_MAX; i++) s.buyResearch("fire");
    const root = openPage(s);
    expect(root.querySelectorAll(".rb-pip.on")).toHaveLength(10);
    expect(Array.from(root.querySelectorAll(".spgstat-v")).map((n) => n.textContent))
      .toEqual([(SPECIES.fire.atk * 1.25).toFixed(2), (SPECIES.fire.def * 1.25).toFixed(2), "10%"]);
    expect(root.querySelector("#spgUpgrade")?.textContent).toBe("MAX");
    const balance = s.get().pheromone;
    click(root.querySelector("#spgUpgrade"));
    expect(s.get().pheromone).toBe(balance);
  });

  it("keeps the base ability cooldown and no longer sells potency or permanent leaves", () => {
    const s = store(0, 100000);
    for (let i = 0; i < SPECIES_LEVEL_MAX; i++) s.buyResearch("fire");
    const text = openPage(s).textContent!;
    expect(text).toContain(`${SPECIES.fire.ability.cooldown}-turn cooldown`);
    expect(text).not.toContain("Potency");
    expect(text).not.toContain("Exocrine reservoir");
  });

  it("keeps research per species", () => {
    const s = store(0, 100000);
    s.buyResearch("fire");
    expect(openPage(s, "ghost").querySelector(".spgdone-v")?.textContent).toBe("0 / 10");
  });

  // A tab that can only ever raise a toast is the same thing Settings' Sound switch was.
  it("offers no control that does nothing", () => {
    const root = openPage(store());
    expect(root.querySelector(".auptabs"), "the dead Customize tab is back").toBeNull();
    expect(root.textContent).not.toContain("Customize");
  });
});

/**
 * THE COLONY BANNER is the biggest thing under the top bar. It carries ONE number — the
 * colony — and everything beside it says where that number stands on the road: which
 * checkpoint, how far into it, and what filling the bar pays.
 */
describe("the colony banner", () => {
  const banner = (colony: number): HTMLElement => colonyBanner(colony, () => {});

  it("leads with the colony, compact", () => {
    expect(banner(1_284_000).querySelector(".col-n")?.textContent).toBe("1.2M");
    expect(banner(940).querySelector(".col-n")?.textContent).toBe("940");
  });

  /*
   * NO WORDS ON IT AT ALL. The rail read "Chapter 12" over the bar — the one fact on
   * this banner the bar itself cannot show, and one said in full on the screen the
   * banner opens. Removed directly; what is left is the figure, the bar and the mark
   * for what the next rung pays.
   */
  it("writes nothing on the rail", () => {
    const rail = banner(1_284_000).querySelector(".col-rail");
    expect(rail?.querySelector(".col-t"), "the chapter label is back").toBeNull();
    expect(rail?.textContent?.trim(), "there is text on the rail").toBe("");
  });

  /*
   * The bar ends in the REWARD, not in the size of the rung: a second big figure beside
   * the one the banner leads with read as a sum of the two.
   */
  it("ends the bar with what filling it pays", () => {
    const rail = banner(1_284_000).querySelector(".col-rail");
    // THE TAG FOLLOWS THE FILE, so the assertion may not name one: a currency with a
    // painted mark is an `<img class="hudmark">` and one without is an `<svg>`
    // (§ THE PAINTED CHROME MARKS). Asserting `svg` here held for exactly as long as the
    // currencies were drawn and failed the day they were painted, while the rail was
    // perfectly correct. What the rail owes is A MARK.
    expect(rail?.querySelector(".col-pay svg, .col-pay .hudmark"),
      "no reward mark on the bar").toBeTruthy();
  });

  it("fills the whole bar toward each individual checkpoint", () => {
    const pct = (colony: number): number =>
      parseFloat((banner(colony).querySelector(".tr-fill") as HTMLElement).style.width);
    /*
     * READ OFF THE ROAD, not typed in. The rungs are a fixed RATIO apart and anchored at
     * the starting colony (platform/road.ts), so a retune of the ladder moves every one
     * of these numbers; what is held is the SHAPE — empty on a checkpoint, half way at
     * the midpoint of a segment, and the bar measured against the one segment it is in
     * rather than against the whole road.
     */
    expect(pct(COLONY_START), "a new colony is already part way up the first segment")
      .toBe(0);
    expect(pct(stopColony(1))).toBe(0);
    expect(pct((COLONY_START + stopColony(1)) / 2)).toBeCloseTo(50, 3);
    expect(pct(stopColony(2))).toBe(0);
    for (const index of [2, 5, 6, 49, 99]) {
      const from = stopColony(index - 1);
      const to = stopColony(index);
      expect(pct((from + to) / 2)).toBeCloseTo(50, 3);
    }
  });

  it("shows a continuous checkpoint track without chapter dividers", () => {
    expect(banner(80).querySelector(".tr-bar .tr-cut")).toBeNull();
  });

});

describe("colony road screen", () => {
  const RUNG = 2;
  const atRung = (n: number): ProfileStore => store(0, 0, stopColony(n));

  it("claims a normal reward once and banks only that track", () => {
    const s = atRung(RUNG);
    const root = buildColonyRoad(s, () => {}, () => {});
    const paid = freeReward(RUNG)!;
    click(root.querySelector(`.rd-prize.free[data-stop="${RUNG}"]`));
    expect(s.get().mycel).toBe(paid.mycel ?? 0);
    expect(s.get().pheromone).toBe(paid.pheromone ?? 0);
    expect(s.get().roadClaimed).toEqual([roadKey("free", RUNG)]);
    const before = s.get().mycel;
    click(root.querySelector(`.rd-prize.free[data-stop="${RUNG}"]`));
    expect(s.get().mycel).toBe(before);
    expect(root.querySelector(".rd-prize.free.got .rd-done")).toBeTruthy();
  });

  it("takes resources without a popup", () => {
    const s = atRung(RUNG);
    const root = buildColonyRoad(s, () => {}, () => {});
    click(root.querySelector(`.rd-prize.free[data-stop="${RUNG}"]`));
    expect(s.get().roadClaimed).toEqual([roadKey("free", RUNG)]);
    expect(root.querySelector(".reward-reveal")).toBeNull();
  });

  it("shows an avatar, and puts it on when asked", () => {
    const stop = Array.from({ length: ROAD_STOPS }, (_, i) => i + 1).find((i) => freeReward(i)?.avatar)!;
    const avatar = freeReward(stop)!.avatar!;
    const s = atRung(stop);
    const root = buildColonyRoad(s, () => {}, () => {});
    click(root.querySelector(`.rd-prize.free[data-stop="${stop}"]`));
    expect(root.querySelector(".reward-name")?.textContent).toBe(avatarName(avatar));
    expect(s.get().avatar).not.toBe(avatar);
    click(root.querySelector(".reward-equip"));
    expect(s.get().avatar).toBe(avatar);
    expect(root.querySelector(".reward-reveal"), "it stayed up").toBeNull();
  });

  it("leads from a won avatar to all of them", () => {
    const stop = Array.from({ length: ROAD_STOPS }, (_, i) => i + 1).find((i) => freeReward(i)?.avatar)!;
    const avatars = vi.fn(), root = buildColonyRoad(atRung(stop), () => {}, () => {}, avatars);
    click(root.querySelector(`.rd-prize.free[data-stop="${stop}"]`));
    click(root.querySelector(".reward-all"));
    expect(avatars).toHaveBeenCalledTimes(1);
  });

  /** "When reward is available clicking on progress bar should take me on the reward directly." */
  it("opens on what is waiting, and the bar leads back to it", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
    // Every checkpoint is 100 tall and they are laid out from the top of the road down.
    const box = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const stop = Number(this.closest<HTMLElement>("[data-stop]")?.dataset.stop ?? 0);
      const scrolled = document.querySelector("#achBody")?.scrollTop ?? 0;
      return { top: stop ? (ROAD_STOPS - stop) * 100 - scrolled : 0, height: stop ? 100 : 0 } as DOMRect;
    });
    const at = (stop: number): number => (ROAD_STOPS - stop) * 100 + 50;
    const open = (s: ProfileStore): HTMLElement => {
      const root = buildColonyRoad(s, () => {}, () => {});
      document.body.replaceChildren(root);
      frames.splice(0).forEach((f) => f(0));
      return root;
    };
    try {
      const s = atRung(6);
      for (const i of [1, 2, 4, 5]) s.claimRoad(roadKey("free", i));
      const root = open(s), body = root.querySelector<HTMLElement>("#achBody")!;
      expect(body.scrollTop, "it did not open on the reward").toBe(at(3));
      // The ones still to come step back while there is something to take (road-ready.css).
      expect(root.querySelector(".rd-road.waiting .rd-prize.ready .rd-action")?.textContent).toBe("CLAIM");
      const went = vi.fn();
      body.scrollTo = went as never;
      body.scrollTop = 0;
      for (const part of [".rd-progress", ".rd-player", ".rd-mid"]) click(root.querySelector(part));
      expect(went).toHaveBeenCalledTimes(3);
      expect(went.mock.calls[0]?.[0]).toMatchObject({ top: at(3) });

      for (const i of [3, 6]) s.claimRoad(roadKey("free", i));
      const done = open(s), rest = done.querySelector<HTMLElement>("#achBody")!;
      expect(rest.scrollTop, "with nothing to take it opens on what is next").toBe(at(7));
      expect(done.querySelector(".rd-road.waiting")).toBeNull();
      rest.scrollTo = went as never;
      click(done.querySelector(".rd-progress"));
      expect(went, "the bar led to nothing").toHaveBeenCalledTimes(3);
    } finally { box.mockRestore(); vi.unstubAllGlobals(); }
  });

  it("shows both tracks and opens the shop instead of paying an unowned pass reward", () => {
    const s = atRung(RUNG);
    let shops = 0;
    const root = buildColonyRoad(s, () => {}, () => { shops++; });
    expect(root.querySelectorAll(".rd-prize.free")).toHaveLength(ROAD_STOPS);
    expect(root.querySelectorAll(".rd-prize.pass")).toHaveLength(ROAD_STOPS);
    const locked = root.querySelector(`.rd-prize.pass[data-stop="${RUNG}"]`);
    expect(locked?.querySelector(".rd-lock")).toBeTruthy();
    click(locked);
    expect(shops).toBe(1);
    expect(s.get().mycel).toBe(0);
    expect(s.get().pheromone).toBe(0);
    expect(s.get().roadClaimed).toEqual([]);
  });

  it("claims normal and premium rewards independently without changing their combined payout", () => {
    const s = atRung(RUNG);
    s.grantPass();
    const root = buildColonyRoad(s, () => {}, () => {});
    expect(root.querySelectorAll(".rd-prize.free.ready")).toHaveLength(RUNG);
    expect(root.querySelectorAll(".rd-prize.pass.ready")).toHaveLength(RUNG);
    const free = freeReward(RUNG)!, pass = passReward(RUNG)!;
    click(root.querySelector(`.rd-prize.pass[data-stop="${RUNG}"]`));
    expect(s.get().roadClaimed).toEqual([roadKey("pass", RUNG)]);
    expect(s.get().mycel).toBe(pass.mycel ?? 0);
    click(root.querySelector(`.rd-prize.free[data-stop="${RUNG}"]`));
    expect(s.get().mycel).toBe((free.mycel ?? 0) + (pass.mycel ?? 0));
    expect(s.get().pheromone).toBe((free.pheromone ?? 0) + (pass.pheromone ?? 0));
    expect(s.get().roadClaimed).toEqual([roadKey("pass", RUNG), roadKey("free", RUNG)]);
  });

  it("keeps earlier combined claims paid when the cards are separated", () => {
    const s = atRung(RUNG);
    s.grantPass();
    s.claimRoad(roadKey("free", RUNG));
    s.claimRoad(roadKey("pass", RUNG));
    const before = s.get().mycel;
    const root = buildColonyRoad(s, () => {}, () => {});
    for (const track of ["free", "pass"]) {
      const card = root.querySelector(`.rd-prize.${track}[data-stop="${RUNG}"]`);
      expect(card?.classList.contains("got")).toBe(true);
      click(card);
    }
    expect(s.get().mycel).toBe(before);
  });

  it("makes only the new premium reward available after a later pass purchase", () => {
    const s = atRung(RUNG);
    s.claimRoad(roadKey("free", RUNG));
    s.grantPass();
    const root = buildColonyRoad(s, () => {}, () => {});
    expect(root.querySelector(`.rd-prize.free[data-stop="${RUNG}"]`)?.classList.contains("got")).toBe(true);
    const pass = root.querySelector(`.rd-prize.pass[data-stop="${RUNG}"]`);
    expect(pass?.classList.contains("ready")).toBe(true);
    expect(pass?.querySelector(".rd-amount")?.textContent).toBe(String(passReward(RUNG)!.mycel));
    click(pass);
    expect(s.get().roadClaimed).toEqual([roadKey("free", RUNG), roadKey("pass", RUNG)]);
    expect(s.get().mycel).toBe((freeReward(RUNG)!.mycel ?? 0) + (passReward(RUNG)!.mycel ?? 0));
  });

  it("shows the established quantity or named avatar on every card of each track", () => {
    const root = buildColonyRoad(atRung(RUNG), () => {}, () => {});
    for (const card of Array.from(root.querySelectorAll<HTMLElement>(".rd-prize"))) {
      const index = Number(card.dataset.stop);
      const reward = card.dataset.track === "pass" ? passReward(index)! : freeReward(index)!;
      expect(card.querySelectorAll(".rd-mark img")).toHaveLength(reward.trait ? 0 : 1);
      if (reward.avatar) {
        expect(card.querySelector(".rd-face")).toBeTruthy();
        expect(card.querySelector(".rd-amount")).toBeNull();
        expect(ROAD_AVATARS.map((id) => avatarName(id))).toContain(card.getAttribute("aria-label"));
      } else if (reward.trait) {
        expect(card.querySelector(".rd-mystery")?.textContent).toBe("?");
        expect(card.querySelector(".rd-caption")?.textContent).toBe("Trait");
        expect(card.querySelector(".rd-amount")).toBeNull();
        expect(card.getAttribute("aria-label")).toBe(`A random ${RARITY[reward.trait].name} trait`);
        expect(card.dataset.tier).toBe(reward.trait);
        expect(card.style.getPropertyValue("--rd-trait-fill")).toBe(RARITY[reward.trait].fill);
        expect(card.querySelector(".rd-rarity")?.textContent).toBe(RARITY[reward.trait].name);
      } else {
        const source = shelfArt(reward.honey ? "honey.25" : reward.mycel ? "mycel.1500" : "pher.900");
        expect(card.querySelector("img.rd-resource")?.getAttribute("src")).toBe(source);
        expect(card.querySelector(".rd-amount")?.textContent)
          .toBe(String((reward.mycel ?? 0) + (reward.pheromone ?? 0) + (reward.honey ?? 0)));
      }
    }
  });

  it("reveals the actual premium trait that was saved", () => {
    // The premium TRAIT sits on the checkpoint that opens a chapter (platform/road.ts),
    // and its saved id is whatever the display swap maps that checkpoint to.
    const stop = 3;
    const s = atRung(stop);
    s.grantPass();
    const root = buildColonyRoad(s, () => {}, () => {});
    click(root.querySelector(`.rd-prize.pass[data-stop="${stop}"]`));
    const item = s.get().bag[0]!;
    expect(item).toBeTruthy();
    expect(root.querySelector(".reward-reveal")?.textContent).toContain(traitDef(item.def)!.name);
    expect(s.get().roadClaimed).toContain(roadKey("pass", stop));
    expect(root.querySelector(`.rd-prize.pass[data-stop="${stop}"]`)?.classList.contains("got"))
      .toBe(true);
  });

  it("does not offer a claim before the first threshold", () => {
    const root = buildColonyRoad(store(), () => {}, () => {});
    expect(root.querySelectorAll(".rd-prize.ready")).toHaveLength(0);
    expect(root.querySelectorAll(".rd-stop.reached")).toHaveLength(0);
    expect(root.querySelector<HTMLButtonElement>(".rd-prize.free")?.disabled).toBe(true);
  });

  it("shows colony progress, reached thresholds and exactly one next checkpoint", () => {
    const root = buildColonyRoad(atRung(4), () => {}, () => {});
    expect(root.querySelectorAll(".rd-stop.reached")).toHaveLength(4);
    expect(root.querySelector(".rd-stop.reached .rd-at")?.textContent).toBe(compact(stopColony(4)));
    expect(root.querySelectorAll(".rd-stop.next")).toHaveLength(1);
    expect(root.querySelector(".rd-stop.next")?.textContent).toContain(compact(stopColony(5)));
    const progress = root.querySelector('[role="progressbar"]');
    expect(progress?.getAttribute("aria-valuenow")).toBe(String(stopColony(4)));
    expect(root.querySelector(".rd-player .roadt")?.textContent).toBe(compact(stopColony(4)));
  });

  it("has only a floating back control above the road, without a title or footer", () => {
    let backed = false;
    const root = buildColonyRoad(store(), () => { backed = true; }, () => {});
    expect(root.querySelector(".screentop, .screenh, .roadhead")).toBeNull();
    click(root.querySelector(".rd-back"));
    expect(backed).toBe(true);
  });

  it("keeps all fifty chapters and their five rewards in climbing order", () => {
    const root = buildColonyRoad(store(), () => {}, () => {});
    expect(root.querySelectorAll(".rd-chap")).toHaveLength(ROAD_CHAPTERS);
    expect(root.querySelectorAll(".rd-stop")).toHaveLength(ROAD_STOPS);
    expect(root.querySelectorAll(".rd-stop.big")).toHaveLength(ROAD_CHAPTERS);
    const first = Array.from(root.querySelectorAll(".rd-chap")).at(-1);
    expect(first?.querySelectorAll(".rd-stop")).toHaveLength(ROAD_CHAPTER_STOPS);
    expect(first?.querySelector(".rd-stop")?.classList.contains("big")).toBe(true);
    const gates = Array.from(root.querySelectorAll(".rd-gate"));
    expect(gates).toHaveLength(ROAD_CHAPTERS);
    expect(gates[0]?.querySelector(".rd-gatek")?.textContent).toBe("Chapter 50");
    expect(gates.at(-1)?.querySelector(".rd-gatek")?.textContent).toBe("Chapter 1");
    expect(gates[0]?.querySelector(".rd-gaten")?.textContent).toBe(regionName(REGIONS.length));
    expect(gates.at(-1)?.querySelector(".rd-gaten")?.textContent).toBe(regionName(1));
  });

  it("keeps area palettes behind the same plain chapter block", () => {
    const root = buildColonyRoad(store(), () => {}, () => {});
    const colors = new Map<number, string>();
    for (const [i, panel] of Array.from(root.querySelectorAll<HTMLElement>(".rd-chap")).entries()) {
      const region = regionOf(ROAD_CHAPTERS - i);
      const palette = ["--rd-normal", "--rd-pass"].map((key) => panel.style.getPropertyValue(key)).join();
      expect(palette).not.toBe(",");
      expect(panel.querySelector(".rd-breaker")).toBeTruthy();
      expect(panel.querySelector(".rd-dividerart")).toBeNull();
      expect(panel.querySelector(".rd-premiumwash")).toBeTruthy();
      expect(panel.querySelector(".rd-trackname:not(.premium)")?.textContent).toBe("FREE REWARDS");
      if (colors.has(region)) expect(palette).toBe(colors.get(region));
      else colors.set(region, palette);
    }
    expect(new Set(colors.values()).size).toBe(REGIONS.length);
  });

  it("keeps claimed checks after the colony falls below a checkpoint", () => {
    const s = atRung(RUNG);
    s.claimRoad(roadKey("free", RUNG));
    s.update((profile) => { profile.colony = COLONY_START; });
    const root = buildColonyRoad(s, () => {}, () => {});
    expect(root.querySelector(`.rd-prize.free[data-stop="${RUNG}"]`)?.classList.contains("got")).toBe(true);
    expect(root.querySelector(`.rd-prize.free[data-stop="${RUNG}"] .rd-done`)).toBeTruthy();
  });

  it("keeps maximum progress at the summit when the road is complete", async () => {
    const root = buildColonyRoad(store(0, 0, stopColony(ROAD_STOPS) * 2), () => {}, () => {});
    expect(root.querySelector(".rd-stop.next")).toBeNull();
    expect(root.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow"))
      .toBe(String(stopColony(ROAD_STOPS)));
    const body = root.querySelector<HTMLElement>("#achBody");
    if (!body) throw new Error("Missing road scroller");
    Object.defineProperty(body, "scrollHeight", { value: 100_000 });
    await new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve(); }); });
    expect(body.scrollTop).toBe(0);
  });
});


describe("colony screen", () => {
  /*
   * THE DAY'S OBJECTIVES MOVED TO THE DAILY SCREEN. This one rolled three a day and
   * listed them under the level hero; ten a day from a pool of thirty live on their own
   * screen now (ui/daily.ts), and two daily lists in one app is one of them being
   * ignored. What stays here is the LEVEL the XP pays into, and the way to the list.
   */
  it("keeps the level and points at the day's objectives", () => {
    const s = store();
    const root = buildQuests(s, () => {});
    expect(root.querySelectorAll(".dqc").length, "the list came back to this screen").toBe(0);
    expect(root.querySelector(".qbadge b")?.textContent).toBe("1");
    expect(root.textContent).toContain("Daily streak · 0 days");
    const row = root.querySelector<HTMLButtonElement>("#toDaily");
    expect(row, "no way through to the day's objectives").toBeTruthy();
    expect(row?.textContent).toContain("Daily challenges");
  });

  it("offers a level reward to claim once one is reached", () => {
    const s = store();
    s.update((p) => { p.xp = 500; });
    const root = buildQuests(s, () => {});
    const chip = root.querySelector<HTMLButtonElement>(".claimchip");
    expect(chip?.textContent).toContain("Lvl 1");
    const before = s.get().mycel;
    click(chip);
    expect(s.get().mycel).toBeGreaterThan(before);
    expect(s.get().claimedLevels).toContain(1);
  });

  /*
   * AND THE LIST ITSELF IS THE DAILY SCREEN'S. The same assertions that used to stand
   * on the Colony screen, repointed: the cards, the claim, and the progress on the
   * button while an objective is unfinished.
   */
  it("lists the day's ten objectives with their progress", () => {
    const s = store();
    const root = buildDaily(s, () => {}, () => {});
    expect(root.querySelectorAll(".dqc").length).toBe(s.dailyQuests().length);
    expect(root.querySelectorAll(".dqc").length).toBe(QUESTS_PER_DAY);
    // Nothing is claimable on a fresh profile.
    expect(root.querySelectorAll(".dqc.ready").length).toBe(0);
    expect(root.querySelector(".dqn")?.textContent).toBe(`0 of ${QUESTS_PER_DAY} done`);
  });

  it("claims a finished objective, paying its reward and its XP", () => {
    const s = store();
    const first = s.dailyQuests()[0]!;
    const def = questDef(first.id)!;
    s.questProgress(def.kind, def.goal);

    const root = buildDaily(s, () => {}, () => {});
    // THE WHOLE TILE IS THE CLAIM once there is something to take — no button inside it.
    const claim = root.querySelector<HTMLButtonElement>(".dqc.ready");
    expect(claim?.tagName, "an earned tile is not pressable").toBe("BUTTON");
    expect(claim?.getAttribute("aria-label")).toMatch(/^Claim: /);
    click(claim);
    expect(s.get().mycel).toBe(def.reward.mycel ?? 0);
    expect(s.get().pheromone).toBe(def.reward.pheromone ?? 0);
    expect(s.get().xp).toBe(def.xp);
    expect(root.querySelectorAll(".dqc.done").length).toBe(1);
  });

  /**
   * The day's ten roll from the day NUMBER (§12), so this has to hold whatever today
   * rolled. Pick an objective that cannot be finished in one step, or a single step
   * claims it and the first in-progress button on screen belongs to a different one.
   */
  it("shows progress on the button while an objective is unfinished", () => {
    const s = store();
    const def = s.dailyQuests().map((q) => questDef(q.id)!).find((d) => d.goal > 1);
    expect(def, "nothing today takes more than one step").toBeTruthy();
    s.questProgress(def!.kind, 1);
    const root = buildDaily(s, () => {}, () => {});
    // Two objectives can share a kind, so one step can move more than one button.
    const labels = Array.from(root.querySelectorAll(".dqc-count")).map((b) => b.textContent);
    expect(labels).toContain(`1/${def!.goal}`);
  });

  /** Opening the screen must never be worth anything on its own. */
  it("never advances progress by being opened", () => {
    const s = store();
    buildQuests(s, () => {});
    buildQuests(s, () => {});
    expect(s.dailyQuests().every((q) => q.progress === 0)).toBe(true);
    expect(s.get().mycel).toBe(0);
    expect(s.get().xp).toBe(0);
  });
});

describe("scoring quests from engine events", () => {
  /** A profile whose day has a capture quest, whatever today happens to roll. */
  const withCapture = (): { store: ProfileStore; goal: number } => {
    const s = store();
    s.update((p) => {
      // Pin today's set, or the store rerolls it the moment progress is recorded.
      p.questDay = dayIndex();
      p.quests = [{ id: "conq25", progress: 0, claimed: false }];
    });
    return { store: s, goal: questDef("conq25")!.goal };
  };

  const at = { c: 1, r: 1 };

  it("counts the player's captures, once per event", () => {
    const { store: s } = withCapture();
    const events: EngineEvent[] = [
      { type: "capture", at, owner: "you", from: "L", previous: null },
      { type: "capture", at, owner: "you", from: "L", previous: "ai" },
      { type: "veinLaid", at, owner: "you" },
    ];
    scoreQuestEvents(s, events);
    expect(s.get().quests.find((q) => q.id === "conq25")?.progress).toBe(2);
    // The same count feeds the career total, from the same call: a quest that credits a
    // capture the profile does not is a pair of numbers that disagree on screen.
    expect(s.get().stats.conquered, "the career total was not credited").toBe(2);
  });

  it("ignores captures made by the AI", () => {
    const { store: s } = withCapture();
    scoreQuestEvents(s, [
      { type: "capture", at, owner: "ai", from: "L", previous: "you" },
      { type: "capture", at, owner: "ai", from: "R", previous: null },
    ]);
    expect(s.get().quests.find((q) => q.id === "conq25")?.progress).toBe(0);
    expect(s.get().stats.conquered, "the enemy's captures fed the player's record").toBe(0);
  });

  it("does nothing for a batch with no player captures in it", () => {
    const { store: s } = withCapture();
    const before = JSON.stringify(s.get());
    scoreQuestEvents(s, [
      { type: "production", owner: "you", gained: 4 },
      { type: "hiveAwake" },
    ]);
    expect(JSON.stringify(s.get())).toBe(before);
  });
});

/**
 * Structural parity with the legacy build.
 *
 * The stylesheet is that build's, verbatim, and it selects by these ids and class names —
 * so a rename here is not a rename, it is an unstyled screen. These assertions are the
 * cheap guard; the DOM/pixel comparison against legacy/zombie-ants-pro.html is the thorough
 * one, and it is what these were derived from.
 */
describe("legacy markup parity", () => {
  const landmarks = (root: HTMLElement): string[] =>
    Array.from(root.querySelectorAll<HTMLElement>("*"))
      .flatMap((e) => Array.from(e.classList));

  /**
   * THE ANTHILL KEEPS NOTHING OF THE LEGACY SHELL, and that is the point of this test.
   *
   * It was a DELIBERATE deviation already (PROJECT_GUIDE.md §10) — a cross-section of the
   * nest rather than the legacy build's list — but it still sat inside `.hillwrap`, the
   * legacy scroller, and a `.screenbody`. The soil redesign took both: the screen IS the
   * column of layers, full bleed, and a body with gutters inside it would have been a
   * page with ground drawn on it rather than ground.
   *
   * What it still owes is its id and its purse chip, which every tab owes.
   */
  it("is the column of layers itself, with no legacy scroller left in it", () => {
    const root = buildAnthill(store());
    expect(root.id).toBe("anthill");
    expect(root.querySelector(".hzs"), "no column of layers").toBeTruthy();
    for (const gone of ["hillwrap", "screenbody", "nest", "nest-lvl", "room"]) {
      expect(landmarks(root), `${gone} survived the redesign`).not.toContain(gone);
    }
    expect(root.querySelector(".mycelchip .mycelv")?.textContent).toBe("0");
  });

  it("keeps the Antarium's banner → cta → tiered grid skeleton", () => {
    const root = buildAntarium(store(), { onOpenSpecies: () => {} });
    expect(root.id).toBe("antarium");
    // THE SKELETON IS THE DESIGN'S NOW, not the legacy build's — the third screen drawn
    // to a handed-over frame, after home and the shop. What went with the old one: the
    // rarity WORD on the banner (the tile under it is painted in that rarity and the
    // section is headed with its name), the rule between a heading and its count, and the
    // veil that printed a price on every locked card.
    for (const cls of ["rbanner", "rb-info", "rb-name", "rb-tag", "rb-meta", "rb-seg",
      "an-tile", "antcta", "antscroll", "tierhead", "tiergrp", "tl", "tc",
      "cgrid", "ccard", "cname"]) {
      expect(landmarks(root), `.${cls} missing`).toContain(cls);
    }
    for (const gone of ["rb-tier", "tline", "cveil", "clv", "an-lv"]) {
      expect(landmarks(root), `.${gone} came back with the legacy skeleton`).not.toContain(gone);
    }
    // A card carries the NAME and nothing under it: the stat pair was two unlabelled
    // numbers that read as a level, and both are a tap away as labelled chips.
    expect(landmarks(root), "the bare stat pair is back on the cards").not.toContain("cstat");
    expect(root.querySelector("#antBanner")).toBeTruthy();
    expect(root.querySelector("#antCTA")).toBeTruthy();
    expect(root.querySelector("#antGrid")).toBeTruthy();
  });

  /**
   * NOTHING UNDER THE NAME, INCLUDING ONCE THERE IS RESEARCH.
   *
   * The card used to grow a progress bar the moment a colony had any research — so it
   * showed under some cards and not others, duplicating the selected banner's research
   * progress with no label on it. Two rules under two cards out of eight read as a
   * stray line rather than as a measure of anything.
   */
  it("grows no bar under a card once its colony has research", () => {
    const s = store(100_000, 100_000);
    for (let i = 0; i < 3; i++) s.buyResearch("fire");
    expect(s.get().research.fire?.level).toBe(3);

    const root = buildAntarium(s, { onOpenSpecies: () => {} });
    const card = Array.from(root.querySelectorAll<HTMLElement>(".ccard"))
      .find((c) => c.dataset.ant === "fire");
    // Portraits remain free of badges even after research upgrades.
    expect(card?.querySelector(".an-lv"), "a level badge returned to the portrait").toBeNull();
    expect(card?.querySelectorAll(".rb-pip").length, "a card grew the banner's rungs").toBe(0);
    expect(card?.querySelector(".cbar"), "a research bar grew under the name").toBeNull();
    expect(root.querySelector(".cbar"), "a research bar grew under some card").toBeNull();
    // The name is the last thing on the card, so nothing can creep back under it unseen.
    expect(card?.lastElementChild?.className).toBe("cname");
  });

  /**
   * The species page is a DELIBERATE deviation from the legacy skeleton (PROJECT_GUIDE.md §10):
   * the legacy shape was four identical grey cards, and it was the last screen in the app
   * still wearing it. What is held here is the shape it was rebuilt into — and the ids the
   * router and the tour reach it by, which are not styling and must not drift.
   */
  it("keeps the species page’s hero → shared upgrades → ability structure", () => {
    const root = buildSpeciesPage(store(), { species: "fire", onBack: () => {} });
    expect(root.id).toBe("antup");
    for (const cls of ["spgwrap", "spghero", "spgstat", "spgdone", "rb-seg",
      "rb-pip", "spgupgrade", "spgcard", "spgchip"]) {
      expect(landmarks(root), `.${cls} missing`).toContain(cls);
    }
    expect(root.querySelector("#aupTitle")?.textContent).toBe("Fire Ant");
    expect(root.querySelector("#aupSub"), "the subtitle is back").toBeNull();
    expect(root.querySelector(".secthead"), "detail headings should be removed").toBeNull();
    expect(root.querySelectorAll("#aupBody > section.panel-group")).toHaveLength(2);
    expect(root.querySelector("#aupBack")).toBeTruthy();
    expect(root.querySelector("#aupPort")).toBeNull();
    expect(root.querySelector("#aupCover img")).toBeTruthy();
  });

  /*
   * THE SKELETON SPLIT IN TWO when the day's objectives moved off this screen. The
   * Colony screen keeps the hero the legacy stylesheet drives (`qhero → qtop → qbadge`),
   * and the CARD half of it — the row a quest is drawn as — moved to the Daily screen
   * with the list. Both halves are still the legacy build's markup, which is the whole
   * point of holding them: `game.css` is a verbatim copy of its stylesheet (§10).
   */
  it("keeps the Colony screen's qhero skeleton", () => {
    const root = buildQuests(store(), () => {});
    expect(root.id).toBe("quests");
    for (const cls of ["antscroll", "qhero", "qtop", "qbadge", "qti", "qbar", "qxp", "qstreak"]) {
      expect(landmarks(root), `.${cls} missing`).toContain(cls);
    }
    expect(root.querySelector("#questBody")).toBeTruthy();
  });

  /*
   * THE DAY'S TILES ARE A DELIBERATE DEVIATION (§10), so what is held is that they are
   * NOT the legacy row any more and that the light-mode design is intact.
   *
   * The legacy `.qcard` is a wide dark row with the progress count in a bordered block
   * of its own; ten of those is a list to scroll. Asked for directly: two in a row,
   * squarer, the picture over the name, the count on the bar, a bigger reward,
   * and a white fill with black text.
   */
  it("draws the day's objectives as square tiles, two in a row", () => {
    const root = buildDaily(store(), () => {}, () => {});
    expect(root.id).toBe("challenges");
    expect(root.querySelector("#dailyBody")).toBeTruthy();
    expect(root.querySelectorAll(".dqgrid .dqc").length, "the tiles are not in the grid")
      .toBe(QUESTS_PER_DAY);
    expect(root.querySelector(".qcard"), "the legacy dark row is back").toBeNull();

    const tile = root.querySelector(".dqc")!;
    // The picture is over the name, and the count rides on the bar.
    expect(tile.querySelector(".dqc-head > .dqc-art"), "the picture left the name's line").toBeTruthy();
    expect(tile.querySelector(".dqc-head > .dqc-art + .dqc-name")?.textContent?.length).toBeGreaterThan(6);
    expect(tile.querySelector(".dqc-bar .dqc-count")?.textContent).toMatch(/^\d+\/\d+$/);
    expect(tile.querySelector(".dqc-pay"), "a tile that says nothing about its reward")
      .toBeTruthy();
    // AND AN UNFINISHED TILE CARRIES NO BUTTON. The old card used its progress count as
    // a dead one, which is a thing shaped like an action that is not one.
    expect(tile.querySelector("button"), "an unfinished tile offers something to press")
      .toBeNull();

    // The three states can only be read out of the stylesheet.
    const sheet = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    const rule = sheet.slice(sheet.indexOf("\n.dqc {"), sheet.indexOf("\n.dqc-head"));
    // GREY AS USUAL — it was white for one build and came straight back.
    expect(rule, "the tile is not the app's own card").toMatch(/background:\s*var\(--hud-card\)/);
    expect(rule, "the tile is not squared up").toMatch(/min-height:\s*\d+px/);
    // BUILT LIKE THE BUTTONS: their frame, their corners, the edge they stand on, and pressed into it.
    for (const part of ["border: var(--action-stroke) solid var(--action-frame) !important", "border-radius: var(--action-radius)",
      "box-shadow: 0 calc(var(--action-depth) - var(--down)) 0 var(--action-frame) !important", "translate: 0 var(--down)"]) expect(rule).toContain(part);
    expect(sheet, "a claimed tile does not stay pressed").toContain(".dqc.ready:active, .dqc.done { --down: var(--action-depth); }");
    // AN EARNED TILE KEEPS ITS ORDINARY FACE — it was filled green for one build and
    // came straight back. What marks it is the red `!` and the word CLAIM on its bar.
    const ready = sheet.slice(sheet.indexOf("\n.dqc.ready {"), sheet.indexOf("/* THE RED"));
    expect(ready, "the earned tile is painted a colour of its own again")
      .not.toMatch(/\.dqc\.ready \{[^}]*background/);
    expect(ready, "the earned tile's bar is not filled with the go green")
      .toMatch(/\.dqc\.ready \.dqc-bar > i \{ background: var\(--hud-go\); \}/);
    // CLAIM IS A STICKER TAPED OVER THE BAR — white, outlined, and a couple of degrees
    // off true. The bar has to unclip for it, because it hides its overflow so a
    // part-full fill keeps the pill's corners.
    expect(ready, "the bar still clips the sticker that hangs over it")
      .toMatch(/\.dqc\.ready \.dqc-bar \{ overflow: visible; \}/);
    const sticker = ready.slice(ready.indexOf(".dqc.ready .dqc-count {"));
    const body = sticker.slice(0, sticker.indexOf("}"));
    expect(body, "the sticker is not white").toMatch(/background:\s*#fff/);
    expect(body, "the sticker has no outline").toMatch(/border:\s*2px solid #000/);
    // A NON-ZERO angle, because `rotate(0deg)` is a squared-up sticker that still
    // matches the word "rotate" — which is what a first pass at this assertion did.
    const deg = Number(/transform:[^;]*rotate\((-?[\d.]+)deg\)/.exec(body)?.[1] ?? 0);
    expect(Math.abs(deg), "the sticker is squared up rather than taped on")
      .toBeGreaterThan(0);
    // ...and only a couple of degrees: more reads as a tile that failed to lay out.
    expect(Math.abs(deg), "the sticker is tilted far enough to look broken")
      .toBeLessThanOrEqual(6);
    const done = sheet.slice(sheet.indexOf("\n.dqc.done {"));
    expect(done.slice(0, done.indexOf("}")), "a claimed tile is not greyed out")
      .toMatch(/background:\s*#23242a/);
    const grid = sheet.slice(sheet.indexOf("#challenges .dqgrid {"));
    expect(grid.slice(0, grid.indexOf("}")), "the tiles are not two in a row")
      .toMatch(/grid-template-columns:\s*1fr 1fr/);
  });

  /**
   * THE COLONY ROAD IS A DELIBERATE DEVIATION (§10), so what is held here is the part of
   * the legacy skeleton it still wears and the fact that the rest of it is GONE.
   *
   * It kept `road2 → roadchap → roadrow` — two columns of cards either side of a hairline
   * — for as long as it was a port. The screen is a path through ten places now, five
   * checkpoints a chapter, each chapter wearing its own picture; the ladder's classes went
   * WITH the markup rather than being left in `skin.css` dressing selectors nothing emits.
   */
  it("keeps the Colony Road's shell and nothing of its ladder", () => {
    const root = buildColonyRoad(store(), () => {}, () => {});
    expect(root.id).toBe("achievements");
    expect(root.querySelector(".screenbody")?.id).toBe("achBody");
    for (const cls of ["rd-road", "rd-progress", "rd-player", "rd-back"]) {
      expect(landmarks(root), `.${cls} missing`).toContain(cls);
    }
    for (const cls of ["roadhead", "roadhl", "roadsub", "road2", "roadchap", "roadchapter",
      "roadrow", "rcolL", "rcolC", "rcolR", "rnode", "roadcell", "rc-rew", "rc-btn"]) {
      expect(landmarks(root), `.${cls} is back`).not.toContain(cls);
    }
    expect(root.querySelector(".screenbody")?.lastElementChild?.className).toBe("rd-road");
    expect(root.lastElementChild?.classList.contains("rd-back")).toBe(true);
  });
});

/**
 * HOW TO PLAY — the manual.
 *
 * It was seven lines. The value of the rebuild is not its length: it is that the numbers on
 * it are READ FROM THE ENGINE and the pictures are drawn by the board's own code, so a
 * balance change cannot leave the manual quietly lying about the game.
 */
describe("the manual", () => {
  const text = (): string => buildRules(() => {}).textContent ?? "";

  it("covers every rule a player has to be told rather than discover", () => {
    const said = text();
    for (const heading of [
      "How a match is won", "A turn", "Moving and attacking", "What the tiles are worth",
      "Travel and veins", "Supply lines", "Rally and Advance", "The Hive",
      "The colonies", "What you play for",
    ]) {
      expect(said, `nothing about "${heading}"`).toContain(heading);
    }
  });

  /** Ten sections down one scroll: each is numbered, so a reader can see where they are. */
  it("numbers the sections", () => {
    const root = buildRules(() => {});
    const marks = Array.from(root.querySelectorAll(".ru-no")).map((n) => n.textContent);
    expect(marks.length).toBe(root.querySelectorAll(".ru-h").length);
    expect(marks[0]).toBe("01");
    expect(marks[marks.length - 1]).toBe(String(marks.length).padStart(2, "0"));
  });

  /*
   * Every figure on the screen is read from engine/config.ts. Hard-coding one is the whole
   * failure this guards: the manual would keep saying "+6 defence" long after it was +5.
   */
  it("quotes the engine's own numbers, never its own copy of them", () => {
    const said = text();
    expect(said).toContain(`${PROD.nest} troops a turn, +${DEF.nest} defence`);
    expect(said).toContain(`${PROD.stable} a turn, +${DEF.stable} defence`);
    expect(said).toContain(`${PROD.resourceStable} a turn, +${DEF.resourceOwned} defence`);
    expect(said).toContain(`${TRAVEL_RANGE} tiles`);
    expect(said).toContain("awake from the first turn");
    expect(said).toContain(`every ${HIVE_GROW_EVERY} turns`);
    expect(said).toContain(`gone for ${HIVE_COOLDOWN} turns`);
    expect(said).toContain(`${KEEP_NORMAL} soldier`);
  });

  /**
   * The colonies are listed from the species table, not retyped beside it — but the
   * manual does NOT repeat what each ability does. That is written on the colony's own page
   * in the Antarium, where the player is choosing, and twice is twice to keep in step.
   */
  it("names every colony and leaves the abilities to the Antarium", () => {
    const said = text();
    for (const sp of Object.values(SPECIES)) {
      expect(said, `${sp.name} is missing`).toContain(sp.name);
      expect(said, `${sp.name}'s ability is spelled out here too`)
        .not.toContain(sp.ability.name);
    }
    expect(said).toContain("Antarium");
  });

  /**
   * The pictures are real positions drawn by the board's own code. jsdom has no 2D
   * context, so they draw nothing — and the screen has to come out whole anyway (§6).
   */
  it("puts a picture beside the rules that need one, and survives having no canvas", () => {
    const root = buildRules(() => {});
    const figures = root.querySelectorAll(".ru-fig");
    expect(figures.length).toBeGreaterThanOrEqual(6);
    for (const fig of Array.from(figures)) {
      expect(fig.querySelector("canvas"), "a figure with no picture in it").toBeTruthy();
      expect(fig.querySelector(".ru-cap")?.textContent, "a picture with no caption")
        .toBeTruthy();
    }
    expect(root.id).toBe("rules");
  });
});
/**
 * THE GRANARY PILL: where the passive troops are actually taken.
 *
 * The room is dug in the Anthill, but a payout waiting behind two taps is a payout nobody
 * takes — so it is emptied on the home screen, under the figure it pays into. What it has
 * to get right is that it always says SOMETHING: a control that reads as blank when the
 * store is empty looks broken rather than patient.
 */
describe("the granary pill", () => {
  const HOUR = 3_600_000;

  /*
   * DUG TO LEVEL ONE for all of these. The granary starts at zero now and home does not
   * draw the pill at all until there is a room to draw it for — a store reading
   * "+0.0/h · foraging" over an empty hole is the screen describing something that does
   * not exist. That it is HIDDEN is held in `routes.test.ts`, with the rest of home.
   */
  const dug = (colony: number): ProfileStore => {
    const s = store(0, 0, colony);
    s.update((p) => { p.granary = 1; });
    return s;
  };

  /*
   * ONE FIGURE AND NOTHING ELSE — "let's remove word collect and foraging there. And
   * same animation we have for tags to the +469 in this example when there's something
   * to collect."
   *
   * The words were saying what the figure already says, and the whole chip is the button,
   * so "Collect" was naming the thing the player was already pressing. What is left is
   * the troops waiting — and it wobbles, the same four-second juggle every other waiting
   * thing in the app uses.
   */
  it("offers the store as a figure that asks to be tapped", () => {
    const s = dug(10_000);
    s.update((p) => { p.granaryAt = Date.now() - 6 * HOUR; });
    const pill = granaryPill(s, () => {});
    expect(pill.className).toContain("ready");
    expect(pill.querySelector(".gp-go"), "the word came back").toBeNull();
    expect(pill.querySelector(".gp-k"), "the word came back").toBeNull();
    expect(pill.querySelector(".gp-n")?.textContent).toBe(`+${compact(s.granary().stored)}`);
    const sheet = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    expect(sheet, "the waiting figure does not ask to be looked at")
      .toMatch(/#home #granaryPill\.granpill\.ready \.gp-n \{[^}]*animation:\s*newtag-juggle/);
  });

  /*
   * ...AND A FULL STORE GOES RED — "when it reaches a cap fill inside of the block should
   * be red." A store that has stopped filling earns nothing: every hour it stays full is
   * an hour the colony did not grow, which is the one state on this chip worth a colour.
   */
  it("turns red once the store has stopped filling", () => {
    const s = dug(10_000);
    s.update((p) => { p.granaryAt = Date.now() - 2 * HOUR; });
    expect(s.granary().fillsIn, "the fixture is already full").toBeGreaterThan(0);
    const pill = granaryPill(s, () => {});
    const says = (): string[] => Array.from(pill.querySelectorAll(".gp-say"), (n) => n.textContent ?? "");
    expect(pill.className, "a filling store is already shouting").not.toContain("full");
    expect(says()).toEqual([]);

    s.update((p) => { p.granaryAt = Date.now() - 400 * HOUR; });
    expect(s.granary().fillsIn).toBe(0);
    pill.dispatchEvent(new Event("wake"));              // it filled while the app was away
    expect(says()).toEqual(["Garrison full", "Collect now"]);
    expect(pill.className, "a capped store says nothing about it").toContain("full");
    const sheet = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    // THE RIM, not the fill — "let's do outer part to be red not the inside fill" — and
    // it breathes, which is the rest of what was asked for.
    const capped = /#home #granaryPill\.granpill\.full::before \{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(capped, "the capped chip is not red").toMatch(/border:[^;]*var\(--danger\)/);
    expect(capped, "the red does not pulse").toMatch(/animation:\s*gran-full/);
    expect(capped, "the red went through the middle rather than round the edge")
      .not.toMatch(/background:/);
    // The two messages take turns: one movement, the second box half of it behind the first.
    const box = /#home \.gp-say \{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(box).toMatch(/background: #fff;/);
    const loop = Number(/gran-say ([\d.]+)s linear infinite/.exec(box)?.[1]);
    const behind = Number(/#home \.gp-say \+ \.gp-say \{ animation-delay: ([\d.]+)s; \}/.exec(sheet)?.[1]);
    expect(behind * 2).toBeCloseTo(loop);
    pill.querySelector<HTMLElement>(".gp-say")!.click();
    expect(says(), "pressing the message did not collect").toEqual([]);
    expect(s.granary().stored).toBeLessThan(1);
  });

  /*
   * AN EMPTY STORE WITH AN UPGRADE WAITING LEADS TO IT — "if you click on it while it's
   * empty and there is an upgrade available it should take you to anthill."
   */
  it("goes to the Anthill when it is empty and can be upgraded, and only then", () => {
    const s = dug(10_000);
    let sent = 0, collected = 0;
    const pill = granaryPill(s, () => { collected += 1; }, undefined, () => { sent += 1; });

    s.update((p) => { p.mycel = 1e6; p.granaryAt = Date.now() - 6 * HOUR; });
    expect(s.canUpgradeGranary(), "the fixture has no upgrade to offer").toBe(true);
    pill.click();
    expect([collected, sent], "waiting troops were passed over").toEqual([1, 0]);
    expect(s.granary().stored).toBeLessThan(1);
    pill.click();
    expect([collected, sent], "the empty store went nowhere").toEqual([1, 1]);

    s.update((p) => { p.mycel = 0; });
    pill.click();
    expect([collected, sent], "left Home with nothing to buy").toEqual([1, 1]);
  });

  /*
   * A HOLE IS STILL A ROW. "I know it's not unlocked but we need to still have it for the
   * ui, just to show it as locked or unavailable or resting or just being 0."
   *
   * The pill was drawn only once the room was dug, so a reset colony lost it and the
   * whole home screen shifted up. Undug it is dimmed, reads nothing an hour, says it is
   * RESTING rather than foraging, offers no Collect over an empty hole, and sends the tap
   * to the room that digs it instead of paying out zero.
   */
  it("holds its place on the row before the granary is dug", () => {
    const s = store(0, 0, 10_000);
    expect(s.granary().level, "the fixture already has a granary").toBe(0);
    let sent = 0, collected = 0;
    const pill = granaryPill(s, () => { collected += 1; }, undefined, () => { sent += 1; });
    expect(pill.className).toContain("undug");
    expect(pill.className).not.toContain("ready");
    // The figure is the whole chip now (§ ONE FIGURE AND NOTHING ELSE), so an undug
    // granary says what it forages — nothing — and the grey says the rest.
    expect(pill.querySelector(".gp-n")?.textContent).toBe("+0.0/h");
    expect(pill.querySelector(".gp-k"), "the word came back").toBeNull();
    expect(pill.querySelector(".gp-go"), "offered to collect from a hole").toBeNull();
    pill.click();
    expect(sent, "the tap went nowhere").toBe(1);
    expect(collected, "an undug granary paid out").toBe(0);
    // ...and dimmed, which is the only part of "locked" that is not in the words.
    const sheet = readFileSync(resolve(__dirname, "..", "skin.css"), "utf8");
    // ...and GREY, not see-through: "no transparency". An `opacity` here let the forest
    // show through the one chip on home that is not working.
    const rule = /\.granpill\.undug \{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(rule, "an undug pill looks exactly like a working one").toMatch(/grayscale/);
    expect(rule, "the pill is see-through rather than grey").not.toMatch(/opacity/);
  });

  /*
   * THE BLUE ARROW RIDES THE PILL WHEN THE ROOM COULD BE DUG DEEPER — "add upgrade tag
   * to foraging on the home screen, as well as when it's resting if a player can upgrade
   * it."
   *
   * The same arrow and the same question as the Anthill's bands and the bottom bar
   * (`canUpgradeGranary`), so the three can never disagree. It matters most on a RESTING
   * pill: an undug granary a player can afford is a room they do not know they have.
   */
  it("wears the upgrade arrow while the granary can be dug, resting or foraging", () => {
    const s = store(0, 0, 10_000);
    expect(granaryPill(s, () => {}).querySelector(".uptag"),
      "an arrow on a granary nobody can afford").toBeNull();

    // RESTING, and affordable: the one that matters most.
    s.update((p) => { p.mycel = 1_000_000; });
    expect(s.granary().level, "the fixture already dug one").toBe(0);
    expect(granaryPill(s, () => {}).querySelector(".uptag"),
      "an undug granary the player could dig says nothing").toBeTruthy();

    // ...and FORAGING, with the next level in reach.
    s.update((p) => { p.granary = 1; p.granaryAt = Date.now(); });
    const pill = granaryPill(s, () => {});
    expect(pill.textContent).toContain("/h");
    expect(s.canUpgradeGranary(), "the next level is out of reach in this fixture").toBe(true);
    expect(pill.querySelector(".uptag"), "a granary that could be dug deeper says nothing")
      .toBeTruthy();

    // Out of mycelium, and the arrow goes.
    s.update((p) => { p.mycel = 0; });
    expect(granaryPill(s, () => {}).querySelector(".uptag"),
      "the arrow stayed with an empty purse").toBeNull();
  });

  // Empty, it says what it is DOING. A blank control reads as a broken one.
  it("states the rate while the store is still filling", () => {
    const s = dug(10_000);
    s.update((p) => { p.granaryAt = Date.now(); });
    const pill = granaryPill(s, () => {});
    expect(pill.className).not.toContain("ready");
    expect(pill.textContent).toContain("/h");
    expect(pill.querySelector(".gp-go"), "offered to collect an empty store").toBeNull();
  });

  it("pays the store into the colony and tells the screen what came in", () => {
    const s = dug(10_000);
    s.update((p) => { p.granaryAt = Date.now() - 400 * HOUR; });
    const before = s.get().colony;
    let paid = 0;
    const pill = granaryPill(s, (got) => { paid = got; });
    pill.click();
    expect(paid).toBe(granaryFull(before, 1));
    expect(s.get().colony).toBe(before + paid);
    // And it redraws itself: the store it just emptied must not still be on offer.
    expect(pill.className).not.toContain("ready");
  });

  // Collecting nothing must not report a payout, and must not restart the clock.
  it("does nothing at all when the store is empty", () => {
    const s = dug(10_000);
    const stamp = Date.now();
    s.update((p) => { p.granaryAt = stamp; });
    let calls = 0;
    granaryPill(s, () => { calls++; }).click();
    expect(calls).toBe(0);
    expect(s.get().granaryAt).toBe(stamp);
    expect(s.get().colony).toBe(10_000);
  });
});
