// muse-api-hermes · (c) 2026 Bayhaqy · https://github.com/bayhaqy/muse-api-hermes
// Variant of scripts/login.ts: attach to an already-logged-in Chrome over CDP
// (127.0.0.1:9222) instead of opening a fresh browser. Same token minting.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { loadConfig } from "../src/config.js";

try { process.loadEnvFile(".env"); } catch { /* ignore */ }
const cfg = loadConfig();

const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const ctx = browser.contexts()[0];
if (!ctx) throw new Error("no browser context");
const page = ctx.pages().find((p) => p.url().startsWith("https://muse.ai"));
if (!page) throw new Error("no muse.ai tab open in Chrome");

const cookies = await ctx.cookies("https://muse.ai");
if (!cookies.find((c) => c.name === "hatch_sess")) {
  console.error("hatch_sess cookie missing — Chrome is not logged in to muse.ai.");
  process.exit(1);
}
await ctx.storageState({ path: cfg.storageStatePath });
console.log(`cookies saved: ${cookies.length} -> ${cfg.storageStatePath}`);

type GatewayState = { activeGatewayUrl?: string; activeTargetKey?: string };
const gw: GatewayState | null = await page.evaluate(() => {
  const s = (globalThis as unknown as { __hatchEarlyGatewayRuntimeState?: GatewayState }).__hatchEarlyGatewayRuntimeState;
  return s ? { activeGatewayUrl: s.activeGatewayUrl, activeTargetKey: s.activeTargetKey } : null;
});
if (!gw?.activeGatewayUrl) { console.error("activeGatewayUrl not found on page"); process.exit(1); }
const gatewayUrl = gw.activeGatewayUrl;
let vmId = "";
try { vmId = (JSON.parse(gw.activeTargetKey ?? "[]") as string[])[1] ?? ""; } catch { /* */ }
if (!vmId) vmId = gatewayUrl.match(/wss:\/\/([a-f0-9-]{36})\.metaaivm\.com/)?.[1] ?? "";
if (!vmId) { console.error("vm_id not resolved"); process.exit(1); }

const tokens = await page.evaluate(async (a: { vmId: string; gatewayUrl: string }) => {
  const t = await fetch("/api/hatch/token", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vmAddress: a.gatewayUrl, vmName: a.vmId }), credentials: "include" }).then((r) => r.json());
  const n = await fetch("/api/hatch/noise-notary-token", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ vmName: a.vmId }), credentials: "include" }).then((r) => r.json());
  return { authToken: t.token as string, notaryToken: n.notaryToken as string };
}, { vmId, gatewayUrl });
if (!tokens.authToken || !tokens.notaryToken) { console.error("empty tokens"); process.exit(1); }

const requestId = randomUUID();
const q = new URLSearchParams({ vm_id: vmId, auth_token: tokens.authToken, notary_token: tokens.notaryToken,
  app_id: "hatch-web", request_id: requestId });
writeFileSync(cfg.sessionPath, JSON.stringify({
  captured_at: new Date().toISOString(), vm_id: vmId, gateway_url: gatewayUrl,
  auth_token: tokens.authToken, notary_token: tokens.notaryToken, request_id: requestId,
  app_id: "hatch-web", ws_url: `wss://hatch.metaaivm.com/v1/noise?${q.toString()}`,
  lb_host: "hatch.metaaivm.com", noise_suite: "Noise_XX_25519_AESGCM_SHA256",
}, null, 2), { mode: 0o600 });
console.log(`session.json written (vm_id=${vmId})`);
await browser.close(); // CDP disconnect only; user's Chrome stays open
