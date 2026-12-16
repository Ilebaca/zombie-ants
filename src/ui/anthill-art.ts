/**
 * Original supplied Anthill artwork, encoded as WebP without changing its design.
 *
 * THE COVER IS GONE — "we dont need that background image anymore". The screen draws the
 * soil itself now, layer by layer, and a 74KB painting of soil above a column of real
 * ones was the screen saying the same thing twice. The FILE went with the export, because
 * art that nothing imports is still precached, downloaded and never seen (§ the folder
 * IS the table).
 */
import type { ChamberId } from "../platform";
import brood from "./anthill-art/brood.webp";
import soldierCaste from "./anthill-art/soldier-caste.webp";
import cultivate from "./anthill-art/cultivation.webp";
import gland from "./anthill-art/gland.webp";
import royal from "./anthill-art/royal.webp";

export const chamberArt: Record<ChamberId, string> = {
  royal, brood, soldierCaste, gland, cultivate,
};
