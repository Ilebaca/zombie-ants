/** One thing said in the middle of a match: a picture, a name and what it does. */
import { el } from "./chrome";
import { icon } from "./icons";
import { whenDrawn } from "./pictures";
import { traitPopupHost } from "./trait-popovers";

export interface Said {
  title: string;
  body: string;
  /** The line over the name, and the colour it is in. */
  over: string;
  colour: string;
  art: Node | null;
}

/** Up until it is put away. Returns how to do that without `onClose` being told. */
export function say(owner: HTMLElement, said: Said, onClose: () => void = () => {}): () => void {
  const layer = el("div", "trait-detail-layer says-layer"), card = el("section", "trait-detail says");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-label", said.title);
  const close = el("button", "action-button secondary trait-detail-close");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.appendChild(icon("cross", 16));
  card.appendChild(close);
  if (said.art) {
    const frame = el("div", "says-art");
    frame.appendChild(said.art);
    card.appendChild(frame);
  }
  const over = el("div", "says-over", said.over);
  over.style.setProperty("--says", said.colour);
  card.append(over, el("h2", "trait-detail-name", said.title), el("p", "trait-detail-note", said.body));
  layer.appendChild(card);

  let up = (): void => {};
  const dismiss = (): void => { up(); if (layer.isConnected) { layer.remove(); onClose(); } };
  close.onclick = dismiss;
  layer.onclick = (event) => { event.stopPropagation(); if (event.target === layer) dismiss(); };
  layer.onkeydown = (event) => { if (event.key === "Escape") { event.stopPropagation(); dismiss(); } };
  // Hardware Back closes it the way it closes every other popup.
  layer.addEventListener("dismiss-trait-popup", dismiss);
  up = whenDrawn(layer, () => {
    traitPopupHost(owner).appendChild(layer);
    close.focus({ preventScroll: true });
  });
  return () => { up(); layer.remove(); };
}
