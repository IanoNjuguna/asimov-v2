// Screenshot the console with a treasury seeded, without a browser automation
// dependency: Chrome's DevTools Protocol over Node's built-in WebSocket.
//
//   node scripts/shot.mjs <url> <out.png> <height> [--seed]
//
// `--seed` writes the vault the SDK CLI recorded into localStorage first, which
// is the only way to see the treasury panels without a CIP-30 wallet.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [, , url = "http://127.0.0.1:3000/app", out = "/tmp/shot.png", height = "1600", flag] =
  process.argv;
const seed = flag === "--seed";

const targets = await (await fetch("http://127.0.0.1:9222/json")).json();
const page = targets.find((t) => t.type === "page");
if (!page) throw new Error("No page target. Start chrome with --remote-debugging-port=9222");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result ?? {});
    pending.delete(msg.id);
  }
});
await new Promise((r) => ws.addEventListener("open", r));

const send = (method, params = {}) =>
  new Promise((resolve) => {
    id += 1;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1440,
  height: Number(height),
  deviceScaleFactor: 1,
  mobile: false,
});

if (seed) {
  const statePath = resolve(process.cwd(), "..", "..", "packages", "sdk", ".asimov", "state.json");
  const state = JSON.parse(readFileSync(statePath, "utf-8"));
  const stored = {
    network: "preprod",
    networkId: 0,
    adminVkh: state.adminVkh,
    seed: { txHash: state.vault.seedTx, outputIndex: state.vault.seedIndex },
    settingsSeed: { txHash: state.vault.settingsSeedTx, outputIndex: state.vault.settingsSeedIndex },
    walletTokenName: state.vault.walletTokenName ?? null,
    address: "",
    txHash: "",
    createdAt: 0,
  };
  await send("Page.navigate", { url });
  await sleep(6000);
  await send("Runtime.evaluate", {
    expression: `localStorage.setItem('asimov.vault.v1', ${JSON.stringify(JSON.stringify(stored))}); 'seeded'`,
  });
}

await send("Page.reload", { ignoreCache: true });
await sleep(9000);

const shot = await send("Page.captureScreenshot", {
  format: "png",
  captureBeyondViewport: true,
});
writeFileSync(out, Buffer.from(shot.data, "base64"));
console.log(`wrote ${out}`);
ws.close();
