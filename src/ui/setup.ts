/**
 * THE SETUP: ONE SCREEN, TWO CHOICES.
 *
 * It was three — a map picker, a colony picker and a formation picker — and the first of
 * them asked a new player to choose between 7×7, 9×9 and 13×13 before they knew what a
 * Hive was. There is one board now (`engine/config.ts`), so the map screen had nothing
 * left to ask; and what remained was two pickers of the same shape, one after the other,
 * for two facts about the same five tiles.
 *
 * So: ONE board, drawn once, with the player's own formation on it. Under it a row that
 * steps through the choice — an arrow, a name, an arrow — and under that the button that
 * moves on. Pressing it does not navigate: the SAME row starts naming colonies instead of
 * formations, the tiles on the board recolour, and the button becomes Play. The picture
 * never changes place, so the player is watching the one thing they are deciding about
 * rather than two screens of cards.
 *
 * The board shows NO ENEMY. A colony in the far corner is the only thing on the picture
 * that is not the choice being made, and at this size it reads as part of the formation.
 *
 * It MUTATES the choices it is given rather than returning a new one. The object is the
 * app's, the screen is its editor, and the tour walks the player through it a step at a
 * time — a copy handed back at the end would lose a choice the moment a step navigated.
 */
import { SPECIES, START_SHAPES, createGame, razeTile } from "../engine";
import type { GameState, Look, MapId, ShapeId, SpeciesId } from "../engine";
import { SPECIES_ORDER, SPECIES_UNLOCK, chapterOf, productForSpecies } from "../platform";
import type { ProfileStore } from "../platform";
import { groundFor } from "./regions";
import { antHead, drawSnapshot, groundReady, lookCol, setFactionColor } from "../render";
import { abilityArtFor } from "./abilityart";
import { cutCoverFor } from "./covers";
import { say } from "./says";
import { el, hudMark, resourcePrice, screenEl, screenHeader } from "./chrome";
import { showRewardReveal } from "./reward-reveal";
import { icon } from "./icons";
import { powerTag, updatePowerTag } from "./power-tag";

/** What a match is built from. The setup screen is the only thing that writes it. */
export interface Choices {
  map: MapId;
  species: SpeciesId;
  shape: ShapeId;
}

export interface SetupOptions {
  /** Written in place as the player picks. */
  choices: Choices;
  profile: ProfileStore;
  /** The back arrow on the first step. */
  onBack: () => void;
  /** Play: the flow is done and the match can be found. */
  onBegin: () => void;
  /** The shop, for the colony that is sold for money. */
  onShop?: () => void;
  /** The router's cue that a step was completed, for the guided tour. */
  onStep?: (step: Step) => void;
  /**
   * INFINITE ASKS FOR THE ANT AND NOTHING ELSE: there is no formation up there. What the
   * ant's ability does in that mode is written under its name, because it is not quite what
   * it does on the 9x9 and this is where the ant is being chosen for it.
   */
  climb?: (id: SpeciesId) => string;
  /** The same two choices, made for a practice match (`App.startPractice`). */
  practice?: boolean;
}

/** The two things this screen asks, in the order it asks them. */
export type Step = "shape" | "species";

const SHAPE_IDS = Object.keys(START_SHAPES) as ShapeId[];

/** Soil above and below the playfield, in tiles. */
export const MAP_PAD_TILES = 0.9;
/** Painted regions reach the horizontal edges with this smaller side margin. */
const MAP_PAD_INLINE_TILES = 0.55;

/** `.screen`'s own inset, which the stage does not add to (skin.css). */
const GUTTER_PX = 16;
/**
 * The header above the picture and the picker + PLAY below it. A measured constant rather
 * than a reading, because the board is drawn while the screen is still being built and has
 * no layout to measure; it only has to be near enough that the picture never outgrows the
 * room, which the bottom-aligned stage then takes up from below.
 */
const CHROME_PX = 330;
/**
 * A ceiling, for a tablet. Left to the width alone the board grows past the reading column
 * the name and the button underneath it are held to, and a picture wider than its own
 * controls reads as two screens stacked.
 */
const MAX_BOARD_PX = 520;

export function buildSetup(o: SetupOptions): HTMLElement {
  const root = screenEl(o.climb ? "climbers" : o.practice ? "practice" : "formation");
  let step: Step = o.climb ? "species" : "shape";

  /*
   * EVERY COLONY IS ON THE RAIL, owned or not — "when choosing species should see others
   * as well but ones that player doesn't own should be black and white."
   *
   * It walked only what the player owned, because an arrow that steps onto something the
   * screen then refuses is a dead end. What makes it not a dead end is saying so: a
   * locked colony is drawn in black and white, PLAY goes grey and dead under it, and the
   * price sits on the picture so it can be bought on the spot. The goal is visible again
   * without the old version's silent refusal.
   */
  const all = SPECIES_ORDER.slice();
  const owns = (id: SpeciesId): boolean => o.profile.isUnlocked(id);
  // The screen still OPENS on something they can field: the last colony played, or the
  // first they own if that one has gone.
  if (!owns(o.choices.species)) {
    o.choices.species = (all.find(owns) ?? all[0]) as SpeciesId;
  }
  // THE PICKER OPENS ON THE LAST PICK. It used to reset to the first formation every time,
  // which meant a player with a favourite re-stepped to it before every single match. The
  // choice is carried on the profile (`lastShape`/`lastSpecies`, written when a match
  // starts), so all this screen does is refuse one the build no longer has.
  if (!SHAPE_IDS.includes(o.choices.shape)) o.choices.shape = SHAPE_IDS[0] as ShapeId;

  const head = el("div", "setuptop");
  root.appendChild(head);

  const stage = el("div", "setupstage");
  const shot = document.createElement("canvas");
  shot.id = "setupBoard";
  stage.appendChild(shot);
  // THE COLONY STEP SHOWS THE COLONY, NOT THE BOARD. The second step recoloured the same
  // picture and stepped the name under it, so the thing the player was choosing — which
  // ant — was a word and a tint on a map. It is the colony's own painting now, and the
  // paintings SLIDE: a rail of all of them, moved one across per press, so stepping
  // through reads as walking down a row rather than as one picture being swapped.
  const reel = el("div", "coverslide");
  reel.id = "setupReel";
  const rail = el("div", "coverrail");
  /*
   * The rail is rebuilt only when something it SHOWS has changed — which colonies are
   * owned, and whether the purse covers the next price. Rebuilding it on every render
   * would reload eight paintings each time an arrow is pressed; never rebuilding it
   * leaves a dead price on a colony the player can now afford.
   */
  let railState = "";
  const syncRail = (): void => {
    const sig = all.filter(owns).join(",");
    if (sig === railState) return;
    railState = sig;
    rail.replaceChildren(...all.map(
      (id) => coverPane(id, o.profile.lookFor(id), !owns(id)),
    ));
  };
  syncRail();
  reel.appendChild(rail);
  const preview = el("div", "setup-colony-preview power-host");
  const power = powerTag(o.profile.powerFor(o.choices.species).total, {level:o.profile.get().research[o.choices.species]?.level ?? 0, owned:o.profile.isUnlocked(o.choices.species)});
  power.id = "setupPower";
  // What its ability does, said the way a match says it: the picture, the name and the words.
  const tell = el("button", "setup-info", "!");
  tell.type = "button";
  tell.onclick = () => {
    const id = o.choices.species, { ability, name } = SPECIES[id], painted = abilityArtFor(ability);
    const art = painted ? el("img") as HTMLImageElement : null;
    if (art && painted) { art.src = painted; art.alt = ""; }
    say(root, {
      title: ability.name, body: o.climb?.(id) ?? ability.desc, over: name, colour: "var(--you-glow)", art,
    }, () => tell.focus({ preventScroll: true }));
  };
  const marks = el("div", "setup-marks");
  marks.append(tell, power);
  preview.append(reel, marks);
  stage.appendChild(preview);
  root.appendChild(stage);

  const foot = el("div", "setupfoot");
  const picker = el("div", "pickrow");
  const prev = arrow("back", "Previous");
  prev.id = "pickPrev";
  const label = el("div", "pickname");
  label.id = "pickName";
  const next = arrow("next", "Next");
  next.id = "pickNext";
  picker.append(prev, label, next);

  const go = el("button", "cta");
  go.id = "setupGo";
  foot.append(picker, go);
  root.appendChild(foot);

  const draw = (): void => {
    syncRail();
    // The whole UI takes the colony's colours — the button, the chips, the board — so the
    // recolour has to happen before the picture is drawn, not after (§ skins).
    setFactionColor("you", o.choices.species, o.profile.lookFor(o.choices.species));
    // Which of the two pictures the stage is showing. Both stay in the DOM: the rail has
    // to keep its position so stepping back to the colony lands where it was left, and
    // rebuilding it per press would restart the slide from a standing start every time.
    const picking = step === "species";
    reel.classList.toggle("on", picking);
    preview.classList.toggle("on", picking);
    root.classList.toggle("picking", picking);
    updatePowerTag(power, o.profile.powerFor(o.choices.species).total, {level:o.profile.get().research[o.choices.species]?.level ?? 0, owned:o.profile.isUnlocked(o.choices.species)});
    shot.classList.toggle("off", picking);
    rail.style.transform = `translate3d(${-100 * Math.max(0, all.indexOf(o.choices.species))}%,0,0)`;
    // THE GROUND THE MATCH WILL BE PLAYED ON, not a generic one: the player is choosing a
    // formation FOR a place, and the region is decided by the chapter they are standing on
    // (§ THE BOARD'S GROUND IS PAINTED PER REGION). The lookup is done HERE because the
    // renderer may not read the progression layer — what crosses is a url.
    const art = groundFor(chapterOf(o.profile.get().colony));
    drawBoard(shot, o.choices.shape, o.choices.species, art);
    // A STILL IS DRAWN ONCE, and the picture is a file that lands a beat later — so
    // without this the screen keeps the drawn ground for ever while the match it opens
    // plays on the painting. The redraw reads the choices LIVE, or a picture arriving
    // after the player has stepped on would put the previous formation back.
    //
    // THE REDRAW IS WHY THIS SCREEN USED TO BLINK, and the fix is not here. Opening it
    // for the first time showed one frame of the game's own DRAWN forest floor and then
    // the region — reported exactly that way. WAITING for the picture instead was tried
    // and is worse: an image element that never fires either event (jsdom, and any
    // browser that simply never answers) leaves the board blank for ever, and a blank
    // square reads as broken where a redraw reads as loading. So the picture is asked
    // for a screen EARLIER, on home (`App.renderHome`), and by the time PLAY is pressed
    // it is already in hand — the first draw gets it and there is nothing to redraw.
    void groundReady(art).then(() => {
      if (shot.isConnected) drawBoard(shot, o.choices.shape, o.choices.species, art);
    });
  };

  const render = (): void => {
    head.replaceChildren();
    screenHeader(head, {
      title: step === "shape" ? "Formation" : "Colony",
      onBack: () => (step === "shape" || o.climb ? o.onBack() : back()),
      backId: "setupBack",
    });
    tell.setAttribute("aria-label", `What the ${SPECIES[o.choices.species].name}'s ability does`);
    label.replaceChildren();
    // NO HEAD BESIDE THE NAME. It was there because a colony is a face everywhere else it
    // is named — but the picture above the name is now that colony, at the size the art
    // was painted for, so the little drawn head was the same fact twice on one line and
    // the smaller of the two.
    label.appendChild(el("span", "picktext", step === "shape"
      ? shapeName(o.choices.shape)
      : SPECIES[o.choices.species].name));
    /*
     * THE BUTTON IS WHATEVER THE COLONY UNDER IT NEEDS — "play should just turn into
     * buying button. Same size and everything just with price."
     *
     * One control in one place, so nothing on the screen moves as the rail steps from a
     * colony that can be played to one that has to be bought: PLAY on a colony they own,
     * the PRICE on one they do not, and the way to the shop on the one colony mycelium
     * cannot buy at all (profile.canUnlock — premium is sold for money).
     */
    go.replaceChildren();
    go.classList.remove("off", "buycta");
    const id = o.choices.species;
    if (step === "shape") {
      go.textContent = "Next";
      go.disabled = false;
      go.removeAttribute("aria-label");
    } else if (owns(id)) {
      go.textContent = "Play";
      go.disabled = false;
      go.removeAttribute("aria-label");
    } else if (o.profile.canUnlock(id)) {
      const cost = SPECIES_UNLOCK[id];
      const affordable = o.profile.get().mycel >= cost;
      go.classList.add("buycta");
      if (!affordable) go.classList.add("off");
      const amount = resourcePrice(cost, !affordable);
      amount.classList.add("ant-price");
      go.append(hudMark("mycel", 22), amount);
      go.disabled = !affordable;
      go.setAttribute("aria-label", `Unlock ${SPECIES[id].name} for ${cost} mycelium`);
    } else {
      const product = productForSpecies(id);
      go.textContent = product ? `Buy in shop · ${product.price}` : "In the shop";
      go.disabled = !product || !o.onShop;
      go.removeAttribute("aria-label");
    }
    // A DEAD ARROW HAS TO LOOK DEAD. Clamping without this is a control that answers a
    // press by doing nothing, which is the one thing this app keeps being bitten by —
    // from the outside it is indistinguishable from a button that has stopped working.
    const list = step === "shape" ? (SHAPE_IDS as string[]) : (all as string[]);
    const at = list.indexOf(step === "shape" ? o.choices.shape : o.choices.species);
    prev.disabled = at <= 0;
    next.disabled = at >= list.length - 1;
    draw();
  };

  /**
   * THE PICKER STOPS AT BOTH ENDS; it does not wrap.
   *
   * It used to, and with the colony step drawn as a RAIL that is the one place wrapping
   * cannot work: going past the last colony slid the whole row backwards across every
   * other one to reach the first, which reads as the screen throwing the player back to
   * the start rather than as one more step. Clamping is also what lets the arrow at the
   * end go DEAD and SAY SO — a wrapping picker has no ends, so it can never tell you
   * that you have seen everything.
   *
   * BOTH steps stop, not just the colony one. They are the same two arrows in the same
   * place on one screen, and an arrow that wraps on the formation and stops on the
   * colony is two behaviours to learn for one control.
   *
   * THE DISABLED ARROW IS THE MECHANISM, not a second one. A first version also clamped
   * the index in here, and the mutation that turned that clamp back into a wrap passed
   * every test — because a disabled button cannot be pressed, so the clamp was
   * unreachable code dressed as a rule (§ the ability card: one mechanism, and the one a
   * player can see). What is left is a FALLBACK: a press that got through anyway leaves
   * the choice where it was, rather than stepping off the end of the list.
   */
  const cycle = (by: number): void => {
    if (step === "shape") {
      const i = SHAPE_IDS.indexOf(o.choices.shape);
      o.choices.shape = SHAPE_IDS[i + by] ?? o.choices.shape;
    } else {
      const i = all.indexOf(o.choices.species);
      o.choices.species = all[i + by] ?? o.choices.species;
    }
    render();
  };
  prev.onclick = () => cycle(-1);
  next.onclick = () => cycle(1);

  /*
   * ...AND THE PICTURE IS A CONTROL TOO. "Same way i can choose the specie with the arrow
   * i should also be able to slide them left and right if i slide directly on the image."
   *
   * The colonies are already drawn as a RAIL that slides one pane per press, so a drag
   * across it is the gesture the picture is making a promise about — a row you can see
   * moving sideways that only answers two small buttons is the screen asking to be swiped
   * and then refusing.
   *
   * ONE STEP PER SWIPE, through the same `cycle` as the arrows: same clamping at both
   * ends, same render, nothing to keep in step. A flick that is mostly vertical is left
   * alone — the page under it scrolls — and `touchmove` is cancelled once a drag is
   * running, which is the only thing that stops Chromium taking a horizontal gesture for
   * its own back-navigation.
   */
  let from: { x: number; y: number } | null = null;
  reel.addEventListener("pointerdown", (e: PointerEvent) => {
    from = { x: e.clientX, y: e.clientY };
  });
  reel.addEventListener("touchmove", (e: TouchEvent) => {
    if (from) e.preventDefault();
  }, { passive: false });
  reel.addEventListener("pointercancel", () => { from = null; });
  reel.addEventListener("pointerup", (e: PointerEvent) => {
    const start = from;
    from = null;
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    // A TAP IS NOT A SWIPE, and neither is a scroll: it has to travel, and it has to
    // travel sideways more than it travels down.
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) <= Math.abs(dy)) return;
    cycle(dx < 0 ? 1 : -1);
  });

  const back = (): void => { step = "shape"; render(); };

  /*
   * MONEY IS NEVER SPENT ON ONE TAP. "Also confirmation pop up."
   *
   * The button under a locked colony is in exactly the place PLAY was a moment ago, so
   * the tap that used to start a match would otherwise spend a colony's worth of
   * mycelium on the way past. The sheet names what is being bought and what it costs,
   * and the way out of it is the bigger of the two answers to find.
   */
  const askToBuy = (id: SpeciesId): void => {
    const cost = SPECIES_UNLOCK[id];
    const wrap = el("div", "buyask");
    const card = el("div", "buyask-card");
    card.append(
      el("h2", "buyask-h", `Unlock ${SPECIES[id].name}?`),
      el("p", "buyask-p", "It joins your collection for good — field it in any match."),
    );
    const price = el("div", "buyask-price");
    price.append(hudMark("mycel", 24), resourcePrice(cost));
    card.appendChild(price);
    const row = el("div", "buyask-row");
    const no = el("button", "btn buyask-no", "Cancel");
    const yes = el("button", "cta buyask-yes", "Unlock");
    row.append(no, yes);
    card.appendChild(row);
    wrap.appendChild(card);
    const close = (): void => { wrap.remove(); go.focus({ preventScroll: true }); };
    // A TAP ON THE DARK IS A NO, like every other sheet in the app — and a tap inside the
    // card is not, or the thing being read would dismiss itself.
    wrap.onclick = (e) => { if (e.target === wrap) close(); };
    no.onclick = close;
    yes.onclick = () => {
      close();
      if (!o.profile.unlockSpecies(id)) return;
      render();
      showRewardReveal(root, [{ kind: "species", species: id }]);
    };
    root.appendChild(wrap);
    queueMicrotask(() => { if (yes.isConnected) yes.focus({ preventScroll: true }); });
  };

  go.onclick = () => {
    if (step === "shape") {
      step = "species";
      render();
      o.onStep?.("shape");
      return;
    }
    // The same button, and what it does is whatever it currently SAYS.
    if (!owns(o.choices.species) && productForSpecies(o.choices.species)) { o.onShop?.(); return; }
    if (!owns(o.choices.species)) { askToBuy(o.choices.species); return; }
    o.onStep?.("species");
    o.onBegin();
  };

  render();
  return root;
}

/** "zigzag" → "Zigzag". The ids are the names; there is no second table to keep in step. */
export const shapeName = (id: ShapeId): string => id.charAt(0).toUpperCase() + id.slice(1);

/** The board as it opens with this formation on it, and no enemy. */
export function openingFor(shape: ShapeId, species: SpeciesId): GameState {
  const state = createGame({
    map: "small",
    species: { you: species, ai: species },
    shape: START_SHAPES[shape],
    // Seeded on nothing that moves, so stepping through twelve formations does not
    // reshuffle the ground under them.
    seed: 0x5eed,
  });
  for (const row of state.grid) {
    for (const t of row) {
      if (t.owner !== "ai") continue;
      razeTile(t);
      t.guard = 0;
    }
  }
  return state;
}

/** How much of the board a small picture of a formation shows: the player's own corner. */
export const CORNER = 5;

/** A FORMATION ON ITS OWN, for where the picture is small: the corner it stands in and no more. */
export function drawFormation(canvas: HTMLCanvasElement, shape: ShapeId, species: SpeciesId, art: string): void {
  const state = openingFor(shape, species);
  drawSnapshot(canvas, state, {
    tile: 24, terrain: true, art, padTiles: 0, fluid: true, hideCounts: true,
    view: { c: 0, r: state.size - CORNER, cols: CORNER, rows: CORNER },
  });
}

/**
 * THE BOARD, AS THE MATCH WILL DRAW IT — with the player's five tiles and nobody else's.
 *
 * A real `GameState` through the board's own code (render/snapshot.ts), so the terrain, the
 * rocks, the resources and the Hive are where they will actually be, and a change to how a
 * nest is drawn reaches this screen on the same commit. The ENEMY is razed off it: their
 * corner is the one thing in the picture that is not the choice being made.
 */
function drawBoard(canvas: HTMLCanvasElement, shape: ShapeId, species: SpeciesId, art: string): void {
  const state = openingFor(shape, species);
  const w = window.innerWidth || 390;
  const h = window.innerHeight || 780;
  // The picture is the middle of the screen, and it is sized against what is ACTUALLY
  // left: the screen's own 16px gutter either side, and the header and the picker row
  // above and below it. Sized off a fraction of the viewport instead, the board came out
  // wider than the box it is centred in — and a picture wider than its column does not
  // centre, it overflows to the right and is clipped there.
  const across = state.size + 2 * MAP_PAD_INLINE_TILES;
  const down = state.size + 2 * MAP_PAD_TILES;
  // CSS owns the final column width. Round the backing image up so it can fill that
  // column, while the independent height limit preserves the board on short phones.
  const tile = Math.max(12, Math.ceil(Math.min(
    (w - GUTTER_PX * 2) / across, (h - CHROME_PX) / down, MAX_BOARD_PX / across,
  )));
  drawSnapshot(canvas, state, {
    tile, terrain: true, art, padTiles: MAP_PAD_TILES, padTilesX: MAP_PAD_INLINE_TILES,
  });
}

/**
 * ONE COLONY ON THE RAIL.
 *
 * A COLONY WITHOUT A PAINTING KEEPS ITS DRAWN HEAD, in a pane of the same shape — the
 * same rule the species page's cover follows, and the reason the structure could land
 * before the art did. A pane that simply vanished would leave a hole in the rail and put
 * every colony after it one place out, which is the one thing a slider must not do.
 */
function coverPane(id: SpeciesId, look: Look, locked: boolean): HTMLElement {
  const pane = el("div", "coverpane");
  pane.dataset.species = id;
  // BLACK AND WHITE, not faded: a greyed picture is a colony that exists and is not
  // yours, where a see-through one is a colony that is half there. The PRICE is not on
  // the picture — it is on the button underneath, which is the one the thumb is already
  // resting on.
  pane.classList.toggle("locked", locked);
  // THE CUT-OUT, not the painting: the pane supplies its own ground, so an ant with
  // its own lit brown rectangle baked in would be a photograph inside the frame
  // (ui/covers.ts). The species page's hero takes the other one.
  const art = cutCoverFor(id);
  if (art) {
    const img = document.createElement("img");
    img.src = art;
    img.className = "coverimg";
    // The NAME is written directly under the rail, so the picture repeating it would be
    // the same thing said twice to a screen reader (§ EVERY CONTROL SAYS WHAT IT IS).
    img.alt = "";
    img.setAttribute("aria-hidden", "true");
    img.decoding = "async";
    pane.appendChild(img);
  } else {
    pane.classList.add("plain");
    const mark = document.createElement("canvas");
    mark.width = 320; mark.height = 320;
    mark.className = "coverhead";
    mark.setAttribute("aria-hidden", "true");
    const ctx = mark.getContext("2d");
    if (ctx) antHead(ctx, 160, 160, 145, lookCol(id, look), look);
    pane.appendChild(mark);
  }
  return pane;
}

/** One of the two stepper buttons. A mark and a name, never a glyph (§10). */
/** How far a drag across the colony has to travel before it counts as a step. */
const SWIPE_MIN = 40;

export function arrow(mark: string, label: string): HTMLButtonElement {
  const b = el("button", "pickarrow");
  b.appendChild(icon(mark, 20));
  b.setAttribute("aria-label", label);
  return b as HTMLButtonElement;
}

/** The enemy's formation, chosen at setup time — the engine itself stays free of randomness. */
export function rollShape(rng: () => number = Math.random): ShapeId {
  return SHAPE_IDS[Math.floor(rng() * SHAPE_IDS.length)] ?? "wedge";
}

/**
 * The AI fields a species different from yours, weighted toward combat power so it stays a
 * consistent threat — but every non-premium species can still turn up. Setup-time only:
 * the engine itself stays free of randomness (PROJECT_GUIDE.md §4.1).
 */
export function rollAISpecies(yours: SpeciesId, rng: () => number = Math.random): SpeciesId {
  const pool = (Object.keys(SPECIES) as SpeciesId[])
    .filter((k) => k !== yours && !SPECIES[k].premium);
  if (!pool.length) return yours;
  const weight = (k: SpeciesId): number => 0.5 + SPECIES[k].atk * SPECIES[k].def;
  const total = pool.reduce((s, k) => s + weight(k), 0);
  let roll = rng() * total;
  for (const k of pool) {
    roll -= weight(k);
    if (roll <= 0) return k;
  }
  return pool[pool.length - 1] as SpeciesId;
}
