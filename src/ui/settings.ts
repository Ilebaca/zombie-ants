/** Settings use labeled rows and controls, grouped in shared panels.
 * Confirmation labels and feedback stay with the controls that need them.
 */
import { groupSections } from "./groups";
import { BUILD, importProfile, isNamed } from "../platform";
import { plainName } from "../platform/online/loadout";
import type { ForcedUpdate } from "../platform/live";
import type { ProfileStore, PurchaseGateway } from "../platform";
import { el, screenEl, screenHeader, toast } from "./chrome";
import { icon } from "./icons";
import { settingsIcon } from "./settings-icons";
import { codeCopy, codeField, codePanel } from "./backupcode";

export interface SettingsOptions {
  profile: ProfileStore;
  onBack: () => void;
  /** Ask for a name. Nobody has to be asked where there is nobody to share names with. */
  onRename?: (name: string) => Promise<"ok" | "taken" | "offline">;
  onHowToPlay: () => void;
  /** Flipping a switch writes the profile AND tells the live device — see `App`. */
  onFeedbackChanged: () => void;
  /** Run the guided tour again. It is a first-run thing, so this is the only way back. */
  onReplayTutorial: () => void;
  /** Everything erased and the app sent home. Asked twice before it is called. */
  onReset: () => void;
  /**
   * DELETE THIS COLONY AND THE ACCOUNT IT BELONGS TO, which is a requirement rather than a
   * courtesy: Google Play requires an app that lets somebody create an account to offer a
   * way to delete it from INSIDE the app, and Apple says the same in 5.1.1(v).
   */
  onDelete: () => void;
  /** A code was taken. Everything on screen is about a different colony now. */
  onRestored: () => void;
  /** Leave this colony for the sign-in screen. It destroys nothing. */
  onSignOut: () => void;
  /** Opens the screen about where the save lives and what can take it away. */
  onKeepSafe: () => void;
  /** Get the newest version now. Resolves with what came of it. */
  onUpdate: () => Promise<ForcedUpdate>;
  /** Where purchases are asked for again. */
  purchases: PurchaseGateway;
  /** The sign-in code supplied by existing account routes. */
  playerCode: string;
}

export function buildSettings(opts: SettingsOptions): HTMLElement {
  const root = screenEl("settings");
  screenHeader(root, { title: "Settings", onBack: opts.onBack });

  const body = el("div", "screenbody sb-top");
  const scroll = el("div", "setwrap");

  scroll.append(
    el("div", "secthead", "Your colony"),
    nameRow(opts, root),
    goRow({
      mark: "friends",
      title: "Sign out",
      id: "setSignOut",
      onGo: opts.onSignOut,
    }),

    // NO "THE NEXT MATCH" SECTION. It held one row — "Enemy AI", reading "Automatic" and
    // refusing the tap (`onPick` was undefined whenever `adaptive`) — and the row is gone,
    // asked for directly: the opponent is chosen by the game, so there is nothing on this
    // screen to set. A value a player cannot change is a label, and a label for something
    // they were never deciding is one more row between them and the rows that do work.
    //
    // THE HEADING WENT WITH IT rather than being left over a gap, which is the same
    // decision the BOARD row got when there stopped being a board to choose
    // (engine/config.ts): a section naming something the screen no longer offers is a
    // screen lying about itself — the rule the dead Sound and Vibration switches were
    // taken out on, before there was audio behind them.

    el("div", "secthead", "Sound & feel"),
    switchRow({
      mark: "spark",
      title: "Sound",
      id: "setSound",
      on: opts.profile.get().sound,
      onFlip: (on) => {
        opts.profile.update((p) => { p.sound = on; });
        opts.onFeedbackChanged();
      },
    }),
    switchRow({
      mark: "music",
      title: "Music",
      id: "setMusic",
      on: opts.profile.get().music,
      onFlip: (on) => {
        opts.profile.update((p) => { p.music = on; });
        opts.onFeedbackChanged();
      },
    }),
    switchRow({
      mark: "attack",
      title: "Vibration",
      id: "setHaptics",
      on: opts.profile.get().haptics,
      onFlip: (on) => {
        opts.profile.update((p) => { p.haptics = on; });
        opts.onFeedbackChanged();
      },
    }),

    el("div", "secthead", "Learning the game"),
    goRow({
      mark: "book",
      title: "How to play",
      id: "setRules",
      onGo: opts.onHowToPlay,
    }),
    goRow({
      mark: "flag",
      title: "Replay the tutorial",
      id: "setTutorial",
      onGo: opts.onReplayTutorial,
    }),

    el("div", "secthead", "Your save"),
    // FIRST in the section, above the code itself: taking a code is the thing you do
    // AFTER understanding that the save is on one phone, and a player who has not
    // understood that reads a "backup code" row as a feature for somebody else.
    goRow({
      mark: "granary",
      title: "Where your progress lives",
      id: "setKeepSafe",
      onGo: opts.onKeepSafe,
    }),
    backupRow(opts.profile, root),
    restoreRow(opts.profile, root, opts.onRestored),
    purchasesRow(opts, root),

    el("div", "secthead", "Game version"),
    updateRow(opts.onUpdate, root),

    el("div", "secthead", "Start over"),
    resetRow(opts.onReset),
    deleteRow(opts.onDelete),
  );

  scroll.appendChild(buildFoot());
  body.appendChild(scroll);
  root.appendChild(body);
  groupSections(root);
  return root;
}

/* ------------------------------------------------------------------- THE ROWS */

interface RowParts {
  mark: string;
  title: string;
  id: string;
}

/** The shell every row shares: a mark and a name, then whatever acts. */
function shell(parts: RowParts, tag: "div" | "button"): HTMLElement {
  const row = el(tag, `setrow2 ${tag === "button" ? "setrow-go" : ""}`.trim());
  row.id = parts.id;
  const slot = el("span", "setrow-i");
  const artwork = settingsIcon(parts.id);
  if (artwork) slot.classList.add("setrow-i-art");
  slot.appendChild(artwork ?? icon(parts.mark, 18));
  const mid = el("span", "setrow-mid");
  mid.appendChild(el("span", "setrow-t", parts.title));
  row.append(slot, mid);
  return row;
}

/* NO `valueRow` HERE ANY MORE. It built the one kind of row this screen no longer has —
   a setting whose VALUE is the button — and Enemy AI was its last caller; the board row
   went before it. A builder with nothing calling it is an invitation to ship another row
   nobody needs, and its last job was drawing a disabled button over a word the player was
   not choosing. `.setval` is untouched: it is also the switch, Show, Paste and all three
   destructive buttons, so it was never this helper's class. */

/** A setting that opens something else. The whole row takes the tap. */
function goRow(parts: RowParts & { onGo: () => void }): HTMLElement {
  const row = shell(parts, "button") as HTMLButtonElement;
  row.type = "button";
  row.appendChild(icon("next", 14));
  row.onclick = parts.onGo;
  return row;
}

/**
 * A switch.
 *
 * These two were disabled buttons reading "On" over nothing for months, and were taken off
 * this screen for exactly that reason — a switch for something that does not exist is a
 * screen lying about itself. There is a device behind them now (platform/feedback.ts).
 *
 * It reports its own state in a word rather than as a bare toggle: "On" and "Off" survive a
 * screenshot, a description and a player who has never seen this control before.
 */
function switchRow(
  parts: RowParts & { on: boolean; onFlip: (on: boolean) => void },
): HTMLElement {
  const row = shell(parts, "div");
  const btn = el("button", "setval setswitch" + (parts.on ? " on" : ""), parts.on ? "On" : "Off");
  btn.id = parts.id;
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(parts.on));
  row.id = `${parts.id}Row`;
  let on = parts.on;
  btn.onclick = () => {
    on = !on;
    btn.textContent = on ? "On" : "Off";
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-checked", String(on));
    parts.onFlip(on);
  };
  row.appendChild(btn);
  return row;
}

const UPDATE_SAID: Record<Exclude<ForcedUpdate, "going">, string> = {
  newest: "You have the newest version",
  soon: "The new version is almost here. Try again in a minute",
  offline: "No connection",
};

/** Asks for the newest version outright, for a player who will not wait to be offered it. */
function updateRow(onUpdate: () => Promise<ForcedUpdate>, root: HTMLElement): HTMLElement {
  const row = shell({ mark: "arrow-up", title: "Update the game", id: "setUpdateRow" }, "div");
  const btn = el("button", "setval", "Update") as HTMLButtonElement;
  btn.id = "setUpdate";
  btn.onclick = async (): Promise<void> => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = "Checking…";
    const came = await onUpdate();
    btn.disabled = false;
    btn.textContent = "Update";
    if (came !== "going") toast(root, UPDATE_SAID[came], came === "newest" ? "good" : "bad");
  };
  row.appendChild(btn);
  return row;
}

/**
 * PUT BACK WHAT WAS ALREADY BOUGHT. Apple requires a way to in any app that sells something kept for
 * good (3.1.1), and does not mind where it is. It was in the Shop and was asked out of it.
 */
function purchasesRow({ profile, purchases }: SettingsOptions, root: HTMLElement): HTMLElement {
  const row = shell({ mark: "shop", title: "Restore purchases", id: "setPurchasesRow" }, "div");
  const btn = el("button", "setval", "Restore") as HTMLButtonElement;
  btn.id = "setPurchases";
  btn.onclick = async (): Promise<void> => {
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const { ok, grant, note } = await purchases.restore();
      if (ok && grant) profile.applyGrant(grant);
      // Finding nothing is the commonest answer, and what was used up is never found.
      toast(root, ok && grant ? "Your purchases are back" : note ?? "Nothing to restore", ok && grant ? "good" : "warn");
    } catch { toast(root, "The store could not be reached", "bad"); }
    btn.disabled = false;
  };
  row.appendChild(btn);
  return row;
}

/**
 * The one row that cannot be undone, so it asks twice.
 *
 * A confirm dialog would be a second overlay for one button; the row asks for the same
 * tap again instead, with confirmation text on the button.
 */
function resetRow(onReset: () => void): HTMLElement {
  const row = shell({
    mark: "trash",
    title: "Reset everything",
    id: "setReset",
  }, "div");

  row.classList.add("setrow-danger");
  const btn = el("button", "setval setdanger", "Reset");
  btn.id = "setReset";
  row.id = "setResetRow";
  let armed = false;
  btn.onclick = (): void => {
    if (!armed) {
      armed = true;
      btn.textContent = "Tap to confirm";
      btn.classList.add("armed");
      return;
    }
    onReset();
  };
  row.appendChild(btn);
  return row;
}

/**
 * DELETING THE COLONY, which is not the same control as resetting it.
 *
 * Reset starts this colony over and leaves it on the device, signed in. This ENDS it: the
 * save is erased and the account goes off the picker, so the device is back to how it was
 * before the colony existed. Both stores require the second one specifically — Google Play
 * asks for in-app account deletion from any app that lets somebody create an account, and
 * Apple 5.1.1(v) says the same.
 *
 * Deletion asks twice on its own button, exactly as Reset does.
 */
function deleteRow(onDelete: () => void): HTMLElement {
  const row = shell({
    mark: "trash",
    title: "Delete this colony",
    id: "setDelete",
  }, "div");

  row.classList.add("setrow-danger");
  const btn = el("button", "setval setdanger", "Delete");
  btn.id = "setDelete";
  row.id = "setDeleteRow";
  let armed = false;
  btn.onclick = (): void => {
    if (!armed) {
      armed = true;
      btn.textContent = "Tap to confirm";
      btn.classList.add("armed");
      return;
    }
    onDelete();
  };
  row.appendChild(btn);
  return row;
}

/**
 * The colony's name, edited where it is read.
 *
 * It is written on the forest floor beside the player's nest for the whole match
 * (render/plates.ts) and heads the profile, and there has never been a way to change it.
 * Saved on blur and on Enter rather than per keystroke — a write per character is a write
 * per character, and the profile is normalised and persisted on every one.
 */
function nameRow({ profile: store, onRename }: SettingsOptions, root: HTMLElement): HTMLElement {
  const row = shell({
    mark: "crown",
    title: "Name",
    id: "setNameRow",
  }, "div");

  const field = el("input", "setname") as HTMLInputElement;
  field.id = "setName";
  field.type = "text";
  field.maxLength = 18;
  field.value = store.get().name;
  field.setAttribute("aria-label", "Colony name");

  const save = async (): Promise<void> => {
    const was = store.get().name, typed = plainName(field.value);
    // Nothing typed, or nothing new: the field goes back to what the colony is called.
    if (!field.value.trim() || typed === was) { field.value = was; return; }
    if (!isNamed(typed)) {
      field.value = was;
      toast(root, "That name cannot be used", "bad");
      return;
    }
    // A name belongs to one player, and it is the server that knows whose (server/people.ts).
    field.disabled = true;
    const answer = onRename ? await onRename(typed) : "ok";
    field.disabled = false;
    if (answer === "ok") store.update((p) => { p.name = typed; });
    field.value = store.get().name;
    if (answer === "ok") toast(root, `Name → ${field.value}`, "hive");
    else toast(root, answer === "taken" ? `${typed} is taken` : "You need to be online to change your name", "bad");
  };
  field.onblur = () => { void save(); };
  field.onkeydown = (e: KeyboardEvent): void => { if (e.key === "Enter") field.blur(); };

  row.appendChild(field);
  return row;
}

/* --------------------------------------------------------------- YOUR SAVE */

/**
 * THE BACKUP CODE.
 *
 * Everything the player has lives in `localStorage` on one device, so a new phone or a
 * cleared browser takes all of it with nothing they could have done. Until there is a
 * server to hang an account on, the honest thing is the save written out as one string
 * they can keep somewhere — a note, a message to themselves — and read back on the other
 * side (platform/backup.ts).
 *
 * It is HIDDEN until asked for. The code is a couple of thousand characters and a wall of
 * base64 sitting open in the middle of Settings reads as a fault; a row that says what it
 * is and opens on a tap reads as an offer.
 */
function backupRow(store: ProfileStore, root: HTMLElement): HTMLElement {
  const wrap = el("div", "setgroup");
  const row = shell({
    mark: "granary",
    title: "Backup code",
    id: "setBackupRow",
  }, "div");

  const btn = el("button", "setval", "Show");
  btn.id = "setBackup";
  const { panel, fill } = codePanel(store, root);
  panel.id = "setBackupPanel";
  panel.hidden = true;
  const field = codeField(panel);
  if (field) field.id = "setBackupCode";
  const copy = codeCopy(panel);
  if (copy) copy.id = "setBackupCopy";

  btn.onclick = (): void => {
    const open = panel.hidden;
    panel.hidden = !open;
    btn.textContent = open ? "Hide" : "Show";
    if (open) fill();
  };

  row.appendChild(btn);
  wrap.append(row, panel);
  return wrap;
}

/**
 * RESTORING, which is the destructive half.
 *
 * Taking a code REPLACES the save on this device — that is what it is for, and it is the
 * most damaging thing in the app after Reset — so it asks twice on the same button, the
 * way Reset does, rather than opening a second overlay for one control.
 *
 * A code that will not load says WHICH of the three things went wrong. "Invalid" tells a
 * player nothing they can act on; "the end is missing" tells them to copy it again.
 */
function restoreRow(store: ProfileStore, root: HTMLElement, onRestored: () => void): HTMLElement {
  const wrap = el("div", "setgroup");
  const row = shell({
    mark: "brood",
    title: "Restore a colony",
    id: "setRestoreRow",
  }, "div");

  const btn = el("button", "setval", "Paste");
  btn.id = "setRestore";
  const panel = el("div", "setpanel");
  panel.id = "setRestorePanel";
  panel.hidden = true;

  const field = el("textarea", "setcode") as HTMLTextAreaElement;
  field.id = "setRestoreCode";
  field.placeholder = "ZA1...";
  field.setAttribute("aria-label", "Backup code to restore");

  const go = el("button", "setval setdanger setwide", "Restore") as HTMLButtonElement;
  go.id = "setRestoreGo";
  let armed = false;
  const disarm = (): void => {
    armed = false;
    go.textContent = "Restore";
    go.classList.remove("armed");
  };
  field.oninput = disarm;

  go.onclick = (): void => {
    const read = importProfile(field.value);
    if (!read.ok) {
      disarm();
      toast(root, whyNot(read.why), "bad");
      return;
    }
    if (!armed) {
      armed = true;
      go.textContent = "Tap to replace this save";
      go.classList.add("armed");
      return;
    }
    store.restore(read.profile);
    onRestored();
  };

  panel.append(field, go);
  btn.onclick = (): void => {
    const open = panel.hidden;
    panel.hidden = !open;
    btn.textContent = open ? "Hide" : "Paste";
    if (!open) disarm();
  };

  row.appendChild(btn);
  wrap.append(row, panel);
  return wrap;
}

/** Say what is actually wrong with the code, not that it is "invalid". */
function whyNot(why: "not-a-code" | "damaged" | "unreadable"): string {
  if (why === "not-a-code") return "That is not a backup code";
  if (why === "damaged") return "That code is incomplete — copy all of it";
  return "That code could not be read";
}

/** The build, at the foot of the screen where a version belongs. */
function buildFoot(): HTMLElement {
  const foot = el("div", "setfoot");
  foot.append(
    el("div", "setfoot-n", "Zombie Ants"),
    el("div", "setfoot-b", `Build ${BUILD}`),
  );
  foot.id = "setBuild";
  return foot;
}
