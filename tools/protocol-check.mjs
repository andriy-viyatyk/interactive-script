// Check the protocol literals without loading TypeScript or executing either client library.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sources = [
    {
        label: "shared TypeScript",
        file: "shared/protocol.ts",
        pattern: /^\s*export\s+const\s+PROTOCOL_VERSION\s*=\s*([^;]+);\s*$/gm,
    },
    {
        label: "Python library",
        file: "interactive-script-py/interactive_script_py/command.py",
        pattern: /^\s*PROTOCOL_VERSION\s*=\s*(.*?)\s*$/gm,
    },
    {
        label: "PowerShell library",
        file: "powershell_demo/interactive-script-ps.ps1",
        pattern: /^\s*\$script:PROTOCOL_VERSION\s*=\s*(.*?)\s*$/gim,
    },
];

let expected;
let failed = false;
for (const source of sources) {
    const fullPath = path.join(root, source.file);
    let text;
    try {
        text = fs.readFileSync(fullPath, "utf8");
    } catch (error) {
        console.error(`${source.file}: cannot read protocol value: ${error.message}`);
        failed = true;
        continue;
    }
    const matches = [...text.matchAll(source.pattern)];
    if (matches.length !== 1) {
        console.error(`${source.file}: expected exactly one protocol assignment; found ${matches.length}.`);
        failed = true;
        continue;
    }
    const literal = matches[0][1].trim();
    if (!/^\d+$/.test(literal)) {
        console.error(`${source.file}: protocol value must be one integer literal; found ${JSON.stringify(literal)}.`);
        failed = true;
        continue;
    }
    const value = Number(literal);
    console.log(`${source.file}: protocol ${value}`);
    if (expected === undefined) expected = value;
    else if (value !== expected) {
        console.error(`${source.file}: protocol ${value} does not match shared/protocol.ts (${expected}).`);
        failed = true;
    }
}

if (failed) process.exitCode = 1;
else console.log(`Protocol versions match: ${expected}.`);
