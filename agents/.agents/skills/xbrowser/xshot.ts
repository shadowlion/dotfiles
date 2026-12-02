// Cross-browser screenshot + diagnostics. Run: vpx xshot.ts <url> [options]
import { chromium, firefox, webkit, type BrowserType } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

const ENGINES: Record<string, BrowserType> = { chromium, firefox, webkit };

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    browsers: { type: "string", default: "chromium,firefox,webkit" },
    viewport: { type: "string", default: "1280x800" },
    "full-page": { type: "boolean", default: false },
    wait: { type: "string" }, // CSS selector to wait for before capturing
    probe: { type: "string", multiple: true }, // CSS selector(s) to inspect
    out: { type: "string" },
    timeout: { type: "string", default: "30000" },
    headed: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

const url = positionals[0];
if (opts.help || !url) {
  console.log(`usage: vpx xshot.ts <url> [--browsers chromium,firefox,webkit] [--viewport 1280x800]
  [--full-page] [--wait <selector>] [--probe <selector> ...] [--out <dir>] [--timeout ms] [--headed]`);
  process.exit(url ? 0 : 2);
}

const [vw, vh] = opts.viewport!.split("x").map(Number);
const timeout = Number(opts.timeout);
const profile = process.env.CLAUDE_CONFIG_DIR
  ? basename(process.env.CLAUDE_CONFIG_DIR).replace(/^\.claude-?/, "") || "default"
  : "default";
const now = new Date();
const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000); // local time, ISO-shaped
const stamp = local.toISOString().replace(/[:.]/g, "-").slice(0, 19);
const slug = url.replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/gi, "-").slice(0, 40);
const outDir =
  opts.out ?? join(homedir(), "Downloads", `xshot-${profile}-${stamp}-${slug}`);
mkdirSync(outDir, { recursive: true });

type Probe = { selector: string; found: boolean; visible?: boolean; rect?: object; style?: object };
type Result = {
  browser: string;
  version?: string;
  ok: boolean;
  error?: string;
  screenshot?: string;
  consoleErrors: string[];
  consoleWarnings: string[];
  pageErrors: string[];
  failedRequests: string[];
  probes: Probe[];
};

const STYLE_KEYS = [
  "display", "visibility", "opacity", "position", "zIndex", "overflow", "width", "height",
  "transform", "color", "backgroundColor", "contentVisibility", "clipPath",
];

async function run(name: string): Promise<Result> {
  const r: Result = { browser: name, ok: false, consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], probes: [] };
  const engine = ENGINES[name];
  if (!engine) return { ...r, error: `unknown browser "${name}"` };
  let browser;
  try {
    browser = await engine.launch({ headless: !opts.headed });
    r.version = browser.version();
    const page = await browser.newPage({ viewport: { width: vw, height: vh } });
    page.setDefaultTimeout(timeout);
    page.on("console", (m) => {
      if (m.type() === "error") r.consoleErrors.push(m.text());
      else if (m.type() === "warning") r.consoleWarnings.push(m.text());
    });
    page.on("pageerror", (e) => r.pageErrors.push(`${e.name}: ${e.message}`));
    page.on("requestfailed", (q) => r.failedRequests.push(`${q.method()} ${q.url()} — ${q.failure()?.errorText}`));
    page.on("response", (res) => {
      if (res.status() >= 400) r.failedRequests.push(`${res.request().method()} ${res.url()} — HTTP ${res.status()}`);
    });

    await page.goto(url, { waitUntil: "load", timeout });
    await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    if (opts.wait) await page.waitForSelector(opts.wait, { state: "attached", timeout });

    for (const selector of opts.probe ?? []) {
      const loc = page.locator(selector).first();
      if ((await loc.count()) === 0) { r.probes.push({ selector, found: false }); continue; }
      const visible = await loc.isVisible();
      const info = await loc.evaluate((el, keys) => {
        const cs = getComputedStyle(el) as any;
        const b = el.getBoundingClientRect();
        return {
          rect: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) },
          style: Object.fromEntries(keys.map((k: string) => [k, cs[k]])),
        };
      }, STYLE_KEYS);
      r.probes.push({ selector, found: true, visible, ...info });
    }

    r.screenshot = join(outDir, `${name}.png`);
    await page.screenshot({ path: r.screenshot, fullPage: opts["full-page"] });
    r.ok = true;
  } catch (e: any) {
    r.error = String(e?.message ?? e).split("\n").slice(0, 3).join(" ");
    if (/Executable doesn't exist/.test(r.error)) r.error = `${name} not installed — run: vpx playwright install ${name}`;
  } finally {
    await browser?.close().catch(() => {});
  }
  return r;
}

const names = opts.browsers!.split(",").map((s) => s.trim()).filter(Boolean);
const results = await Promise.all(names.map(run));
writeFileSync(join(outDir, "report.json"), JSON.stringify({ url, viewport: opts.viewport, at: now.toISOString(), results }, null, 2));

// Human/agent-readable summary
const cap = (xs: string[], n = 5) => xs.slice(0, n).map((x) => `    - ${x.slice(0, 300)}`).concat(xs.length > n ? [`    - …${xs.length - n} more`] : []);
const lines = [`# xshot ${url} @ ${opts.viewport}`, `out: ${outDir}`, ""];
for (const r of results) {
  lines.push(`## ${r.browser}${r.version ? ` ${r.version}` : ""} — ${r.ok ? "ok" : `FAILED: ${r.error}`}`);
  if (r.screenshot) lines.push(`  screenshot: ${r.screenshot}`);
  for (const [label, xs] of [["page errors", r.pageErrors], ["console errors", r.consoleErrors], ["failed requests", r.failedRequests], ["console warnings", r.consoleWarnings]] as const)
    if (xs.length) lines.push(`  ${label} (${xs.length}):`, ...cap(xs as string[]));
  for (const p of r.probes)
    lines.push(p.found ? `  probe ${p.selector}: visible=${p.visible} rect=${JSON.stringify(p.rect)} style=${JSON.stringify(p.style)}` : `  probe ${p.selector}: NOT FOUND`);
  lines.push("");
}
console.log(lines.join("\n"));
process.exit(results.some((r) => !r.ok) ? 1 : 0);
