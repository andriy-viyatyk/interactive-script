// Runs all-members.ps1 against the pre-EPIC-003 PowerShell library (`git show 211be90:powershell_demo/interactive-script-ps.ps1` saved as tools/repro/.compat/interactive-script-ps-head.ps1) and the current one and compares the commands they
// write (commandId removed). Hello commands are dropped from both streams because the old file never sends one.
// Every command that expects a reply gets {result: "ok"}.
// usage: node tools/repro/ps-parity/ps-parity.mjs [oldLib] [newLib]
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const oldLib = path.resolve(process.argv[2] ?? path.join(root, "tools/repro/.compat/interactive-script-ps-head.ps1"));
const newLib = path.resolve(process.argv[3] ?? path.join(root, "powershell_demo/interactive-script-ps.ps1"));
const prefix = "[>-command-<]";
const replies = /^(input|inline|file)\./;

/** Sorts object keys so that property order (irrelevant on the wire) does not count as a difference. */
function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
    return value;
}

function run(lib) {
    return new Promise((resolve) => {
        const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(here, "all-members.ps1")],
            { env: { ...process.env, PS_LIB: lib }, stdio: ["pipe", "pipe", "pipe"] });
        const commands = [], other = [];
        let buf = "", err = "";
        child.stdout.setEncoding("utf8");
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (d) => { err += d; });
        child.stdout.on("data", (d) => {
            buf += d;
            const lines = buf.split(/\r?\n/);
            buf = lines.pop();
            for (const line of lines) {
                if (!line.startsWith(prefix)) { if (line.trim()) other.push(line); continue; }
                const msg = JSON.parse(line.slice(prefix.length));
                if (msg.command === "hello") continue;
                const { commandId, ...rest } = msg;
                commands.push(JSON.stringify(canonical(rest)));
                if (replies.test(msg.command)) child.stdin.write(`${prefix} ${JSON.stringify({ command: msg.command, commandId, data: { ...(msg.data ?? {}), result: /date/.test(msg.command) ? "2025-01-02T03:04:05.000Z" : "ok" } })}\n`);
            }
        });
        const timer = setTimeout(() => { child.kill(); resolve({ commands, other, err: err + "\nTIMEOUT", code: null }); }, 60000);
        child.on("exit", (code) => { clearTimeout(timer); resolve({ commands, other, err, code }); });
    });
}

const a = await run(oldLib), b = await run(newLib);
console.log(`old: ${a.commands.length} commands, exit ${a.code}; new: ${b.commands.length} commands, exit ${b.code}`);
if (a.err.trim()) console.log("old stderr:\n" + a.err.trim());
if (b.err.trim()) console.log("new stderr:\n" + b.err.trim());
if (a.other.join("\n") !== b.other.join("\n")) console.log("plain output differs:\n old: " + JSON.stringify(a.other) + "\n new: " + JSON.stringify(b.other));
/**
 * The one intended difference (see tools/repro/compat/README.md): the old file sent a single checkbox item as a bare
 * object, the current one sends a one-element array. Any other difference fails.
 */
function isExpectedDifference(oldLine, newLine) {
    if (!oldLine || !newLine) return false;
    const oldCommand = JSON.parse(oldLine), newCommand = JSON.parse(newLine);
    const oldItems = oldCommand.data?.items, newItems = newCommand.data?.items;
    if (oldCommand.command !== "input.checkboxes" || newCommand.command !== "input.checkboxes") return false;
    if (Array.isArray(oldItems) || !oldItems || !Array.isArray(newItems) || newItems.length !== 1) return false;
    const oldWithArrayItems = JSON.stringify(canonical({ ...oldCommand, data: { ...oldCommand.data, items: [oldItems] } }));
    return oldWithArrayItems === newLine;
}

let diffs = 0, expected = 0;
for (let i = 0; i < Math.max(a.commands.length, b.commands.length); i++) {
    if (a.commands[i] === b.commands[i]) continue;
    if (isExpectedDifference(a.commands[i], b.commands[i])) {
        expected++;
        continue;
    }
    diffs++;
    console.log(`#${i}\n old: ${a.commands[i]}\n new: ${b.commands[i]}`);
}
if (expected) console.log(`${expected} expected difference(s): single checkbox item sent as a one-element array`);
console.log(diffs ? `${diffs} differing commands` : "no unexpected differences");
process.exitCode = diffs || a.code !== 0 || b.code !== 0 ? 1 : 0;
