/**
 * A STILL OF THE BOARD, drawn by the board's own code.
 *
 * The manual (ui/rules.ts) explains the rules beside pictures of them, and a picture of a
 * game is only worth having if it cannot go stale. These are not screenshots: they are the
 * real `drawTile` over a real `GameState`, so a change to how a vein or a wild garrison is
 * drawn shows up in the manual on the same commit — and there is no image file to keep in
 * step with the game.
 *
 * One frame, no loop, no animation: everything is already landed, nothing is selected, and
 * the reveal is finished. The ground is the flat clearing rather than the baked scenery —
 * a fern in a figure two inches wide is noise, and the bake is sized for a whole screen.
 */
import type { Coord, GameState, Player } from "../engine";
import { Layout } from "./layout";
import {
  drawFillets, drawLeafWalls, drawSelection, drawSurge, drawTile, drawTip, drawTileBevels, drawTrails,
} from "./board";
import type { Scene, Tip } from "./board";
import { RevealTracker } from "./reveal";
import { MAP } from "./palette";
import { drawTerrain, groundPainted } from "./terrain";
import { basicLook } from "./art";
import type { Look } from "./art";

export interface SnapshotOptions {
  /**
   * WHAT THIS PICTURE IS, for somebody who cannot see it.
   *
   * A canvas carries no text, so without one a screen reader meets an unlabelled graphic
   * and says so — which is worse than saying nothing. So the default is SILENCE
   * (`aria-hidden`), and that is the right default here: nearly every snapshot in the app
   * illustrates prose that already says the same thing — a rule in the manual, a news post,
   * a map whose name is printed under it. Pass a label only where the picture carries
   * something the words around it do not.
   */
  label?: string;
  /**
   * Paint the soil and the feathered clearing under the board, the way the real ground
   * does (terrain.ts) — but no scenery. Between flat and `terrain`.
   */
  ground?: boolean;
  /**
   * THE REAL GROUND: the baked plate, with every rock, log, fern, tuft and pebble on it.
   *
   * This is what makes a preview a SCREENSHOT rather than a drawing of a board. The
   * manual's figures do not want it — a fallen log across a two-inch picture of a rule is
   * clutter — but a full-screen map preview does, because the scenery is most of what one
   * map looks like next to another.
   */
  terrain?: boolean;
  /**
   * THE REGION'S PICTURE, as a url — the same one the match plays on (`ui/regions.ts`).
   *
   * With `terrain`, this is what makes the setup screen's board the ground the player is
   * about to play on rather than a generic forest floor: they are choosing a formation FOR
   * a place, and the picture should be that place. A url rather than a chapter or a region,
   * because which picture belongs to which stretch of the road is a progression decision
   * and `render/` may not read one (§3) — the caller does the lookup.
   *
   * The manual's figures and the news pictures leave it unset on purpose. They illustrate a
   * RULE, which is true on every ground there is, so dressing them in one chapter's
   * artwork would say the rule belongs to that chapter.
   */
  art?: string | null;
  /**
   * Extra soil around the board, in TILES.
   *
   * The clearing is a feathered radial (terrain.ts) and it needs room to reach nothing: a
   * canvas cropped to the board cuts the gradient off mid-fade, and that crop is a visible
   * horizontal line across the picture. Two tiles of margin is enough for it to finish.
   */
  padTiles?: number;
  /** Horizontal padding override for previews whose painted ground is narrower. */
  padTilesX?: number;
  /**
   * Leave the canvas's CSS size to the stylesheet.
   *
   * By default the canvas is given its exact pixel size inline, which is what a figure in
   * the manual wants. In a grid of cards the card decides the width — and an inline height
   * then fights it: `max-width: 100%` squeezed the width while the inline height stood, so
   * a square picture came out as a tall thin one.
   */
  fluid?: boolean;
  /** Pixels per tile. The canvas is sized from this and the window. */
  tile?: number;
  looks?: Partial<Record<Player, Look>>;
  /**
   * The part of the board to show, in tiles. A figure is usually a corner of a position
   * rather than a whole map: the smallest board in the game is 7x7, and a 7x7 picture two
   * inches wide is mostly empty ground.
   */
  view?: { c: number; r: number; cols: number; rows: number };
  /**
   * Draw the board with no garrison numbers on it.
   *
   * A thumbnail is a picture of a PLACE. At twenty-odd pixels a tile the counts are three
   * pixels of noise on every square, and what the picture is for — the shape of the
   * position — is the thing they crowd out.
   */
  hideCounts?: boolean;
  /** A tile shown as picked up, and the squares it may act on. */
  selection?: Coord | null;
  valid?: readonly Coord[];
  /** A move being pointed at. */
  tip?: Tip;
}

/**
 * Draw `state` into `canvas`, sizing the canvas to fit the board exactly.
 *
 * Returns false when there is no 2D context — jsdom has none, and a screen must survive
 * that rather than throw (PROJECT_GUIDE.md §6).
 */
export function drawSnapshot(
  canvas: HTMLCanvasElement, state: GameState, opts: SnapshotOptions = {},
): boolean {
  const ts = opts.tile ?? 34;
  const pad = opts.padTiles !== undefined ? Math.round(ts * opts.padTiles) : Math.round(ts * 0.18);
  const padX = opts.padTilesX === undefined ? pad : Math.round(ts * opts.padTilesX);
  const view = opts.view ?? { c: 0, r: 0, cols: state.size, rows: state.size };
  const w = ts * view.cols + padX * 2;
  const h = ts * view.rows + pad * 2;
  if (opts.label) {
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", opts.label);
    canvas.removeAttribute("aria-hidden");
  } else {
    canvas.setAttribute("aria-hidden", "true");
    canvas.removeAttribute("role");
  }

  const dpr = Math.min(typeof devicePixelRatio === "number" ? devicePixelRatio : 1, 2);
  if (!opts.fluid) {
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  }
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));

  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // The layout is built by hand rather than measured: a figure is exactly as big as its
  // window, so there is no container to fit into and nothing to centre in. The window is
  // just an ORIGIN — every tile is still drawn, and the ones outside land off the canvas,
  // which is what keeps a colony's edges (fillets, trails) correct at the crop.
  const layout = new Layout(state.size);
  // The figure's own density, so the ground plate bakes at the resolution it will be drawn
  // at rather than being blown up on the way in (§ terrain.ts). A figure left at 1 here is
  // a soft picture on every phone.
  layout.dpr = dpr;
  layout.ts = ts;
  layout.ox = padX - view.c * ts;
  layout.oy = pad - view.r * ts;
  layout.width = w;
  layout.height = h;

  if (opts.terrain) {
    // Exactly what the board paints under itself: soil, drift, the feathered clearing, the
    // chequer, and the scenery baked around the playfield — or the region's own picture in
    // place of all of it, which is what the real board does when one has landed.
    drawTerrain(ctx, layout, [], { ground: opts.art });
  } else if (opts.ground) {
    // The same two coats the board itself gets: soil everywhere, then the cleared patch
    // lit over it with a feathered edge, so the playfield has no hard border.
    const bw = ts * state.size;
    const cx = layout.ox + bw / 2, cy = layout.oy + bw / 2;
    ctx.fillStyle = MAP.groundDark;
    ctx.fillRect(0, 0, w, h);
    const clear = ctx.createRadialGradient(cx, cy, bw * 0.30, cx, cy, bw * 0.82);
    clear.addColorStop(0, MAP.clearing);
    clear.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = clear;
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.fillStyle = MAP.clearing;
    ctx.fillRect(0, 0, w, h);
  }

  const scene: Scene = {
    ctx,
    layout,
    state,
    reveal: new RevealTracker(),
    looks: {
      you: opts.looks?.you ?? basicLook(state.species.you),
      ai: opts.looks?.ai ?? basicLook(state.species.ai),
    },
    hideCounts: opts.hideCounts ?? false,
    flood: null,
    selection: opts.selection ?? null,
    valid: opts.valid ?? [],
    tip: opts.tip ?? null,
    current: state.current,
    painted: groundPainted(opts.art),
  };

  // The same two passes the live board uses: every under-band first, then every face, so a
  // colony reads as one slab rather than a grid of separately-shadowed squares.
  drawLeafWalls(scene);
  drawTileBevels(scene);
  for (const row of state.grid) for (const t of row) drawTile(scene, t);
  drawFillets(scene);
  drawSurge(scene);
  drawTrails(scene);
  drawSelection(scene);
  drawTip(scene);
  return true;
}
