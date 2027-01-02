/**
 * NOTHING COMES UP WITH ITS PICTURES STILL ON THE WAY. They are all on the phone already, but one
 * that has not been opened yet takes a moment to be, and a page shown in that moment is shown with
 * holes in it that fill a beat later. So what was there stays there until the next thing is whole.
 */

/** The longest anybody is kept waiting for that, in ms. After it the page comes as it is. */
export const WAIT_MS = 250;

/** Do `then` once every picture in `page` can be drawn: at once if they all can. Returns how not to. */
export function whenDrawn(page: Element, then: () => void): () => void {
  const waiting = Array.from(page.querySelectorAll("img"))
    // Not one that is only fetched when it is scrolled to, nor where nothing can be drawn at all.
    .filter((img) => img.src && !img.complete && img.loading !== "lazy" && typeof img.decode === "function");
  if (!waiting.length) { then(); return () => {}; }
  let over = false;
  const go = (): void => { if (!over) { over = true; clearTimeout(timer); then(); } };
  const timer = setTimeout(go, WAIT_MS);
  void Promise.all(waiting.map((img) => img.decode().catch(() => {}))).then(go);
  return () => { over = true; clearTimeout(timer); };
}

/** The last few pictures that were opened ahead of time, held so that they stay open. */
const ready = new Map<string, HTMLImageElement>();
const HELD = 12;

/** Open these now: they are what the next tap is likely to show. */
export function warm(urls: readonly (string | null | undefined)[]): void {
  for (const url of urls) {
    if (!url) continue;
    const image = ready.get(url) ?? new Image();
    ready.delete(url);
    ready.set(url, image);
    if (image.src) continue;
    image.src = url;
    void image.decode?.().catch(() => { ready.delete(url); });
  }
  for (const old of [...ready.keys()].slice(0, -HELD)) ready.delete(old);
}
