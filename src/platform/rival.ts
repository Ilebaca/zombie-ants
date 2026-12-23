/**
 * THE NAMES OF EVERYONE WHO IS NOT YOU.
 *
 * The computer opponents' names (matchmaking.ts). A person has their own.
 */

import { seeded, seedFrom } from "../engine";
import { AVATAR_IDS } from "./avatars";

/** Stable player avatar for an offline rival. A separate seed leaves their roster unchanged. */
export function rivalAvatar(identity: string): string {
  const random = seeded(seedFrom(identity) ^ 0x41c64e6d);
  return AVATAR_IDS[Math.floor(random() * AVATAR_IDS.length)] as string;
}

export const RIVAL_NAMES = [
  "Mandible", "Pheromone", "SixLegs", "Formica", "Stinger", "Myrmidon", "TunnelKing",
  "Brood", "Crawler", "AphidLord", "HiveMind", "Antenna", "Chitin", "Swarmlord", "Pincer",
  "Velvet", "Mound", "Drone", "Carapace", "Skitter",
] as const;
