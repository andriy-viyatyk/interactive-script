// Long-log timing in the isolated test instance (EPIC-009).
//
//   DEV_INSTANCE=... DEV_CDP_PORT=... DEV_INSPECT_PORT=... node tools/repro-webview/09-long-log.mjs [count]
//
// Clears the Script UI panel, installs a long-task observer in the panel's webview, runs tools/repro/long-log.js
// (count plain log lines, then "LAST LINE"), and reports the time from starting the run until the first line and until
// "LAST LINE" are rendered (includes the script's own start-up), plus the longest and total long tasks in that window. The panel must be open (run any script once).
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sleep } from '../dev-instance/config.mjs';
import { evaluateInPanel, withPanel } from '../dev-instance/webview-panel.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const count = Number(process.argv[2] ?? 10000);
const tool = path.join(repoRoot, 'tools', 'dev-instance', 'index.mjs');
const fixture = path.join(repoRoot, 'tools', 'repro', 'long-log.js');
const selector = { file: null, separate: false };

execFileSync(process.execPath, [tool, 'exthost-eval',
    'vscode.commands.executeCommand("interactiveScript.call", "panel.clear()")'], { stdio: 'ignore' });
await sleep(500);

await withPanel(selector, panel => evaluateInPanel(panel, () => {
    const state = { start: performance.now(), firstLine: 0, done: 0, lastFrame: performance.now(), maxFrameGap: 0, longest: 0, total: 0, tasks: 0 };
    window.__longLog = state;
    const observer = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
            if (state.done) continue;
            state.longest = Math.max(state.longest, entry.duration);
            state.total += entry.duration;
            state.tasks++;
        }
    });
    observer.observe({ type: 'longtask' });
    const probe = () => {
        const now = performance.now();
        state.maxFrameGap = Math.max(state.maxFrameGap, now - state.lastFrame);
        state.lastFrame = now;
        const text = document.body.innerText;
        if (!state.firstLine && /line \d+ x{40}/.test(text)) state.firstLine = performance.now();
        if (text.includes('LAST LINE')) {
            state.done = performance.now();
            observer.disconnect();
            return;
        }
        requestAnimationFrame(probe);
    };
    requestAnimationFrame(probe);
    return true;
}));

execFileSync(process.execPath, [tool, 'run', fixture, '--timeout', '60'], {
    stdio: 'inherit',
    env: { ...process.env, LONG_LOG_COUNT: String(count) },
});

const deadline = Date.now() + 120_000;
let result;
while (Date.now() < deadline) {
    try {
        result = await withPanel(selector, panel => evaluateInPanel(panel, () => window.__longLog, {}, 30_000), 30_000);
    } catch {
        // The panel can be too busy to answer while it renders; ask again.
    }
    if (result?.done) break;
    await sleep(250);
}
if (!result?.done) {
    console.error('FAIL: "LAST LINE" was not rendered within 120 s');
    process.exit(1);
}
console.log(`${count} lines: run → first line ${(result.firstLine - result.start).toFixed(0)} ms, ` +
    `run → LAST LINE rendered ${(result.done - result.start).toFixed(0)} ms; ` +
    `largest frame gap ${result.maxFrameGap.toFixed(0)} ms; long tasks ${result.tasks}, longest ${result.longest.toFixed(0)} ms, total ${result.total.toFixed(0)} ms`);
