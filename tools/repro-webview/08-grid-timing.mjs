// Times the grid editor on a big file in the isolated test instance (tools/dev-instance).
//
//   DEV_INSTANCE=<name> DEV_CDP_PORT=<port> DEV_INSPECT_PORT=<port> \
//     node tools/repro-webview/08-grid-timing.mjs <absolute file> [--paste-rows N] [--text <first-cell-text>]
//
// Opens the file with VS Code's default editor (the grid editor for *.grid.json / *.grid.csv) and reports:
//   open      ms from the open command to the first cell holding <first-cell-text> (default "item-1") on screen
//   edit      ms from the Enter that commits a typed cell edit to the document change in the extension host
//   delete    ms from Delete on a 3-row range (label .. note) to the last document change, and the number of changes
//             (one per action is right)
//   paste     ms from Ctrl+V of an N x 2 TSV block (default 1000 rows) to the last document change, and the count
// Times are wall clock (Date.now) in the webview and the extension host on the same machine.
// Input is real CDP mouse and keyboard input into the webview frame. The file is edited; use a copy. The edits stay
// unsaved; the script reverts the file and closes its editor at the end.
import { connect, listTargets } from "../dev-instance/cdp.mjs";
import { connectPanelTarget, evaluateInPanel } from "../dev-instance/webview-panel.mjs";
import { withExtensionApi } from "../dev-instance/extension-host.mjs";
import { evalInExtHost, evalInExtHostDetailed } from "../dev-instance/cdp.mjs";
import { cdpPort, inspectPort, sleep } from "../dev-instance/config.mjs";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a));
const flag = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const pasteRows = Number(flag("paste-rows", "1000"));
const firstText = flag("text", "item-1");
if (!file) { console.error("usage: 08-grid-timing.mjs <absolute file> [--paste-rows N] [--text T]"); process.exit(2); }

const host = (expr) => evalInExtHostDetailed(inspectPort, withExtensionApi(expr), 120_000).then((r) => r.value, (error) => {
    throw new Error(`extension host: ${error.message} (${expr.slice(0, 60)})`);
});
// Plain read of a host global: no API lookup and no awaited promise, so a host busy applying a big edit cannot fail it.
const hostRead = async (expr) => {
    for (let attempt = 0; ; attempt++) {
        try { return await evalInExtHost(inspectPort, expr); } catch (error) { if (attempt > 20) throw error; await sleep(250); }
    }
};
const webviewIds = async () => new Set((await listTargets(cdpPort)).filter((t) => t.type === "iframe" && t.url.startsWith("vscode-webview://")).map((t) => t.id));

const before = await webviewIds();
const t0 = Date.now();
await host(`vscode.commands.executeCommand("vscode.open", vscode.Uri.file(${JSON.stringify(file)})).then(() => "ok")`);

let panel;
for (let deadline = Date.now() + 120_000; !panel && Date.now() < deadline;) {
    for (const t of await listTargets(cdpPort)) {
        if (t.type !== "iframe" || !t.url.startsWith("vscode-webview://") || before.has(t.id) || t.url.includes("webviewView")) continue;
        try { panel = await connectPanelTarget(t, 10_000); panel.target = t; break; } catch { /* frame not ready */ }
    }
    if (!panel) await sleep(50);
}
if (!panel) throw new Error("no new grid webview appeared");

const inPage = (fn, a = {}, ms = 120_000) => evaluateInPanel(panel, fn, a, ms).catch((error) => {
    throw new Error(`webview: ${error.message} (${String(fn).slice(0, 60)})`);
});

const openedAt = await inPage(({ text }) => new Promise((resolve) => {
    const find = () => [...document.querySelectorAll("div,span,td")].find((el) => el.childElementCount === 0 && el.textContent === text);
    const tick = () => (find() ? resolve(Date.now()) : requestAnimationFrame(tick));
    tick();
}), { text: firstText }, 180_000);
console.log(`open      ${openedAt - t0} ms`);
await sleep(1500);

await host(`{ globalThis.__gridTiming = []; globalThis.__gridTimingSub?.dispose();
    globalThis.__gridTimingSub = vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.fsPath.toLowerCase() === vscode.Uri.file(${JSON.stringify(file)}).fsPath.toLowerCase() && e.contentChanges.length) globalThis.__gridTiming.push(Date.now());
    }); "ok" }`);
await inPage(() => {
    window.__timing = { keys: [] };
    addEventListener("keydown", (e) => window.__timing.keys.push({ key: e.key, t: Date.now() }), true);
    return true;
});

const cellRect = (text) => inPage(({ text }) => {
    const el = [...document.querySelectorAll("div,span,td")].find((e) => e.childElementCount === 0 && e.textContent === text);
    if (!el) return null;
    const r = (el.closest("[role=gridcell]") ?? el).getBoundingClientRect();
    return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2, w: r.width, h: r.height };
}, { text });

const send = (method, params) => panel.client.send(method, params, 120_000);
const click = async (x, y, modifiers = 0) => {
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, modifiers });
};
const key = async (k, code, keyCode, modifiers = 0) => {
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: keyCode, modifiers });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: keyCode, modifiers });
};
const waitPosts = async (from, quietMs = 1500, maxMs = 300_000) => {
    const start = Date.now();
    let last = -1, lastChange = Date.now();
    while (Date.now() - start < maxMs) {
        const n = await hostRead("globalThis.__gridTiming.length");
        if (n !== last) { last = n; lastChange = Date.now(); }
        if (n > from && Date.now() - lastChange > quietMs) break;
        await sleep(100);
    }
    const timing = await inPage(() => window.__timing);
    timing.posts = await hostRead("globalThis.__gridTiming.slice()");
    return timing;
};
const typeText = async (text) => {
    for (const c of text) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", key: c, text: c, code: `Key${c.toUpperCase()}`, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key: c, code: `Key${c.toUpperCase()}`, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) });
    }
};
const lastKey = (timing, name) => [...timing.keys].reverse().find((k) => k.key === name)?.t;

// Edit: focus the first cell, type, commit with Enter.
const r1 = await cellRect(firstText);
if (!r1) throw new Error(`cell ${firstText} not found`);
await click(r1.x, r1.y);
await sleep(300);
await typeText("edited");
await sleep(200);
await key("Enter", "Enter", 13);
let timing = await waitPosts(0);
console.log(`edit      ${(timing.posts[0] - lastKey(timing, "Enter")).toFixed(0)} ms  (${timing.posts.length} change)`);
let postsBefore = timing.posts.length;

// Range delete: rows item-3 .. item-5, from the label column to the note column.
const r2 = await cellRect("item-3");
const r2end = await cellRect("note 4");
if (r2 && r2end) {
    await click(r2.x, r2.y);
    await sleep(200);
    await click(r2end.x, r2end.y, 8);
    await sleep(200);
    await key("Delete", "Delete", 46);
    timing = await waitPosts(postsBefore);
    const posts = timing.posts.slice(postsBefore);
    console.log(`delete    ${(posts.at(-1) - lastKey(timing, "Delete")).toFixed(0)} ms  (${posts.length} changes)`);
    postsBefore = timing.posts.length;
} else console.log("delete    skipped (item-3 or note 4 not visible)");

// Paste an N x 2 TSV block at the focused cell.
const tsv = Array.from({ length: pasteRows }, (_, i) => `pasted-${i}\t${i}`).join("\n");
await host(`vscode.env.clipboard.writeText(${JSON.stringify(tsv)}).then(() => "ok")`);
const r3 = await cellRect("item-10") ?? r1;
await click(r3.x, r3.y);
await sleep(200);
await key("v", "KeyV", 86, 2);
timing = await waitPosts(postsBefore, 2000);
const pastePosts = timing.posts.slice(postsBefore);
console.log(pastePosts.length
    ? `paste     ${(pastePosts.at(-1) - lastKey(timing, "v")).toFixed(0)} ms  (${pastePosts.length} changes, ${pasteRows} x 2 cells)`
    : "paste     no change");
await host(`{ globalThis.__gridTimingSub?.dispose(); "ok" }`);

panel.close();
// Leave nothing dirty behind: revert the copy and close its editor (it is the active editor).
await host(`vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor").then(() => "ok")`);
process.exit(0);
