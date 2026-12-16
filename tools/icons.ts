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
 * So the maskable one is the painting at 72% on the field colour sampled from its own
 * background: the face sits inside the mask whatever shape the launcher cuts, and the
 * purple that fills the corners is the purple the picture already has, so it reads as
 * one surface rather than a sticker on a plate.
 */
const BACKDROP = "#5512a8";

const SIZES = [
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
  // iOS crops nothing and rounds the corners itself, so the picture reaches the edges.
  { file: "apple-touch-icon.png", size: 180 },
  { file: "icon-maskable-512.png", size: 512, scale: 0.72, fill: BACKDROP },
  { file: "favicon-64.png", size: 64 },
];

async function main(): Promise<void> {
  const src = `data:image/png;base64,${(await readFile(SOURCE)).toString("base64")}`;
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
}

void main();
