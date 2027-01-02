/**
 * A SCREEN CHANGES ONLY WHERE SOMETHING ON IT CHANGED.
 *
 * Every screen is drawn by one function that says what the whole of it looks like now, which is
 * the right shape: nothing can be forgotten. What was wrong is what came of it. The screen on show
 * was thrown away and the new one put in its place, so one tap took every picture down and loaded
 * it again, started every animation from its beginning, and let go of the scroll and the button
 * under the finger. It was reported as "it feels like it loads a new screen", and it did.
 *
 * So what is drawn is laid over what is there. A node that is still wanted STAYS, and is given only
 * what is different about it: a class, a figure, what a press of it does. Nothing else is touched.
 *
 * WHAT A SCREEN DID NOT DRAW IS NOT ITS TO TAKE AWAY. Every node remembers what the last drawing
 * put on it, and only the difference between that and this one is applied. A popup hung on the
 * screen, or a class that is running an animation, is somebody else's, and stays.
 */

/** What the last drawing of a node put there. */
interface Drawn { attrs: Map<string, string>; kids: ChildNode[] }
const drawn = new WeakMap<Node, Drawn>();

/** The node on the screen, by the one that was drawn to replace it and was not needed. */
const stands = new WeakMap<Node, Node>();

/** What a node had in it, while it is saying something else for a moment (chrome.ts, `answer`). */
const held = new WeakMap<Node, readonly ChildNode[]>();

/** Parts that draw themselves, and how. */
const draws = new WeakMap<Element, () => void>();

/** What a press does, and everything like it: the only behaviour a node may be given. */
const HANDLERS = [
  "onclick", "onkeydown", "onkeyup", "oninput", "onchange", "onsubmit", "onfocus", "onblur",
  "onpointerdown", "onpointerup", "onpointercancel", "onpointerleave", "oncontextmenu",
] as const;

/**
 * The node that is really on the screen for one a handler is holding. A handler drawn the second
 * time holds the nodes of that drawing, and where the old one stayed, those are not on the screen.
 */
export function live<T extends Node>(node: T): T {
  let at: Node = node;
  for (let on = stands.get(at); on; on = stands.get(at)) at = on;
  return at as T;
}

/** Say how a part draws itself, and draw it. */
export function drawWith(root: Element, draw: () => void): void {
  draws.set(root, draw);
  draw();
}

/** Draw a part again where it stands. False for one that never said how. */
export function drawAgain(root: Element | null | undefined): boolean {
  const draw = root && draws.get(root);
  draw?.();
  return !!draw;
}

/** Let a node say something else for a moment. What it is drawn with meanwhile is for afterwards. */
export function hold(node: Element, said: string): void {
  if (!held.has(node)) held.set(node, Array.from(node.childNodes));
  node.replaceChildren(said);
}

/** And back to what it is, unless it has been given something else again by then. */
export function release(node: Element, said: string): void {
  const own = held.get(node);
  held.delete(node);
  if (own && node.textContent === said) node.replaceChildren(...own);
}

/** What the drawing under way has put in and taken out. */
let moves: { came: Node[]; gone: Node[] } = { came: [], gone: [] };

/** Draw a screen: `build` fills a page that is not on show, and only what is new about it is. */
export function redraw<T extends HTMLElement>(root: T, build: (page: T) => void): void {
  const page = root.cloneNode(false) as T;
  // What the screen was made with is its own; what this drawing adds to it is the drawing's.
  const own = attrsOf(page);
  build(page);
  stands.set(page, root);
  if (!drawn.has(root)) drawn.set(root, { attrs: own, kids: [] });
  // A part inside this one may draw itself on the way, and has moves of its own.
  const outer = moves;
  moves = { came: [], gone: [] };
  lay(root, page, false);
  keepPictures();
  moves = outer;
}

/**
 * A picture is never loaded twice. Where a block had to be a new one (a tile that stops being a
 * button once it is claimed), the picture that was in the old one goes into it, still on show.
 */
function keepPictures(): void {
  const inside = (nodes: readonly Node[]): HTMLImageElement[] => nodes.flatMap((node) => !(node instanceof Element) ? []
    : node instanceof HTMLImageElement ? [node] : Array.from(node.querySelectorAll("img")));
  const spare = inside(moves.gone);
  for (const now of spare.length ? inside(moves.came) : []) {
    const at = spare.findIndex((one) => one.src === now.src), parent = now.parentNode;
    const was = at < 0 ? undefined : spare.splice(at, 1)[0];
    if (!was || !parent) continue;
    lay(was, now);
    parent.replaceChild(was, now);
    const of = drawn.get(parent);
    if (of) of.kids = of.kids.map((kid) => kid === now ? was : kid);
  }
}

const attrsOf = (node: Element): Map<string, string> =>
  new Map(Array.from(node.attributes, (a) => [a.name, a.value]));

/** Remember a drawing that went in whole. */
function keep(node: Node): void {
  if (drawn.has(node)) return;
  const kids = Array.from(node.childNodes);
  drawn.set(node, { attrs: node instanceof Element ? attrsOf(node) : new Map(), kids });
  kids.forEach(keep);
}

/** Every name a screen gives a block so that it can be found again. */
const KEYS = [
  "key", "ant", "chamber", "quest", "slot", "purse", "product", "person", "av", "uid", "fuse", "tier",
  "kind", "tab", "post", "message", "account", "section", "stat", "loadout",
];

/** What tells one child from the one beside it. */
function nameOf(node: Node): string {
  if (!(node instanceof Element)) return node.nodeName;
  const data = (node as HTMLElement).dataset ?? {};
  const key = node.id || KEYS.map((one) => data[one]).find(Boolean) || "";
  return `${node.nodeName} ${(node.getAttribute("class") ?? "").split(" ")[0]} ${key}`;
}

/** Whether `old` can be made into `next` without anybody seeing it done. */
function becomes(old: Node, next: Node): boolean {
  // What is painted on a canvas cannot be compared, and a new one is painted already.
  if (old instanceof HTMLCanvasElement) return false;
  // Two parts that draw themselves are the same part, or they are not.
  if (old instanceof Element && next instanceof Element && draws.has(old) !== draws.has(next)) return false;
  return nameOf(old) === nameOf(next);
}

function lay(old: Node, next: Node, handlers = true): void {
  stands.set(next, old);
  if (!(old instanceof Element) || !(next instanceof Element)) {
    if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue;
    return;
  }
  keep(old);
  const was = drawn.get(old) as Drawn;
  const attrs = attrsOf(next);
  for (const name of new Set([...was.attrs.keys(), ...attrs.keys()])) {
    const a = was.attrs.get(name), b = attrs.get(name);
    if (a === b) continue;
    if (name === "class") dress(old, a, b);
    else if (name === "style") restyle(old as HTMLElement, a, next as HTMLElement);
    else if (b === undefined) old.removeAttribute(name);
    else old.setAttribute(name, b);
  }
  // The screen itself keeps its own: a drawing is of what is in it.
  if (handlers) for (const on of HANDLERS) {
    const now = (next as HTMLElement)[on];
    if ((old as HTMLElement)[on] !== now) (old as unknown as Record<string, unknown>)[on] = now;
  }

  if (held.has(old)) {
    const kids = Array.from(next.childNodes);
    kids.forEach(keep);
    held.set(old, kids);
    drawn.set(old, { attrs, kids });
    return;
  }
  // Somebody put something else in the place of all of it: that is what there is now.
  if (was.kids.length && was.kids.every((kid) => kid.parentNode !== old)) was.kids = Array.from(old.childNodes);

  const spare = was.kids.filter((kid) => kid.parentNode === old);
  const kids = Array.from(next.childNodes).map((kid): ChildNode => {
    const at = spare.findIndex((one) => becomes(one, kid));
    const stays = at < 0 ? undefined : spare.splice(at, 1)[0];
    if (!stays) { keep(kid); moves.came.push(kid); return kid; }
    // A part that draws itself does so where it stands, and keeps what it was in the middle of.
    if (stays instanceof Element && draws.has(stays)) { stands.set(kid, stays); drawAgain(stays); } else lay(stays, kid);
    return stays;
  });
  for (const gone of spare) { gone.remove(); moves.gone.push(gone); }
  place(old, was.kids, kids);
  drawn.set(old, { attrs, kids });
}

/** The children in their order, moving none that already stands in its place. */
function place(parent: Node, before: readonly ChildNode[], kids: readonly ChildNode[]): void {
  const ours = new Set<Node>([...before, ...kids]);
  let at: ChildNode | null = null;
  for (const kid of kids) {
    let next: ChildNode | null = at ? at.nextSibling : parent.firstChild;
    // Past whatever somebody else has hung here.
    while (next && !ours.has(next)) next = next.nextSibling;
    if (next !== kid) parent.insertBefore(kid, at ? at.nextSibling : parent.firstChild);
    at = kid;
  }
}

const words = (value: string | undefined): string[] => (value ?? "").split(/\s+/).filter(Boolean);

function dress(node: Element, was: string | undefined, now: string | undefined): void {
  const next = words(now);
  node.classList.remove(...words(was).filter((one) => !next.includes(one)));
  node.classList.add(...next);
}

function restyle(node: HTMLElement, was: string | undefined, next: HTMLElement): void {
  const old = document.createElement("i");
  old.style.cssText = was ?? "";
  for (const name of Array.from(old.style)) if (!next.style.getPropertyValue(name)) node.style.removeProperty(name);
  for (const name of Array.from(next.style)) {
    const value = next.style.getPropertyValue(name);
    if (old.style.getPropertyValue(name) !== value) node.style.setProperty(name, value, next.style.getPropertyPriority(name));
  }
}
