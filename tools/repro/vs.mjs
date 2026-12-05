// Drives the isolated dev VS Code instance (port 9343) over CDP: palette commands, quick open, keys, screenshots.
// usage: node vs.mjs palette "Interactive Script: Run Script" | open <file> | key <Key> [ctrl,shift] | eval '<js>' | wv '<js>' [url-substring]
import { connect, listTargets } from "../dev-instance/cdp.mjs";
const port = Number(process.env.DEV_CDP_PORT || 9343);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page() {
  const t = (await listTargets(port)).find((t) => t.type === "page" && t.url.includes("workbench.html"));
  return connect(t.webSocketDebuggerUrl);
}
const codes = { Enter: 13, Escape: 27, p: 80, s: 83, P: 80 };
async function key(cdp, key, mods = []) {
  const m = (mods.includes("alt") ? 1 : 0) | (mods.includes("ctrl") ? 2 : 0) | (mods.includes("shift") ? 8 : 0);
  const code = codes[key] ?? key.toUpperCase().charCodeAt(0);
  const k = key.length === 1 ? key.toLowerCase() : key;
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", modifiers: m, key: k, windowsVirtualKeyCode: code, code: key.length === 1 ? "Key" + key.toUpperCase() : key });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: m, key: k, windowsVirtualKeyCode: code, code: key.length === 1 ? "Key" + key.toUpperCase() : key });
}
async function evalIn(cdp, expr) {
  const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const [cmd, ...rest] = process.argv.slice(2);
const cdp = await page();
try {
  if (cmd === "palette") {
    await key(cdp, "p", ["ctrl", "shift"]); await sleep(400);
    await cdp.send("Input.insertText", { text: rest[0] }); await sleep(600);
    await key(cdp, "Enter"); await sleep(800);
  } else if (cmd === "open") {
    await key(cdp, "p", ["ctrl"]); await sleep(400);
    await cdp.send("Input.insertText", { text: rest[0] }); await sleep(1200);
    await key(cdp, "Enter"); await sleep(1200);
  } else if (cmd === "key") {
    await key(cdp, rest[0], (rest[1] || "").split(",")); await sleep(500);
  } else if (cmd === "click") {
    const [x, y] = rest.map(Number);
    for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await sleep(500);
  } else if (cmd === "rclick") {
    const [x, y] = rest.map(Number);
    for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "right", clickCount: 1 });
    await sleep(600);
  } else if (cmd === "type") {
    await cdp.send("Input.insertText", { text: rest[0] }); await sleep(300);
  } else if (cmd === "eval") {
    console.log(JSON.stringify(await evalIn(cdp, rest[0]), null, 1));
  } else if (cmd === "notifications") {
    console.log(JSON.stringify(await evalIn(cdp, `[...document.querySelectorAll('.notification-list-item-message, .notifications-toasts .monaco-list-row')].map(e=>e.textContent)`)));
  }
} finally { cdp.close(); }
