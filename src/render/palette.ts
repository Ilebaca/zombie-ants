/**
 * Colours for the board.
 *
 * The palette lives in CSS custom properties (see index.html) and is read into `COL`
 * here, exactly as the legacy build did. Keeping CSS as the source of truth is what lets
 * a species swap recolour the whole UI — HUD chips, buttons and canvas — in one write.
 */
import type { Look, Player, SpeciesId } from "../engine";
import { loadTypography } from "./typography";

/** [ base, vivid (buttons/highlights/glow), dark ] */
export const SPECIES_COL: Record<SpeciesId, readonly [string, string, string]> = {
  ghost:      ["#c5d0e6", "#eaf2ff", "#6f7c95"],
  pharaoh:    ["#e7a93a", "#ffc62f", "#9c6f17"],
  leafcutter: ["#4fae46", "#56d840", "#266a22"],
  fire:       ["#ff7a45", "#ff8f43", "#b8431d"],
  army:       ["#7d5733", "#cf9354", "#482d13"],
  carpenter:  ["#5a6173", "#a3adc4", "#2c313d"],
  bullet:     ["#9a2740", "#ec4763", "#56101f"],
  demon:      ["#c220a0", "#ff54d4", "#730f5c"],
};

/**
 * The board's palette.
 *
 * The playfield is a DIORAMA: a rounded tray with a mossy rim, sitting on the same deep
 * forest the rest of the app uses. The surround matches the page, so the board reads as a
 * patch of bare soil cleared in the undergrowth rather than a window onto somewhere else.
 *
 * The ground is dark earth in two shades: two, because the checkerboard gives the eye a
 * grid without a single drawn line. Dark, so that the colonies are the brightest thing on
 * the board — every species colour has to sit on this and be the first thing seen.
 */
export const MAP = {
  /** Behind the tray — matches the page so the canvas has no visible seam. */
  surround: "#142318",
  /** The tray: a pale rim with a solid darker band beneath it, never a blurred shadow. */
  trayRim: "#3d5c44",
  trayEdge: "#0d1810",
  trayShade: "rgba(0,0,0,0.45)",

  /** The two checker shades, and the shadow objects cast onto them. */
  groundA: "#5c4a33",
  groundB: "#51402c",
  groundShade: "rgba(0,0,0,0.34)",
  /** A shade darker than groundB, for the tonal drift in the undergrowth. */
  groundDark: "#3d3122",
  /** The cleared patch the grid sits on — lighter than the ground around it. */
  clearing: "rgba(126,102,68,0.55)",

  /** Scenery: fallen logs and greenery in the margin, none of it interactive. */
  log: "#6b4f33",
  logTop: "#846544",
  logShade: "rgba(0,0,0,0.32)",
  logEnd: "#4d3823",
  leaf: "#4e7a3a",
  leafDark: "#37592a",

  motes: "rgba(190,235,160,0.20)",

  /** Stone: a cool grey-brown, the one desaturated thing on the board. */
  rock: "#5f6357",
  rockTop: "#787d6e",
  rockEdge: "#33362e",

  /**
   * Resources are a turquoise crystal, not a gold one. Gold on sand is barely a step in
   * value, and it collided with the gold the interface uses for "spend"; turquoise is the
   * one hue that stays clear of both colony colours AND the ground.
   */
  resCell: "rgba(34,193,214,0.12)",
  resEdge: "rgba(13,142,163,0.55)",
  gem: "#22c1d6",
  gemTop: "#7fe6f2",
  gemEdge: "#0d8ea3",

  water: "#35a7e8",
  waterEdge: "#1b7cb5",
} as const;

const VAR_NAMES = [
  "you", "you-glow", "you-dark",
  "ai", "ai-glow", "ai-dark",
  "gold", "gold-glow",
  "hive", "hive-glow", "hive-soft", "hive-dim",
  "ink", "muted", "line", "bg1", "bg2",
] as const;

export type ColourName = (typeof VAR_NAMES)[number];

export const COL: Record<string, string> = {};

export function loadColors(): void {
  const style = getComputedStyle(document.documentElement);
  for (const n of VAR_NAMES) COL[n] = style.getPropertyValue("--" + n).trim();
  loadTypography(style);
}

/**
 * The colours a colony is actually drawn in.
 *
 * A skin's palette REPLACES the species' own (engine/skins.ts) — it is the part of a look
 * that carries furthest, because an overlay is a few pixels on a portrait and a palette is
 * every tile the colony holds. One function, so the board, the portraits and the pickers
 * cannot disagree about what a colony looks like.
 */
export const lookCol = (
  species: SpeciesId, look?: Look | null,
): readonly [string, string, string] =>
  look?.pal ?? SPECIES_COL[species] ?? SPECIES_COL.fire;

/**
 * THE SAME COLONY ON BOTH SIDES OF THE BOARD.
 *
 * "For each specie we need to have a main color which we already have and a slightly
 * darker version for when same colonies play against each other so there is distinction.
 * Also for each player's perspective they will be the one with main color."
 *
 * DERIVED, not typed out. A second palette per species is sixteen more hex codes to keep
 * in step with the first, and the day somebody retunes fire's orange the twin would still
 * be the old one. The rule is the whole design instead: the same hue, carried down.
 *
 * `0.62` rather than something gentler because this is read at the size of a tile on a
 * dark board, across a whole army — the two have to be told apart at a glance and from
 * the other end of the grid, which a few percent cannot do. The glow and the shadow come
 * down with it, so the twin is a complete colony palette and not a base colour wearing
 * somebody else's highlights.
 */
const MIRROR = 0.62;

/** One channel at a time, on a `#rgb` or `#rrggbb`; anything else is handed back. */
export function shade(colour: string, k: number): string {
  const raw = colour.trim();
  if (!raw.startsWith("#")) return raw;
  let hex = raw.slice(1);
  if (hex.length === 3) hex = hex.split("").map((x) => x + x).join("");
  if (hex.length !== 6 || !/^[0-9a-f]{6}$/i.test(hex)) return raw;
  const n = parseInt(hex, 16);
  const ch = (v: number): string =>
    Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** The same colony, carried down a shade: what the OTHER side fields in a mirror match. */
export const mirrorPal = (
  pal: readonly [string, string, string],
): readonly [string, string, string] =>
  [shade(pal[0], MIRROR), shade(pal[1], MIRROR), shade(pal[2], MIRROR)];

/**
 * Do these two colonies turn up in the same colours?
 *
 * The SPECIES is not the question — a skin replaces a species' palette outright
 * (engine/skins.ts), so two leafcutters can already be told apart if one of them is
 * wearing something, and two different species could in principle land on the same
 * palette. What is compared is what will actually be painted.
 */
export function sharePalette(
  a: SpeciesId, b: SpeciesId, lookA?: Look | null, lookB?: Look | null,
): boolean {
  return lookCol(a, lookA).join() === lookCol(b, lookB).join();
}

/** Repaint one faction in its species colours. Rewrites the CSS vars, then reloads `COL`. */
export function setFactionColor(
  faction: Player, species: SpeciesId, look?: Look | null,
  /**
   * Field the darker twin instead of the species' own colours.
   *
   * Only ever passed for the OPPONENT, and only when both sides would otherwise paint the
   * same: "for each player's perspective they will be the one with main color." Each
   * device decides this for itself, so both players see their own colony in the colour
   * they chose and the other one a shade down — which is the only arrangement where
   * neither player has to learn a colour that is not theirs.
   */
  mirror = false,
): void {
  const pal = mirror ? mirrorPal(lookCol(species, look)) : lookCol(species, look);
  const s = document.documentElement.style;
  s.setProperty("--" + faction, pal[0]);
  s.setProperty("--" + faction + "-glow", pal[1]);
  s.setProperty("--" + faction + "-dark", pal[2]);
  loadColors();
}

/** `which` picks the variant: undefined = base, "glow" = vivid, "dark" = shadow. */
export function ownerCol(owner: Player | null, which?: "glow" | "dark"): string {
  if (owner === "you") return COL[which ? "you-" + which : "you"] ?? "#ff7a45";
  if (owner === "ai") return COL[which ? "ai-" + which : "ai"] ?? "#27d3bd";
  return COL.line ?? "#26344c";
}

/** Add an alpha channel to a hex colour. Passes rgb()/rgba() strings through untouched. */
export function hexA(colour: string, a: number): string {
  const raw = colour.trim();
  if (!raw.startsWith("#")) return raw;
  let hex = raw.slice(1);
  if (hex.length === 3) hex = hex.split("").map((x) => x + x).join("");
  const n = parseInt(hex, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
