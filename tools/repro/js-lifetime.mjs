import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const commandPrefix = "[>-command-<] ";
/** Matches a command line whose command is `name` (log lines between dialogs are skipped). */
const isCommand = (name) => (line) => line.startsWith(commandPrefix) && JSON.parse(line.slice(commandPrefix.length)).command === name;
const timeoutMs = 5000;

function launch(file, args = []) {
    const child = spawn(process.execPath, [path.join(here, file), ...args], {
        cwd: here,
        stdio: ["pipe", "pipe", "pipe"],
    });
    const lines = [];
    const waiters = [];
    let stdout = "";
    let stderr = "";
    let partial = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
        stdout += chunk;
        partial += chunk;
        const parts = partial.split(/\r?\n/);
        partial = parts.pop();
        lines.push(...parts);
        for (const wake of waiters.splice(0)) wake();
    });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    let cursor = 0;
    const exited = new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code, signal) => resolve({ code, signal }));
    });
    async function waitLine(predicate, label) {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            while (cursor < lines.length) {
                const line = lines[cursor++];
                if (predicate(line)) return line;
            }
            if (child.exitCode !== null) throw new Error(`${file} exited before ${label}: ${stdout}\n${stderr}`);
            await Promise.race([
                new Promise((resolve) => waiters.push(resolve)),
                new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out waiting for ${label} in ${file}`)), Math.max(1, deadline - Date.now()))),
            ]);
        }
        throw new Error(`Timed out waiting for ${label} in ${file}`);
    }
    function commandFromLine(line) {
        assert.ok(line.startsWith(commandPrefix), `not a command line: ${line}`);
        return JSON.parse(line.slice(commandPrefix.length));
    }
    function send(message) {
        child.stdin.write(`${commandPrefix}${JSON.stringify(message)}\n`);
    }
    async function assertStillRunning(label) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        assert.equal(child.exitCode, null, `${file} exited while ${label} was outstanding`);
    }
    async function finish() {
        const result = await Promise.race([
            exited,
            new Promise((_, reject) => setTimeout(() => {
                child.kill();
                reject(new Error(`${file} timed out\n${stdout}\n${stderr}`));
            }, timeoutMs)),
        ]);
        assert.equal(result.code, 0, `${file} exited ${result.code} (${result.signal})\n${stdout}\n${stderr}`);
        return { stdout, stderr };
    }
    return { child, waitLine, commandFromLine, send, assertStillRunning, finish, get stdout() { return stdout; } };
}

async function runImport(file) {
    const run = launch(file);
    const output = await run.finish();
    assert.match(output.stdout, /import shape ok|progress aliases ok/);
    return output;
}

async function main() {
    await runImport("js-import-require.js");
    await runImport("js-import-esm.mjs");
    const tsOutput = await runImport("js-import-ts.ts");
    for (const [id, label] of [["new-spelling", "new complete"], ["old-spelling", "old complete"]]) {
        const updates = tsOutput.stdout.split(/\r?\n/).filter((line) => line.includes(`"commandId":"${id}"`));
        assert.ok(updates.some((line) => line.includes('"completed":true')), `${id}: no completed update`);
        assert.ok(updates.some((line) => line.includes(`"label":"${label}"`)), `${id}: no label update`);
    }

    {
        const run = launch("js-lifetime-log.js");
        const result = await run.finish();
        assert.ok(result.stdout.includes("FINAL-" + "x".repeat(256 * 1024) + "-END"), "large final output was truncated");
    }

    {
        const run = launch("js-lifetime-dialog.js");
        const first = run.commandFromLine(await run.waitLine(isCommand("input.confirm"), "first dialog"));
        const second = run.commandFromLine(await run.waitLine(isCommand("input.confirm"), "second dialog"));
        assert.equal(first.command, "input.confirm");
        assert.equal(second.command, "input.confirm");
        await run.assertStillRunning("two dialogs have no replies");
        run.send({ command: second.command, commandId: second.commandId, data: { result: "Second" } });
        run.send({ command: first.command, commandId: first.commandId, data: { result: "First" } });
        const third = run.commandFromLine(await run.waitLine(isCommand("input.confirm"), "dialog after idle"));
        await run.assertStillRunning("the later dialog has no reply");
        run.send({ command: third.command, commandId: third.commandId, data: { result: "Later" } });
        const result = await run.finish();
        assert.match(result.stdout, /concurrent answers: First,Second/);
        assert.match(result.stdout, /later answer: Later/);
        assert.match(result.stdout, /dialog fixture complete/);
    }

    {
        const run = launch("js-lifetime-subscription.js");
        const subscription = run.commandFromLine(await run.waitLine(isCommand("on.console.log"), "subscription command"));
        const dialog = run.commandFromLine(await run.waitLine(isCommand("input.confirm"), "dialog while subscribed"));
        assert.equal(subscription.command, "on.console.log");
        assert.equal(dialog.command, "input.confirm");
        await run.assertStillRunning("subscription and dialog are active");
        run.send({ command: subscription.command, commandId: subscription.commandId, isEvent: true, data: "injected event" });
        await run.waitLine((line) => line === "SUBSCRIPTION_REMOVED", "subscription removal while dialog is pending");
        await run.assertStillRunning("dialog remains pending after subscription removal");
        run.send({ command: dialog.command, commandId: dialog.commandId, data: { result: "Yes" } });
        const result = await run.finish();
        assert.match(result.stdout, /subscription received: injected event/);
        assert.match(result.stdout, /dialog while subscribed answered: Yes/);
        assert.match(result.stdout, /subscription fixture complete/);
    }

    {
        const run = launch("js-lifetime-eof.js");
        await run.waitLine(isCommand("input.confirm"), "EOF dialog request");
        run.child.stdin.end();
        const result = await run.finish();
        assert.doesNotMatch(result.stdout, /FALSE_SUCCESS_AFTER_EOF/);
    }

    console.log("JS import and lifetime repros passed");
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
