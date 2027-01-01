/**
 * THE PLAYER'S OWN PICTURE, ONE FILE PER AVATAR.
 *
 * An avatar is the one thing in this game a player collects that says nothing about the
 * COLONY — it is the face beside their name on the top bar, on the profile, and one day
 * across the board from somebody else. The skins answer "what does my colony look like";
 * this answers "who am I", which is a different question and is why it is not a look.
 *
 * THE FOLDER IS THE TABLE, the seventh time in this app: `src/ui/avatars/av43.webp` IS
 * avatar `av43`, the glob resolves at BUILD time, and dropping a file in with the right
 * name is the whole of adding one. A file whose name is not in the catalogue
 * (`platform/avatars.ts`) is IGNORED rather than guessed at, and an id in the catalogue
 * with no file keeps the drawn head — the same null fallback the chrome marks and the
 * colony cards already follow, which is what lets the art and the table land apart.
 *
 * AND THE ART IS HERE WHILE THE TABLE IS IN `platform/`, which is the split every
 * collectable in this app already has. Which avatar is free, which chapter of the road
 * pays which, and how rare one is in the hatch are PROGRESSION decisions that will be
 * retuned; where the picture lives is not. `platform/` holds ids and never a url, so it
 * never has to know this folder exists.
 */

import type { LeagueId, RankFace } from "../platform";

const PAINTED: Record<string, string> = (() => {
  const found: Record<string, string> = {};
  const files = import.meta.glob<string>("./avatars/*.webp", {
    eager: true, query: "?url", import: "default",
  });
  for (const [path, url] of Object.entries(files)) {
    const id = /\/(av\d+)\.webp$/.exec(path)?.[1];
    if (id) found[id] = url;
  }
  return found;
})();

const MASK = import.meta.glob<string>("./ranked-art/*-1.webp", { eager: true, query: "?url", import: "default" });
/** What a season's mask hangs on, a league each. */
const GROUND: Readonly<Record<LeagueId, string>> = {
  bronze: "#3a2418", silver: "#39424f", gold: "#4a3206", emerald: "#0b3d27", sapphire: "#0e2a66",
  crimson: "#3d0a14", eternal: "#2b1350", mycelium: "#3f0f45", divine: "#4b6fae",
};

/** A season's mask as a face: the league's, on its colour, with the number of the season in the corner. */
export function rankPortrait(canvas: HTMLCanvasElement, { season, league }: RankFace): void {
  const g = canvas.getContext("2d"), url = MASK[`./ranked-art/${league}-1.webp`];
  if (!g || !url) return;                     // jsdom, or a context the browser refused
  const w = canvas.width, mask = new Image(), ground = (): void => { g.fillStyle = GROUND[league]; g.fillRect(0, 0, w, w); };
  ground();
  mask.onload = () => {
    ground();
    g.drawImage(mask, w * 0.05, w * 0.02, w * 0.9, w * 0.9);
    g.beginPath();
    g.arc(w * 0.81, w * 0.81, w * 0.165, 0, Math.PI * 2);
    g.fillStyle = "#000";
    g.fill();
    g.fillStyle = "#ffd91a";
    g.font = `400 ${w * (season > 9 ? 0.19 : 0.24)}px Poetsen, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(season), w * 0.81, w * 0.825);
  };
  mask.src = url;
}

/** How many avatars have art. Nothing but a test reads this. */
export const avatarsPainted = (): number => Object.keys(PAINTED).length;

/** This avatar's picture, or null when there is no file for it. */
export const avatarArt = (id: string): string | null => PAINTED[id] ?? null;
