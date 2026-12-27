/*
 * THE RESPONSIVE AUDIT — every screen, every phone size, measured in a real browser.
 *
 * jsdom computes no layout, so nothing in `npm run check` can see a line of text running
 * out of its box or two labels landing on each other. This drives the built app in
 * headless Chromium across the phone sizes the game will actually meet and reports, per
 * screen and per size:
 *
 *   overflow-x   the page itself scrolls sideways — the one fault a player always feels
 *   out-of-frame an element sticking out past the viewport's left or right edge
 *   clipped      text wider or taller than the box drawn around it (cut off)
 *   overlap      two pieces of text sitting on top of each other
 *   tap          an interactive thing smaller than the 44px touch target
 *
 * Usage:  node tools/responsive.cjs [--sizes 320x568,390x844] [--only home,shop] [--shots]
 * It expects `npm run build` and a preview server on PORT (default 4187).
 */
const { chromium } = require("/opt/node-tools/node_modules/playwright");

const PORT = process.env.PORT ?? "4187";
const BASE = `http://localhost:${PORT}/`;

/** The sizes the game will meet, in CSS pixels, portrait. */
const SIZES = [
  [320, 568, "iPhone SE 1 / small Android"],
  [360, 640, "Android baseline"],
  [360, 780, "tall narrow Android"],
  [375, 667, "iPhone SE 2/3, 8"],
  [375, 812, "iPhone X, 12/13 mini"],
  [390, 844, "iPhone 13/14/15"],
  [393, 873, "Pixel 7/8"],
  [412, 915, "Pixel 6/7 Pro, Galaxy S2x"],
  [414, 896, "iPhone 11, XR"],
  [430, 932, "iPhone 15/16 Pro Max"],
];

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
};
const only = (arg("--only") ?? "").split(",").filter(Boolean);
const sizeArg = arg("--sizes");
const sizes = sizeArg
  ? sizeArg.split(",").map((s) => { const [w, h] = s.split("x").map(Number); return [w, h, s]; })
  : SIZES;
const shots = process.argv.includes("--shots");

/**
 * THE MEASUREMENT, run inside the page.
 *
 * Everything it skips, it skips for a stated reason: a hidden thing has no layout worth
 * holding, a deck slide that is not showing is SUPPOSED to be off the side of the frame,
 * and a rail of pictures is a carousel whose whole point is that it overhangs.
 */
const PROBE = `(() => {
  // Measure a settled screen: a drawer still scaling in, or a card mid-slide, is not
  // the layout anybody will look at.
  for (const a of document.getAnimations()) {
    try { if (a.effect && a.effect.getTiming().iterations !== Infinity) a.finish(); } catch {}
  }
  const vw = window.innerWidth, vh = window.innerHeight;
  const out = { overflowX: 0, items: [] };
  const doc = document.documentElement;
  out.overflowX = Math.max(0, doc.scrollWidth - vw);

  const offstage = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.hasAttribute?.("hidden")) return true;
      const cls = n.classList;
      if (cls?.contains("hidden") || cls?.contains("off")) return true;
      /*
       * A DECK SLIDE THAT IS NOT THE ONE ON SHOW. The five tab screens are one rail
       * moved by a transform, so four of them are always off the side of the frame on
       * purpose. Which one is showing is a matter of GEOMETRY — the deck marks nothing
       * — so it is read off the rail: the slide whose box covers the middle of the
       * viewport is the one a player is looking at.
       */
      if (cls?.contains("slide") && n.parentElement?.classList.contains("deckrail")) {
        const sr = n.getBoundingClientRect();
        const mid = window.innerWidth / 2;
        if (!(sr.left <= mid && sr.right >= mid)) return true;
      }
      if (cls?.contains("coverrail") || cls?.contains("mmk-strip")) return true;
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return true;
    }
    return false;
  };
  const describe = (el) => {
    const id = el.id ? "#" + el.id : "";
    const cls = (el.className && typeof el.className === "string")
      ? "." + el.className.trim().split(/\\s+/).slice(0, 3).join(".") : "";
    const text = (el.textContent ?? "").trim().replace(/\\s+/g, " ").slice(0, 32);
    return el.tagName.toLowerCase() + id + cls + (text ? ' "' + text + '"' : "");
  };

  const all = Array.from(document.querySelectorAll("#app *"));
  const texts = [];
  for (const el of all) {
    if (offstage(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const cs = getComputedStyle(el);

    /*
     * CAROUSELS AND BLEED ART ARE MEANT TO OVERHANG, and only they: the deck's rail
     * carries five screens side by side and the matchmaking ant runs off the edge by
     * design. Skipping them for this ONE check rather than for the whole measurement —
     * which is what an earlier version did, and it quietly excused every tab screen in
     * the game from the audit.
     */
    const bleeds = el.matches(".deckrail, .coverslide, .coverpane, .coverimg, .mmk-body");

    // 1. OUT OF FRAME, sideways — and only what a player can actually SEE: an
    //    ancestor with hidden overflow clips its children, so a label hanging out of a
    //    scroller that is itself inside the frame is not showing anywhere.
    let vis = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const ncs = getComputedStyle(n);
      if (ncs.overflowX === "visible" && ncs.overflowY === "visible") continue;
      const nr = n.getBoundingClientRect();
      vis = { left: Math.max(vis.left, nr.left), right: Math.min(vis.right, nr.right),
        top: Math.max(vis.top, nr.top), bottom: Math.min(vis.bottom, nr.bottom) };
    }
    const shown = vis.right - vis.left > 0.5 && vis.bottom - vis.top > 0.5;
    if (shown && !bleeds && (vis.left < -1 || vis.right > vw + 1)) {
      out.items.push({ kind: "out-of-frame", el: describe(el),
        left: Math.round(r.left), right: Math.round(r.right) });
    }

    // 2. CLIPPED TEXT. Only leaves — a scrolling panel is not a clipped label.
    const leaf = !Array.from(el.children).some((c) => (c.textContent ?? "").trim());
    const own = (el.textContent ?? "").trim();
    if (leaf && own) {
      /*
       * TRUNCATION IS MEASURED AGAINST THE TEXT, not against scrollWidth. An ellipsed
       * line reports a scrollWidth equal to its box in some engines — the ellipsis IS
       * the content — so the honest question is how wide the words themselves are, which
       * a Range over the text node answers exactly.
       */
      let textWide = 0;
      if (el.firstChild && el.childNodes.length) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rr = range.getBoundingClientRect();
        textWide = rr.width;
      }
      const inner = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const ellipsed = cs.textOverflow === "ellipsis" && cs.whiteSpace === "nowrap"
        && textWide > inner + 1;
      const clipX = (cs.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) || ellipsed;
      const clipY = cs.overflowY !== "visible" && el.scrollHeight > el.clientHeight + 1;
      const scrolls = cs.overflowY === "auto" || cs.overflowY === "scroll"
        || cs.overflowX === "auto" || cs.overflowX === "scroll";
      if ((clipX || clipY) && !scrolls) {
        out.items.push({ kind: "clipped", el: describe(el),
          ellipsis: cs.textOverflow === "ellipsis",
          by: Math.round(clipX
            ? Math.max(el.scrollWidth - el.clientWidth, ellipsed ? textWide - inner : 0)
            : el.scrollHeight - el.clientHeight),
          axis: clipX ? "x" : "y" });
      }
      // Decoration does not count as text on text: a watermark is drawn UNDER the
      // cards on purpose, and a badge pinned to a tile is an overlap nobody minds.
      const decorative = el.closest("[aria-hidden=true]") !== null
        || Number(cs.opacity) < 0.35 || cs.pointerEvents === "none";
      if (shown && !decorative) {
        // Anything inside a fixed or absolute box is STACKED on purpose — a drawer over
        // home, a badge on a tile — and stacked things are allowed to cover each other.
        let stacked = false;
        for (let n = el; n && n !== document.body; n = n.parentElement) {
          const p = getComputedStyle(n).position;
          if (p === "fixed" || p === "absolute") { stacked = true; break; }
        }
        texts.push({ el, r: vis, fixed: stacked });
      }
    }

    /*
     * 3. TOUCH TARGETS — measured as the area a FINGER can land on, which is not always
     *    the area that is painted. A small mark with hit slop under it (a pseudo-element
     *    stretched past its edges, or padding cancelled by a negative margin) is the
     *    standard way to keep a design's proportions and still be tappable, so the slop
     *    counts toward the target.
     */
    if (el.matches("button, a, [role=button], [role=switch], input, .navitem, .menuitem")
        && cs.pointerEvents !== "none" && !el.disabled) {
      let tw = r.width, th = r.height;
      for (const pseudo of ["::after", "::before"]) {
        const ps = getComputedStyle(el, pseudo);
        if (ps.content === "none" || ps.position !== "absolute") continue;
        // Two shapes of slop, both used in this app: a box stretched past the edges
        // with negative insets, and a fixed-size box centred on the mark.
        const inset = ["top", "right", "bottom", "left"].map((side) => parseFloat(ps[side]));
        if (!inset.slice(0, 1).some(Number.isNaN) && !Number.isNaN(inset[2])) {
          th = Math.max(th, r.height - inset[0] - inset[2]);
        }
        if (!Number.isNaN(inset[1]) && !Number.isNaN(inset[3])) {
          tw = Math.max(tw, r.width - inset[1] - inset[3]);
        }
        const pw = parseFloat(ps.width), ph = parseFloat(ps.height);
        if (!Number.isNaN(pw)) tw = Math.max(tw, pw);
        if (!Number.isNaN(ph)) th = Math.max(th, ph);
      }
      if (th < 43.5 || tw < 43.5) {   // a hair under, for sub-pixel rounding
        out.items.push({ kind: "tap", el: describe(el),
          w: Math.round(tw), h: Math.round(th) });
      }
    }
  }

  // 4. TEXT ON TOP OF TEXT. Only two leaves that are not related and not deliberately
  //    stacked (a badge pinned on a tile is an overlap nobody minds), so both have to be
  //    in normal flow and share more than a sliver.
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (a.fixed || b.fixed) continue;
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (x > 4 && y > 4) {
        out.items.push({ kind: "overlap", el: describe(a.el), other: describe(b.el),
          by: Math.round(Math.min(x, y)) });
      }
    }
  }
  return out;
})()`;

async function settle(page, ms = 450) { await page.waitForTimeout(ms); }

/** The launch splash covers the app and swallows clicks; wait it out before driving. */
async function ready(page) {
  await page.waitForFunction(() => {
    const splash = document.querySelector("#splash");
    return !splash || splash.hidden || getComputedStyle(splash).opacity === "0";
  }, { timeout: 20000 }).catch(() => {});
  await settle(page, 350);
}

/** Open the app with a save that has something on every screen. */
async function seed(page) {
  await page.goto(BASE);
  await settle(page, 1200);
  const start = await page.$('button:has-text("Start")');
  if (start) {
    await page.fill("input", "Commander");
    await start.click();
    await settle(page, 900);
  }
  await page.evaluate(() => {
    const key = "zombie-ants.profile";
    const p = JSON.parse(localStorage.getItem(key) ?? "{}");
    p.tourSeen = 1;
    p.colony = 184000;              // chapter ~40: every slot and screen populated
    p.mycel = 48210;
    p.pheromone = 9600;
    p.larva = 7;
    p.unlocked = ["leafcutter", "fire", "carpenter", "ghost", "pharaoh"];
    p.bag = [
      { uid: "a1", def: "u.mandible", tier: "mythic" },
      { uid: "a2", def: "u.cuticle", tier: "rare" },
      { uid: "a3", def: "u.gland", tier: "uncommon" },
    ];
    p.wearing = { hill: ["a1"], fire: ["a2"] };
    p.hill = { royal: 6, brood: 4, soldierCaste: 3, gland: 2, cultivate: 1 };
    p.granary = 4;
    p.granaryAt = Date.now() - 9 * 3600000;
    p.friends = [
      { id: "p:vela", name: "Vela", colony: 904000, species: "fire", avatar: "av46", since: 0 },
    ];
    p.stats = { games: 61, wins: 33, abilities: 44, tunnels: 9 };
    localStorage.setItem(key, JSON.stringify(p));
  });
  await page.reload();
  await settle(page, 1200);
  // A tour that is still up covers every screen with its own panel.
  const skip = await page.$("text=Skip tutorial");
  if (skip) { await skip.click(); await settle(page, 400); }
  const sure = await page.$('button:has-text("Skip")');
  if (sure) { await sure.click(); await settle(page, 400); }
}

/** Where to go, and how to get there from home. */
const SCREENS = [
  ["home", async (p) => { await p.click('.navitem[data-nav="home"]'); }],
  ["shop", async (p) => { await p.click('.navitem[data-nav="shop"]'); }],
  ["anthill", async (p) => { await p.click('.navitem[data-nav="anthill"]'); }],
  ["antarium", async (p) => { await p.click('.navitem[data-nav="antarium"]'); }],
  ["challenges", async (p) => { await p.click('.navitem[data-nav="challenges"]'); }],
  ["species", async (p) => {
    await p.click('.navitem[data-nav="antarium"]'); await settle(p);
    await p.click(".ccard"); }],
  ["trait-picker", async (p) => {
    await p.click('.navitem[data-nav="anthill"]'); await settle(p);
    // The species pages carry trait slots too, so the anthill's own bench is named.
    // `force`: an empty slot with a trait waiting pulses for ever (ui/traits.ts), and
    // Playwright will not click a box it never sees come to rest.
    await p.click('#hillTraits .trait-slot-row [data-slot="1"]', { force: true }); }],
  ["road", async (p) => { await p.click("#colonyHero"); }],
  ["profile", async (p) => { await p.click(".tn-id"); }],
  ["hatch", async (p) => { await p.click(".hatchfab"); }],
  ["friends", async (p) => { await p.click(".friendsfab"); }],
  ["leaderboard", async (p) => { await p.click(".boardfab"); }],
  ["menu", async (p) => { await p.click(".settingsfab"); }],
  ...["settings", "rules", "news", "inbox", "support", "inventory"]
    .map((id) => [id, async (p) => {
      await p.click(".settingsfab"); await settle(p, 250);
      await p.click(`.menuitem[data-go="${id}"]`);
    }]),
  ["modes", async (p) => { await p.click("#goPlay"); }],
  ["setup-climber", async (p) => { await p.click("#goPlay"); await settle(p); await p.click("#modeInfinite"); await settle(p, 500); await p.click("#modeInfinite"); }],
  ["infinite", async (p) => {
    await p.click("#goPlay"); await settle(p); await p.click("#modeInfinite"); await settle(p, 500); await p.click("#modeInfinite"); await settle(p); await p.click("#setupGo"); }],
  ...["", "easy"].map((level) => [level ? "practice-match" : "setup-practice", async (p) => {
    await p.click("#goPlay"); await settle(p);
    for (const at of ["#modeInfinite", "#modePractice"]) { await p.click(at, { position: { x: 8, y: 80 } }); await settle(p, 500); }
    await p.click("#modesNext"); await settle(p); await p.click("#setupGo");
    if (level) { await settle(p); await p.click("#setupGo"); await settle(p, 4500); }
  }]),
  ["setup-formation", async (p) => { await p.click("#goPlay"); await settle(p); await p.click("#modeBoard"); }],
  ["setup-colony", async (p) => {
    await p.click("#goPlay"); await settle(p); await p.click("#modeBoard"); await settle(p); await p.click("#setupGo"); }],
  ["matchmaking", async (p) => {
    await p.click("#goPlay"); await settle(p); await p.click("#modeBoard"); await settle(p);
    await p.click("#setupGo"); await settle(p);
    await p.click("#setupGo"); }],
  ["match", async (p) => {
    await p.click("#goPlay"); await settle(p); await p.click("#modeBoard"); await settle(p);
    await p.click("#setupGo"); await settle(p);
    await p.click("#setupGo"); await settle(p, 6500); }],
];

(async () => {
  const browser = await chromium.launch({
    executablePath: "/opt/pw-browsers/chromium", args: ["--no-sandbox"],
  });
  const report = [];
  for (const [w, h, label] of sizes) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => report.push({ size: `${w}x${h}`, screen: "-",
      items: [{ kind: "pageerror", el: e.message.slice(0, 120) }] }));
    await seed(page);
    for (const [name, go] of SCREENS) {
      if (only.length && !only.includes(name)) continue;
      try {
        await page.goto(BASE);
        await settle(page, 900);
        await ready(page);
        await go(page);
        await settle(page, name === "match" ? 1200 : 650);
        const res = await page.evaluate(PROBE);
        if (shots) {
          await page.screenshot({ path: `${process.env.SHOT_DIR ?? "/tmp"}/${name}-${w}x${h}.png` });
        }
        if (res.overflowX > 1) {
          res.items.unshift({ kind: "overflow-x", el: "document", by: res.overflowX });
        }
        if (res.items.length) report.push({ size: `${w}x${h}`, label, screen: name, items: res.items });
      } catch (err) {
        report.push({ size: `${w}x${h}`, screen: name,
          items: [{ kind: "navigation", el: String(err).replace(/\s+/g, " ").slice(0, 400) }] });
      }
    }
    await page.close();
  }
  await browser.close();

  // One line per fault, grouped so a fault on every size reads as one problem.
  const byFault = new Map();
  for (const row of report) {
    for (const item of row.items) {
      const key = `${row.screen}|${item.kind}|${item.el}|${item.other ?? ""}`;
      const at = byFault.get(key) ?? { ...item, screen: row.screen, sizes: [] };
      at.sizes.push(row.size);
      byFault.set(key, at);
    }
  }
  const faults = [...byFault.values()];
  const order = { "overflow-x": 0, "out-of-frame": 1, clipped: 2, overlap: 3, tap: 4 };
  faults.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || b.sizes.length - a.sizes.length);
  for (const f of faults) {
    const extra = f.other ? ` × ${f.other}` : "";
    const by = f.by !== undefined ? ` by ${f.by}px` : "";
    const wh = f.w !== undefined ? ` ${f.w}×${f.h}` : "";
    const ell = f.ellipsis ? " (ellipsis)" : "";
    console.log(`${f.kind.padEnd(13)} ${f.screen.padEnd(16)} ${f.el}${extra}${by}${wh}${ell}`);
    console.log(`${" ".repeat(14)}${f.sizes.length}/${sizes.length} sizes: ${f.sizes.join(" ")}`);
  }
  console.log(`\n${faults.length} distinct faults across ${sizes.length} sizes.`);
})();
