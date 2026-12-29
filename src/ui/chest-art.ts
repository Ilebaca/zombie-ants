/** The paintings of the five chests, which are files in chest-art/ called after their ids. */
import type { ChestId } from "../platform";
import { el } from "./chrome";

const ART = import.meta.glob<string>("./chest-art/*.webp", { eager: true, query: "?url", import: "default" });
export const chestArt = (id: ChestId): string => ART[`./chest-art/${id}.webp`] ?? "";

export function chestPicture(id: ChestId, cls: string): HTMLImageElement {
  const img = el("img", cls) as HTMLImageElement;
  img.src = chestArt(id);
  img.alt = "";
  img.draggable = false;
  return img;
}
