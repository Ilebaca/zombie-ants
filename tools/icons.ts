/**
 * THE APP ICON, CUT FROM THE PAINTING AT `assets/icon.png`.
 *
 * Almost every picture in this project is drawn at runtime by the code that owns it, and
 * an icon is the one thing that cannot be: the operating system needs a real raster file
 * before a single line of our script has run, and iOS wants PNG specifically — an SVG
 * apple-touch-icon is ignored, and what a player gets instead is a blurry screenshot of
 * the page. So the PNGs in `public/` are committed, and this is what makes them.
 *
 * IT USED TO RENDER THE GAME'S OWN `antHead` through this same browser, so the icon could
 * not drift from the drawing on the board. It is a PAINTING now, like the regions and the
 * home artwork (PROJECT_GUIDE.md), and the argument reverses: a mark somebody painted cannot be
 * derived from anything, so the SOURCE is committed beside the output and this tool only
 * cuts it to size. There is still exactly one icon, in one place, and no second drawing.
 *
 * It is a TOOL, not a build step: an icon has to be stable, because people find an app by
 * its icon. Run it by hand when the mark is meant to change:
 *
 *     npx tsx tools/icons.ts
 *
 * It is EXCLUDED from the typecheck and the lint, because it imports Playwright — which is
 * deliberately not a dependency of this project (PROJECT_GUIDE.md §11: install it in a scratch
 * directory and point it at the preinstalled Chromium rather than adding tooling Milan
 * would have to run). Every browser drive in this repo works the same way.
 */
import { chromium } from "playwright-core";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, "../public");
const SOURCE = resolve(HERE, "../assets/icon.png");

/**
 * Every size the manifest and the iOS meta tag ask for.
 *
 * FOUR ARE THE WHOLE PAINTING AND THE MASKABLE ONE IS INSET, which is a reversal: the
 * painting before this one carried its own margin, so insetting again would have padded
 * a picture that was already padded. This one is a tight crop — the mandibles reach the
 * bottom edge and the antennae run off the top — and Android's adaptive icon shows only
 * the middle two thirds of the foreground layer, cropping the rest away on every device
 * and then masking a circle or a squircle out of what is left. Dropped in whole, the
 * face would lose its jaws and its antennae on the home screen.
 *
 * So the maskable one is the painting at 85% on the field colour sampled from its own
 * background. 85 rather than 72: at 72 the painting only just filled the visible square,
 * so the launcher's circle sat inside it with a ring of bare field showing and the ant
 * looked SMALL in its own icon — reported exactly that way, "image in the icon doesn't
 * fill the whole icon, it has to". At 85 the face reaches the circle on every side with
 * the jaws and the antennae still in it; at 100 the crop takes the jaw tips. Rendered at
 * all three and compared, which is the only way to choose between them.
 */
const BACKDROP = "#5512a8";

const SIZES = [
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
  // iOS crops nothing and rounds the corners itself, so the picture reaches the edges.
  { file: "apple-touch-icon.png", size: 180 },
  { file: "icon-maskable-512.png", size: 512, scale: 0.85, fill: BACKDROP },
  { file: "favicon-64.png", size: 64 },
];

/**
 * AN ICON THAT CAN BE REPLACED UNDER AN APP THAT IS ALREADY INSTALLED.
 *
 * A home-screen icon is captured when the app is installed, and the browser has no reason
 * to go and look again while every URL in the manifest is the one it already fetched.
 * Repainting `icon-512.png` in place therefore changes nothing on a phone that has the
 * game: the bytes on the server are new and the picture on the home screen is the old
 * one, for as long as the app stays installed.
 *
 * So the icons are STAMPED. Every reference to one — in the manifest and in the document
 * — carries `?v=` and the first eight hex of the source painting's hash, which this tool
 * rewrites whenever it runs. A new painting is a new URL, the manifest is a file the
 * browser re-reads, and the icon it names is one it has never seen.
 *
 * The query is not part of the FILENAME, so the service worker's precache (which matches
 * with `ignoreSearch`) still answers for it offline, and `configure_android.py` still
 * finds the files by name. Nothing downstream has to know about the stamp.
 */
async function stamp(version: string): Promise<void> {
  const edits: Array<[string, RegExp]> = [
    [resolve(HERE, "../public/manifest.webmanifest"), /"(icon-[\w-]+\.png)(\?v=[0-9a-f]+)?"/g],
    [resolve(HERE, "../index.html"), /"(\.\/(?:icon-[\w-]+|apple-touch-icon|favicon-64)\.png)(\?v=[0-9a-f]+)?"/g],
  ];
  for (const [file, pattern] of edits) {
    const before = await readFile(file, "utf8");
    const after = before.replace(pattern, (_m, path: string) => `"${path}?v=${version}"`);
    if (after !== before) await writeFile(file, after);
    console.log(`${file.split("/").pop()}  ?v=${version}`);
  }
}

async function main(): Promise<void> {
  const painting = await readFile(SOURCE);
  const src = `data:image/png;base64,${painting.toString("base64")}`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium",
  });
  const page = await browser.newPage();
  await page.setContent("<canvas id=c></canvas>");
  await mkdir(OUT, { recursive: true });

  for (const { file, size, scale = 1, fill } of SIZES) {
    const data = await page.evaluate(
      async ({ src, size, scale, fill }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.getElementById("c") as HTMLCanvasElement;
        canvas.width = size; canvas.height = size;
        const g = canvas.getContext("2d")!;
        if (fill) { g.fillStyle = fill; g.fillRect(0, 0, size, size); }
        const drawn = Math.round(size * scale);
        const at = Math.round((size - drawn) / 2);
        g.drawImage(img, at, at, drawn, drawn);
        return canvas.toDataURL("image/png");
      },
      { src, size, scale, fill: fill ?? null },
    );
    await writeFile(resolve(OUT, file), Buffer.from(data.split(",")[1] ?? "", "base64"));
    console.log(`${file}  ${size}x${size}`);
  }
  await browser.close();
  await stamp(createHash("sha256").update(painting).digest("hex").slice(0, 8));
}

void main();
