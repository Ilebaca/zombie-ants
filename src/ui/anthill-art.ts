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
import granary from "./anthill-art/granary.webp";
import broodRoom from "./room-art/brood.webp";
import casteRoom from "./room-art/soldier-caste.webp";
import cultivateRoom from "./room-art/cultivation.webp";
import glandRoom from "./room-art/gland.webp";
import granaryRoom from "./room-art/granary.webp";
import royalRoom from "./room-art/royal.webp";

/** Everything dug on this screen: the five chambers, and the granary, which is not one of them. */
export type RoomId = ChamberId | "granary";

/** The small picture beside a room's name. */
export const chamberArt: Record<RoomId, string> = {
  royal, brood, soldierCaste, gland, cultivate, granary,
};

/** The painting in the popup that says what the room does: every pixel of what was supplied. */
export const roomArt: Record<RoomId, string> = {
  royal: royalRoom, brood: broodRoom, soldierCaste: casteRoom, gland: glandRoom, cultivate: cultivateRoom,
  granary: granaryRoom,
};
