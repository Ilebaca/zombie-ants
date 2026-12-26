/** Public render surface. UI code should import from here, not from the internals. */
export { BoardRenderer } from "./renderer";
export type { RendererOptions } from "./renderer";
export { ClimbView, LAND_ROWS, brief } from "./climb";
export type { Aim, ClimbViewOptions } from "./climb";
export { Layout } from "./layout";
export { actGapOf, animate, sourceOf, watchMs } from "./animate";
export {
  antGlyph, antSkinOverlay, antHead, antHeadSkin, nestArt, basicLook, looksFor,
} from "./art";
export type { Look, HillStyle, SkinStyle } from "./art";
export {
  COL, MAP, SPECIES_COL, hexA, loadColors, lookCol, mirrorPal, ownerCol, setFactionColor,
  shade, sharePalette,
} from "./palette";
export { drawSnapshot } from "./snapshot";
// A STILL has to be redrawn when the region's picture lands; the board, which redraws
// every frame, does not (§ terrain.ts). It is also what HOME calls to fetch that picture
// a screen early, so the still's first draw already has it.
export { groundReady } from "./terrain";
export type { SnapshotOptions } from "./snapshot";
