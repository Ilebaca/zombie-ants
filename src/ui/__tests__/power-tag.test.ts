import { afterEach, expect, it, vi } from "vitest";
import { NEUTRAL_MODS, combatPower } from "../../engine";
import type { PlayerMods } from "../../engine";
import { App } from "../app";
import { buildAntarium } from "../antarium";
import { buildSpeciesPage } from "../species";
import { buildSetup } from "../setup";
import { MatchmakingScreen } from "../matchmaking";
import { powerTag, updatePowerTag } from "../power-tag";
import { MemoryStore, ProfileStore, campaignOpponent } from "../../platform";
import type { Choices } from "../setup";
import type { Opponent } from "../../platform";
HTMLCanvasElement.prototype.getContext = (() => null) as HTMLCanvasElement["getContext"];
afterEach(()=>{document.body.replaceChildren();vi.useRealTimers();});

it("updates only the number and accessible name while retaining the attached flame",()=>{
  const tag=powerTag(1234,{context:"Fire Ant"});
  expect(tag.getAttribute("aria-label")).toBe("Fire Ant: Total power 1,234");
  const flame=tag.querySelector("svg");
  updatePowerTag(tag,1450);
  expect(tag.dataset.power).toBe("1450");
  expect(tag.querySelector(".power-tag__value")?.textContent).toBe("1,450");
  expect(tag.querySelector("svg")).toBe(flame);
  expect(powerTag(1234,{compact:true}).querySelector(".power-tag__value")?.textContent).toBe("1234");
});

it("shows the same total on collection cards, selected preview, detail and setup preview",()=>{
  const s=new ProfileStore(new MemoryStore());
  s.update(p=>{p.research.fire={level:4};p.hill.brood=2;});
  const power=String(s.powerFor("fire").total);
  const collection=buildAntarium(s,{onOpenSpecies:()=>{}});
  document.body.appendChild(collection);
  collection.querySelector<HTMLElement>('[data-ant="fire"]')?.click();
  expect(collection.querySelector('[data-ant="fire"] .power-tag')?.getAttribute("data-power")).toBe(power);
  expect(collection.querySelector("#antBanner .power-tag")?.getAttribute("data-power")).toBe(power);
  const detail=buildSpeciesPage(s,{species:"fire",onBack:()=>{}});
  expect(detail.querySelector("#speciesPower")?.getAttribute("data-power")).toBe(power);
  const choices:Choices={species:"fire",map:"small",shape:"wedge"};
  const setup=buildSetup({choices,profile:s,onBack:()=>{},onBegin:()=>{}});
  setup.querySelector<HTMLButtonElement>("#setupGo")?.click();
  expect(setup.querySelector("#setupPower")?.getAttribute("data-power")).toBe(power);
  setup.querySelector<HTMLButtonElement>("#pickNext")?.click();
  expect(setup.querySelector("#setupPower")?.getAttribute("data-power")).toBe(String(s.powerFor(choices.species).total));
});

it("shows the found opponent's adjusted equipment power and retains the two-second hold",async()=>{
  vi.useFakeTimers();
  const s=new ProfileStore(new MemoryStore());
  const mine=s.fielding("fire");
  const foe:Opponent={name:"Rival",colony:2000000,species:"carpenter",human:false};
  const expected=campaignOpponent(35,foe.species,mine,5).power.total;
  const host=document.createElement("div");document.body.appendChild(host);
  const found=vi.fn();
  const screen=new MatchmakingScreen(host,{you:{name:"Player",colony:80,species:"fire",power:s.powerFor("fire").total},
    roster:[foe],search:async()=>foe,onFound:found,
    opponentPower:f=>campaignOpponent(35,f.species,mine,5).power.total});
  screen.start();await vi.advanceTimersByTimeAsync(1);
  expect(host.querySelector(".mmk-you .power-tag")?.getAttribute("data-power")).toBe(String(s.powerFor("fire").total));
  expect(host.querySelector(".mmk-found .power-tag")?.getAttribute("data-power")).toBe(String(expected));
  expect(found).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);expect(found).toHaveBeenCalledWith(foe);screen.destroy();
});

it("keeps unowned badges grey and without a live fire effect at every level", () => {
  const tag=powerTag(1200,{owned:false,level:10});
  expect(tag.classList.contains("power-tag--locked")).toBe(true);
  expect(tag.dataset.fire).toBe("false");
  expect(tag.querySelector(".power-tag__fire")).toBeNull();
});

it("keeps every owned level static and preserves the same clean outline", () => {
  const tag=powerTag(1200,{owned:true,level:0});
  const shape=tag.querySelector(".power-tag__flame-edge")?.getAttribute("d");
  for (const level of [0,1,5,10,99]) {
    updatePowerTag(tag,1500,{owned:true,level});
    expect(tag.dataset.level).toBe(String(Math.min(10,level)));
    expect(tag.dataset.fire).toBe("false");
    expect(tag.querySelector(".power-tag__fire")).toBeNull();
    expect(tag.querySelector(".power-tag__flame-edge")?.getAttribute("d")).toBe(shape);
  }
});

it("passes ownership and research level through collection, detail and selection previews", () => {
  const s=new ProfileStore(new MemoryStore());
  s.update(p=>{p.research.fire={level:7};});
  const collection=buildAntarium(s,{onOpenSpecies:()=>{}});
  collection.querySelector<HTMLElement>('[data-ant="fire"]')?.click();
  for(const tag of [collection.querySelector('[data-ant="fire"] .power-tag'),collection.querySelector('#antBanner .power-tag')]) {
    expect(tag?.getAttribute("data-level")).toBe("7");
    expect(tag?.getAttribute("data-owned")).toBe("true");
  }
  expect(collection.querySelector('[data-ant="bullet"] .power-tag')?.getAttribute("data-owned")).toBe("false");
  const detail=buildSpeciesPage(s,{species:"fire",onBack:()=>{}});
  expect(detail.querySelector("#speciesPower")?.getAttribute("data-level")).toBe("7");
  const choices:Choices={species:"fire",map:"small",shape:"wedge"};
  const setup=buildSetup({choices,profile:s,onBack:()=>{},onBegin:()=>{}});
  expect(setup.querySelector("#setupPower")?.getAttribute("data-level")).toBe("7");
});

it("uses one flat vector shape for the badge", () => {
  const tag=powerTag(1450,{owned:true,level:10});
  expect(tag.querySelector("canvas")).toBeNull();
  expect(tag.querySelector("linearGradient")).toBeNull();
  expect(tag.querySelector("radialGradient")).toBeNull();
  expect(tag.querySelectorAll("svg path")).toHaveLength(1);
});

it("plays with the power it showed while it was being looked for", () => {
  vi.useFakeTimers();
  const s=new ProfileStore(new MemoryStore());
  s.update(p=>{p.tourSeen=99;p.newsSeen=9e15;p.colony=900;p.research.fire={level:4} as never;p.hill={royal:3,brood:3} as never;});
  const host=document.createElement("div");document.body.appendChild(host);
  const app=new App(host,s) as unknown as {start():void;destroy():void;choices:{species:string};
    computer(foe:Opponent):{power:{total:number}};startMatch(foe:Opponent):void;match:{opts:{mods:Record<"you"|"ai",PlayerMods>}}};
  app.start();app.choices.species="fire";
  const foe:Opponent={name:"Rival",colony:900,species:"carpenter",human:false};
  const shown=app.computer(foe).power.total;
  expect(shown).toBeGreaterThan(combatPower("carpenter",NEUTRAL_MODS).total);
  app.startMatch(foe);
  expect(combatPower("carpenter",app.match.opts.mods.ai).total).toBe(shown);
  app.destroy();vi.useRealTimers();
});
