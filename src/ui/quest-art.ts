/**
 * THE PICTURE ON A DAILY CHALLENGE, by what it asks for.
 *
 * THE FOLDER IS THE TABLE, as it is for the faces and the marks: `quest-art/climb.webp` is every
 * challenge whose kind is `climb`. The ones about an ant are that ant: `quest-art/playAs-fire.webp`
 * or `winAs-fire.webp` if there is one, and its own icon until there is.
 */
import type { QuestDef } from "../platform";
import { antPortrait, el } from "./chrome";

const FILES = import.meta.glob<string>("./quest-art/*.webp", { eager: true, query: "?url", import: "default" });

/** Null when nothing is painted for it, and the drawn mark stands. */
export function questPicture(def: QuestDef): HTMLElement | null {
  const url = FILES[`./quest-art/${def.kind}${def.species ? `-${def.species}` : ""}.webp`];
  if (!url) return def.species ? antPortrait(def.species, 52, "dqc-art dqc-ant") : null;
  const img = el("img", "dqc-art") as HTMLImageElement;
  img.src = url;
  img.alt = "";
  img.draggable = false;
  return img;
}
