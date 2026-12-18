import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.env.TMPDIR = "/tmp";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(__dirname);
const demoDir = join(rootDir, "demo");
mkdirSync(demoDir, { recursive: true });

const args = new Set(process.argv.slice(2));
const is4x5 = args.has("--4x5");
const stillsOnly = args.has("--stills-only");

const WIDTH = 1080;
const HEIGHT = is4x5 ? 1350 : 1920;
const FPS = 60;
const TOTAL_FRAMES = 720;
const suffix = is4x5 ? "-4x5" : "";

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function findChromium() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

async function main() {
  const { chromium } = await import("playwright-core");
  const { createServer: createViteServer } = await import("vite");

  const wavPath = join(demoDir, "carol-of-the-bells.wav");
  if (!stillsOnly && !existsSync(wavPath)) {
    execFileSync(process.execPath, [join(__dirname, "synthCarol.mjs")], { stdio: "inherit" });
  }

  const port = await findFreePort();
  const vite = await createViteServer({
    root: rootDir,
    server: { host: "127.0.0.1", port, strictPort: true },
    logLevel: "error",
  });
  await vite.listen();

  const url = `http://127.0.0.1:${port}/?record=1${is4x5 ? "&aspect=4x5" : ""}`;
  const executablePath = findChromium();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on("pageerror", (err) => console.error("[pageerror]", err));

    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__ASCII_TREE__), { timeout: 15000 });

    const stillFrames = [
      { sec: 2, frame: 2 * FPS },
      { sec: 6, frame: 6 * FPS },
      { sec: 10, frame: 10 * FPS },
    ];

    if (stillsOnly) {
      for (const { sec, frame } of stillFrames) {
        await page.evaluate(
          ({ f, n }) => window.__ASCII_TREE__.renderFrame(f, n),
          { f: frame, n: TOTAL_FRAMES }
        );
        const out = join(demoDir, `still-${String(sec).padStart(2, "0")}s${suffix}.png`);
        await page.screenshot({ path: out, type: "png", animations: "allow" });
        console.log(`Saved ${out}`);
      }
      return;
    }

    const outMp4 = join(demoDir, `ascii-christmas-tree${suffix}.mp4`);
    const ffmpeg = spawn(
      "ffmpeg",
      [
        "-y",
        "-f", "image2pipe",
        "-vcodec", "png",
        "-r", String(FPS),
        "-i", "pipe:0",
        "-i", wavPath,
        "-c:v", "libx264",
        "-profile:v", "high",
        "-level:v", "4.2",
        "-pix_fmt", "yuv420p",
        "-crf", "20",
        "-maxrate", "14M",
        "-bufsize", "28M",
        "-g", "60",
        "-keyint_min", "60",
        "-sc_threshold", "0",
        "-preset", "medium",
        "-r", String(FPS),
        "-c:a", "aac",
        "-b:a", "192k",
        "-ar", "48000",
        "-ac", "2",
        "-shortest",
        "-movflags", "+faststart",
        outMp4,
      ],
      { stdio: ["pipe", "inherit", "inherit"] }
    );

    const ffmpegDone = new Promise((resolve, reject) => {
      ffmpeg.on("error", reject);
      ffmpeg.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}`))
      );
    });

    for (let f = 0; f < TOTAL_FRAMES; f++) {
      await page.evaluate(
        ({ frame, total }) => window.__ASCII_TREE__.renderFrame(frame, total),
        { frame: f, total: TOTAL_FRAMES }
      );
      const buf = await page.screenshot({ type: "png", animations: "allow" });
      if (!ffmpeg.stdin.write(buf)) {
        await new Promise((r) => ffmpeg.stdin.once("drain", r));
      }
      if ((f + 1) % 60 === 0 || f === 0) {
        console.log(`Captured ${f + 1}/${TOTAL_FRAMES}`);
      }
    }

    ffmpeg.stdin.end();
    await ffmpegDone;

    for (const { sec } of stillFrames) {
      const out = join(demoDir, `still-${String(sec).padStart(2, "0")}s${suffix}.png`);
      execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", String(sec), "-i", outMp4, "-frames:v", "1", out]);
    }

    const probeOut = execFileSync("ffprobe", ["-v", "error", "-show_format", "-show_streams", outMp4], {
      encoding: "utf8",
    });
    writeFileSync(join(demoDir, `ffprobe${suffix}.txt`), probeOut);
    console.log(`Recorded ${outMp4}`);
  } finally {
    await browser.close();
    await vite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
