// Small CDP driver for dev instance "b". Usage:
//   node cdp-tool.mjs open <workspace-relative path>     Ctrl+P, type, Enter (workbench page)
//   node cdp-tool.mjs keys <target-substr|wb> <key>[,<key>...]   send keys (e.g. Enter, Escape, F2, ctrl+s, text:abc)
//   node cdp-tool.mjs eval <target-substr> <js>           eval in the first matching frame (webviews: inner "active-frame")
import { connect, listTargets } from "../dev-instance/cdp.mjs";
const port = Number(process.env.DEV_CDP_PORT ?? 9363);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [cmd, a1, ...rest] = process.argv.slice(2);
const targets = await listTargets(port);
const wb = targets.find((t) => t.type === "page" && t.url.includes("workbench.html"));
async function withTarget(sub, fn) {
  const t = !sub || sub === "wb" ? wb : targets.filter((x) => x.url.includes(sub) && x.webSocketDebuggerUrl).pop();
  if (!t) throw new Error("no target " + sub);
  const c = await connect(t.webSocketDebuggerUrl);
  try { return await fn(c); } finally { c.close(); }
}
const keyDefs = { Enter: [13, "Enter"], Escape: [27, "Escape"], F2: [113, "F2"], Delete: [46, "Delete"], Insert: [45, "Insert"], ArrowDown: [40, "ArrowDown"], ArrowRight: [39, "ArrowRight"], ArrowUp: [38, "ArrowUp"], Backspace: [8, "Backspace"], Tab: [9, "Tab"], p: [80, "KeyP"], s: [83, "KeyS"], z: [90, "KeyZ"], a: [65, "KeyA"], c: [67, "KeyC"], v: [86, "KeyV"] };
async function key(c, spec) {
  if (spec.startsWith("text:")) { await c.send("Input.insertText", { text: spec.slice(5) }); return; }
  const parts = spec.split("+"); const k = parts.pop(); const ctrl = parts.includes("ctrl"); const shift = parts.includes("shift");
  const [code, codeName] = keyDefs[k] ?? [k.toUpperCase().charCodeAt(0), "Key" + k.toUpperCase()];
  const modifiers = (ctrl ? 2 : 0) | (shift ? 8 : 0);
  const base = { windowsVirtualKeyCode: code, code: codeName, key: k.length === 1 ? k : k, modifiers };
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
}
if (cmd === "open") {
  await withTarget("wb", async (c) => {
    await key(c, "ctrl+p"); await sleep(600);
    await c.send("Input.insertText", { text: a1 }); await sleep(1200);
    await key(c, "Enter"); await sleep(2500);
  });
} else if (cmd === "keys") {
  await withTarget(a1, async (c) => { for (const k of rest.join(" ").split(",")) { await key(c, k); await sleep(250); } });
} else if (cmd === "eval") {
  const r = await withTarget(a1, (c) => c.send("Runtime.evaluate", { expression: rest.join(" "), awaitPromise: true, returnByValue: true }));
  console.log(JSON.stringify(r.result?.value ?? r.exceptionDetails?.exception?.description, null, 1));
} else if (cmd === "list") {
  for (const t of targets) console.log(t.type, t.url.slice(0, 160));
}
if (cmd === "click") {
  const [x, y] = a1.split(",").map(Number); const clickCount = Number(rest[0] ?? 1);
  await withTarget("wb", async (c) => {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await c.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount });
    }
  });
}
