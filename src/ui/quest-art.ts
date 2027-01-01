/**
 * THE PICTURE ON A DAILY CHALLENGE, by what it asks for.
 *
 * THE FOLDER IS THE TABLE, as it is for the faces and the marks: `quest-art/climb.webp` is every
 * challenge whose kind is `climb`, and the ones about an ant are that ant, `quest-art/ant-fire.webp`.
 */
import type { QuestDef } from "../platform";
import { el } from "./chrome";

const FILES = import.meta.glob<string>("./quest-art/*.webp", { eager: true, query: "?url", import: "default" });

/** Null when nothing is painted for it, and the drawn mark stands. */
export function questPicture(def: QuestDef): HTMLImageElement | null {
  const url = FILES[`./quest-art/${def.species ? `ant-${def.species}` : def.kind}.webp`];
  if (!url) return null;
  const img = el("img", "dqc-art") as HTMLImageElement;
  img.src = url;
  img.alt = "";
  img.draggable = false;
  return img;
}
