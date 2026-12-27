/** People for the server to serve: a phone that keeps its own board and plays anything legal. */
import { applyMove, boardKey, openingBoard, rulesId, seeded } from "../../src/engine";
import type { GameState, Move, ShapeId, SpeciesId } from "../../src/engine";
import { anyMove } from "../../src/engine/__tests__/helpers";
import { defaultProfile } from "../../src/platform/profile";
import type { Profile } from "../../src/platform/profile";
import { loadoutFrom } from "../../src/platform/online/loadout";
import { WIRE_VERSION } from "../../src/platform/online/wire";
import type {
  ClientMessage, Entry, MatchStart, ServerMessage, TurnedAway,
} from "../../src/platform/online/wire";

export const profileOf = (name: string, over: Partial<Profile> = {}): Profile =>
  ({ ...defaultProfile(), name, colony: 5000, unlocked: ["fire", "leafcutter", "carpenter"], ...over });

export const entryOf = (profile: Profile, species: SpeciesId = "fire", shape: ShapeId = "wedge"): Entry =>
  ({ species, shape, loadout: loadoutFrom(profile, species) });

export const helloOf = (profile: Profile, token = `token-${profile.name}`): Extract<ClientMessage, { t: "hello" }> =>
  ({ t: "hello", wire: WIRE_VERSION, rules: rulesId(), token, species: "fire", loadout: loadoutFrom(profile, "fire"), device: "web" });

/** One end of a line. Everything the server says is kept, and its match is played along with. */
export class Phone {
  readonly heard: ServerMessage[] = [];
  match: MatchStart | null = null;
  board: GameState | null = null;
  played: Move[] = [];
  drifted = 0;
  closed: TurnedAway | null = null;

  send = (message: ServerMessage): void => {
    this.heard.push(message);
    if (message.t === "start" || message.t === "resync") {
      this.match = message.match;
      this.board = openingBoard(message.match.setup);
      this.played = [];
      for (const move of message.match.moves) this.land(move);
    }
    if (message.t === "moved") {
      this.land(message.move);
      if (boardKey(this.board!) !== message.key) this.drifted++;
    }
  };
  close = (why: TurnedAway): void => { this.closed = why; };

  private land(move: Move): void {
    const board = this.board!;
    if (!applyMove(board, board.current, move, this.match!.setup.mods).ok) this.drifted++;
    this.played.push(move);
  }

  get side(): "you" | "ai" { return this.match!.seat === 1 ? "you" : "ai"; }
  get myTurn(): boolean { return !!this.board && !this.board.over && this.board.current === this.side; }

  /** The last thing of one kind it was told. */
  last<T extends ServerMessage["t"]>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    return this.heard.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t).at(-1);
  }

  /** A whole turn, as the messages a phone would send. Nothing is landed until it is echoed. */
  turn(rand = seeded(this.played.length + 1)): ClientMessage[] {
    const move = anyMove(this.board!, rand);
    const at = this.match!.id, n = this.played.length;
    if (move.do === "end") return [{ t: "move", match: at, n, move }];
    return [{ t: "move", match: at, n, move }, { t: "move", match: at, n: n + 1, move: { do: "end" } }];
  }
}
