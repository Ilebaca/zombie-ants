/**
 * THE MATCH ROOM: two friends, one screen, and a match when both are ready.
 *
 * Both of them see the same thing: the two seats facing each other, the score between them, and
 * under that their own ant and formation to change until they press Ready. The room is still
 * there after the match, so playing again is one press each. The server holds it
 * (`Party` in platform/online/wire.ts) and this draws whatever it last said.
 */
import { SPECIES, START_SHAPES } from "../engine";
import type { ShapeId, SpeciesId } from "../engine";
import { SPECIES_ORDER, chapterOf, faceOf } from "../platform";
import { groundReady, setFactionColor } from "../render";
import type { Online, Party, Person, ProfileStore } from "../platform";
import { avatarFace, el, screenEl, screenHeader } from "./chrome";
import { redraw } from "./patch";
import { cutCoverFor } from "./covers";
import { scoreline } from "./friends";
import { groundFor } from "./regions";
import { arrow, drawFormation, shapeName } from "./setup";
import type { Choices } from "./setup";
import "./room.css";

export interface RoomOptions {
  online: Online;
  profile: ProfileStore;
  /** The same ant and formation the rest of the game is played with, written in place. */
  choices: Choices;
  /** Who this is with, before the server has said. */
  friend: Person;
  /** Tell the server what is being brought, and whether that is final. */
  onBring: (ready: boolean) => void;
  /** Ask them again, after a no. */
  onInvite: () => void;
  onBack: () => void;
  /** There is no room: it never opened, or whoever opened it has gone. */
  onClosed: () => void;
}

/** How long the server has to open one. */
const OPENING_MS = 4000;
const SHAPES = Object.keys(START_SHAPES) as ShapeId[];

export function buildRoom(o: RoomOptions): HTMLElement {
  const root = screenEl("room");
  const { online, profile, choices } = o;
  const mine = SPECIES_ORDER.filter((id) => profile.isUnlocked(id));
  if (!mine.includes(choices.species)) choices.species = mine[0] ?? choices.species;

  const top = el("div", "rm-top"), body = el("div", "screenbody sb-top rm-body"), foot = el("div", "rm-foot");
  screenHeader(top, { title: "Match room", onBack: o.onBack });
  root.append(top, body, foot);

  const seat = (who: Person, species: SpeciesId, power: number, ready: boolean, state: string): HTMLElement => {
    const box = el("div", "rm-seat" + (ready ? " ready" : ""));
    const name = el("div", "rm-who");
    name.append(avatarFace(faceOf(who.avatar), 64, "rm-face"), el("b", undefined, who.name));
    const art = el("div", "rm-ant"), cover = cutCoverFor(species);
    if (cover) {
      const img = el("img");
      img.src = cover; img.alt = ""; img.decoding = "sync";
      art.appendChild(img);
    }
    box.append(name, art, el("div", "rm-species", SPECIES[species].name));
    box.append(el("div", "rm-power", power ? `Power ${power.toLocaleString("en-US")}` : ""),
      el("div", "rm-state", state));
    return box;
  };

  const picker = (id: string, what: string, name: string, picture: HTMLElement, at: number, of: number, step: (by: number) => void, locked: boolean): HTMLElement => {
    const row = el("div", "rm-pick");
    row.id = id;
    const prev = arrow("back", `Previous ${what.toLowerCase()}`), next = arrow("next", `Next ${what.toLowerCase()}`);
    prev.disabled = locked || at <= 0;
    next.disabled = locked || at >= of - 1;
    prev.onclick = () => step(-1);
    next.onclick = () => step(1);
    const mid = el("div", "rm-picked"), words = el("div");
    words.append(el("span", undefined, what), el("b", undefined, name));
    mid.append(picture, words);
    row.append(prev, mid, next);
    return row;
  };

  const render = (): void => {
    const { party } = online;
    const friend = party?.friend ?? { ...o.friend, power: 0, level: 0, ready: false };
    const here = party?.guest === "here", ready = !!party?.ready;

    const me = profile.get(), rival = online.circle.friends.find((f) => f.id === friend.id);
    const seats = el("div", "rm-seats");
    seats.append(
      seat({ id: "me", name: me.name, colony: me.colony, species: choices.species, avatar: me.avatar },
        choices.species, profile.powerFor(choices.species).total, ready, ready ? "Ready" : "Choosing"),
      el("div", "rm-vs", "VS"),
      seat(friend, friend.species, friend.power, here && friend.ready, stateOf(party)),
    );
    if (!here) seats.lastElementChild?.classList.add("away");
    const score = el("div", "rm-score", rival && scoreline(rival) ? `You ${scoreline(rival)} ${friend.name}` : "Your first match together");

    // Changing your mind is changing what you bring, so it is only for somebody not ready yet.
    const change = (to: () => void) => (): void => { to(); o.onBring(false); render(); };
    const species = mine.indexOf(choices.species), shape = Math.max(0, SHAPES.indexOf(choices.shape));
    const board = el("canvas", "rm-board");
    const ground = groundFor(chapterOf(me.colony)), { shape: picked, species: fielded } = choices;
    const paint = (): void => drawFormation(board, picked, fielded, ground);
    // The troops in it are the colour of the ant that was picked, as they will be on the board.
    setFactionColor("you", fielded, profile.lookFor(fielded));
    paint();
    // The ground is a picture that may land a beat later.
    void groundReady(ground).then(() => { if (board.isConnected) paint(); });
    const ant = el("img", "rm-board"), cover = cutCoverFor(choices.species);
    if (cover) ant.src = cover;
    ant.alt = "";
    redraw(body, (page) => page.append(seats, score,
      picker("rmAnt", "Your ant", SPECIES[choices.species].name, ant, species, mine.length,
        (by) => change(() => { choices.species = mine[species + by] ?? choices.species; })(), ready),
      picker("rmShape", "Formation", shapeName(choices.shape), board, shape, SHAPES.length,
        (by) => change(() => { choices.shape = SHAPES[shape + by] ?? choices.shape; })(), ready)));

    redraw(foot, (page) => page.append(el("p", "rm-says", party && !online.up ? "No connection. Trying again…" : line(party, friend.name, ready)), action(party, ready)));
  };

  const action = (party: Party | null, ready: boolean): HTMLElement => {
    const go = el("button", "cta");
    go.id = "roomGo";
    if (party?.host && (party.guest === "declined" || party.guest === "left")) {
      go.textContent = "Invite again";
      go.onclick = o.onInvite;
    } else {
      go.textContent = ready ? "Not ready" : "Ready";
      go.classList.toggle("off", ready);
      go.disabled = party?.guest !== "here" || !online.up;
      go.onclick = () => o.onBring(!ready);
    }
    return go;
  };

  // The server's word for it, until the page is taken down.
  let was = online.party;
  const drop = online.subscribe(() => {
    // Left, or gone to play: coming back builds it again.
    if (!root.isConnected || root.classList.contains("hidden")) { drop(); return; }
    if (was && !online.party) { drop(); o.onClosed(); return; }
    was = online.party;
    render();
  });
  if (!was) setTimeout(() => { if (root.isConnected && !root.classList.contains("hidden") && !online.party) { drop(); o.onClosed(); } }, OPENING_MS);
  render();
  return root;
}

const stateOf = (party: Party | null): string => {
  if (!party) return "Opening";
  switch (party.guest) {
    case "invited": return "Invited";
    case "declined": return "Not now";
    case "left": return "Away";
    case "here": return party.friend.ready ? "Ready" : "Choosing";
  }
};

function line(party: Party | null, name: string, ready: boolean): string {
  if (!party) return "Opening the room…";
  switch (party.guest) {
    case "invited": return `${name} can see your invitation. It starts when you are both ready.`;
    case "declined": return `${name} can't play right now.`;
    case "left": return `${name} is not in the room.`;
    case "here": return ready ? `Waiting for ${name}…` : party.friend.ready ? `${name} is ready. Are you?` : "The match starts when you are both ready.";
  }
}
