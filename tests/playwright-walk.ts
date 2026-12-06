/**
 * Browser walk check: real click on CLICK TO PLAY, then hold W.
 * Does not use ?demo. Pointer lock is often denied in automation; the
 * drag-look fallback must still let WASD walk the surface.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "artifacts");
mkdirSync(OUT, { recursive: true });

const CHROME_ARGS = [
  "--no-sandbox",
  "--disable-dev-shm-usage",
  "--ignore-gpu-blocklist",
  "--enable-unsafe-webgpu",
  "--enable-webgpu-developer-features",
  "--use-webgpu-adapter=swiftshader",
  "--disable-gpu-sandbox",
  "--autoplay-policy=no-user-gesture-required",
  "--window-position=0,0",
  "--window-size=1600,900",
];

type Jord = {
  ready: boolean;
  playing: boolean;
  overlayHidden: boolean;
  pos: [number, number, number];
  onGround: boolean;
  flying: boolean;
  altitude: number;
};

function fail(msg: string): never {
  console.error("FAIL", msg);
  process.exit(1);
}

async function jord(page: import("playwright").Page): Promise<Jord> {
  return page.evaluate(() => {
    const j = (window as unknown as { __jord?: Jord }).__jord;
    if (!j) throw new Error("__jord missing");
    return JSON.parse(JSON.stringify(j)) as Jord;
  });
}

async function grab(page: import("playwright").Page, name: string): Promise<void> {
  const dataUrl = await page.evaluate(() => {
    const fn = (window as unknown as { __capture?: () => string }).__capture;
    return typeof fn === "function" ? fn() : "";
  });
  if (!dataUrl.startsWith("data:image")) fail(`canvas capture failed for ${name}`);
  const path = join(OUT, name);
  writeFileSync(path, Buffer.from(dataUrl.split(",")[1]!, "base64"));
  console.log("wrote", path);
}

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  headless: false,
  args: CHROME_ARGS,
});

const context = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  recordVideo: { dir: join(OUT, "walk-video"), size: { width: 1600, height: 900 } },
});
const page = await context.newPage();
page.on("console", (msg) => console.log("CONSOLE", msg.type(), msg.text().slice(0, 240)));
page.on("pageerror", (err) => console.log("PAGEERROR", err.message));

try {
  await page.goto("http://localhost:5173/?seed=1337", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, { timeout: 180000 });
  await page.waitForSelector("#overlay:not(.hidden)", { timeout: 15000 });
  await page.waitForTimeout(400);
  await grab(page, "07_overlay.png");

  const beforeClick = await jord(page);
  console.log("before click", beforeClick);
  if (beforeClick.playing) fail("already playing before overlay click");
  if (beforeClick.overlayHidden) fail("overlay already hidden");

  await page.locator("#overlay").click({ position: { x: 400, y: 300 }, force: true });
  await page.waitForFunction(() => {
    const j = (window as unknown as { __jord?: Jord }).__jord;
    return !!j && j.playing && j.overlayHidden;
  }, { timeout: 8000 });
  await page.locator("#view").focus();

  const afterClick = await jord(page);
  console.log("after click", afterClick);
  if (!afterClick.playing) fail("click did not enter play");
  if (!afterClick.overlayHidden) fail("overlay still visible after click");
  await grab(page, "08_after_click.png");

  const start = afterClick;
  await page.keyboard.down("w");
  await page.waitForFunction(
    ([x, y, z]) => {
      const j = (window as unknown as { __jord?: Jord }).__jord;
      if (!j) return false;
      const d = Math.hypot(j.pos[0] - x, j.pos[1] - y, j.pos[2] - z);
      return d > 4;
    },
    start.pos,
    { timeout: 90000 },
  );
  await page.waitForTimeout(600);
  await page.keyboard.up("w");
  await page.waitForTimeout(200);

  const walked = await jord(page);
  const dist = Math.hypot(
    walked.pos[0] - start.pos[0],
    walked.pos[1] - start.pos[1],
    walked.pos[2] - start.pos[2],
  );
  const altDrift = Math.abs(walked.altitude - start.altitude);
  console.log("after W", { dist, altDrift, walked });
  if (dist < 3) fail(`real KeyW did not move the player (dist=${dist})`);
  if (altDrift > 3.5) fail(`walked off the surface (Δalt=${altDrift})`);
  if (walked.flying) fail("player started flying during walk test");
  await grab(page, "09_walking.png");

  await page.waitForFunction(() => {
    const j = (window as unknown as { __jord?: Jord }).__jord;
    return !!j && j.onGround && !j.flying;
  }, { timeout: 8000 });
  const preJump = await jord(page);
  await page.keyboard.down(" ");
  await page.waitForFunction(
    (base) => {
      const j = (window as unknown as { __jord?: Jord }).__jord;
      return !!j && (!j.onGround || j.altitude > base + 0.2);
    },
    preJump.altitude,
    { timeout: 4000 },
  );
  const midJump = await jord(page);
  await page.keyboard.up(" ");
  await page.waitForTimeout(900);
  const landed = await jord(page);
  console.log("jump", { pre: preJump.altitude, mid: midJump.onGround, midAlt: midJump.altitude, landed: landed.onGround, landAlt: landed.altitude });
  if (midJump.onGround && midJump.altitude <= preJump.altitude + 0.15) {
    fail("jump did not leave the ground");
  }
  await grab(page, "10_walk_horizon.png");

  console.log("OK playwright-walk");
} finally {
  await context.close();
  await browser.close();
}
