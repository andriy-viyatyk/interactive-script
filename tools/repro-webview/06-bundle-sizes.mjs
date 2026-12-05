#!/usr/bin/env node
// Comparable per-view sizes from Vite's manifest. Run after the webview build.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const media = path.join(root, "media");
const manifestPath = path.join(media, ".vite", "manifest.json");
if (!fs.existsSync(manifestPath)) fail(`No manifest at ${manifestPath}; run "npm run build" in webview-ui first.`);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
if (entries.length !== 1) fail(`Expected one Vite entry in ${manifestPath}, found ${entries.length}.`);
const entryKey = entries[0];
const entry = manifest[entryKey];
const dynamicKeys = new Set(entry.dynamicImports ?? []);
const viewKeys = [...dynamicKeys].filter((key) => {
    const source = manifest[key]?.src ?? key;
    return /^src\/views\/(?:output|grid-editor)\//.test(source);
});
if (viewKeys.length !== 2) fail(`Expected the output and grid-editor dynamic views, found ${viewKeys.length}: ${viewKeys.join(", ")}`);
const sizeCache = new Map();

function fail(message) {
    console.error(message);
    process.exit(1);
}

function addFile(files, file) {
    if (typeof file !== "string" || !file) fail(`Manifest contains an invalid file reference: ${String(file)}.`);
    files.add(file);
}

/** Collect the static manifest-key closure and its JS/CSS files. */
function staticClosure(key, keys = new Set(), files = new Set()) {
    if (keys.has(key)) return { keys, files };
    const chunk = manifest[key];
    if (!chunk) fail(`Manifest key "${key}" is referenced but missing.`);
    keys.add(key);
    addFile(files, chunk.file);
    for (const css of chunk.css ?? []) addFile(files, css);
    for (const imported of chunk.imports ?? []) staticClosure(imported, keys, files);
    return { keys, files };
}

function fileSize(file) {
    if (!sizeCache.has(file)) {
        const absolutePath = path.join(media, file);
        if (!fs.existsSync(absolutePath)) fail(`Manifest file "${file}" is missing at ${absolutePath}.`);
        const bytes = fs.readFileSync(absolutePath);
        sizeCache.set(file, { raw: bytes.length, gz: zlib.gzipSync(bytes, { level: 9 }).length });
    }
    return sizeCache.get(file);
}

function total(files) {
    let raw = 0;
    let gz = 0;
    for (const file of files) {
        const size = fileSize(file);
        raw += size.raw;
        gz += size.gz;
    }
    return { raw, gz };
}

function laterFiles(startKeys, loadedFiles) {
    const found = new Set();
    const visited = new Set();
    const pending = [...startKeys];
    while (pending.length) {
        const key = pending.pop();
        if (visited.has(key)) continue;
        visited.add(key);
        const chunk = manifest[key];
        if (!chunk) fail(`Manifest key "${key}" is referenced but missing.`);
        for (const dynamicKey of chunk.dynamicImports ?? []) {
            if (dynamicKeys.has(dynamicKey) || visited.has(dynamicKey)) continue;
            const closure = staticClosure(dynamicKey);
            for (const file of closure.files) if (!loadedFiles.has(file)) found.add(file);
            for (const closureKey of closure.keys) pending.push(closureKey);
        }
    }
    return found;
}

const entryClosure = staticClosure(entryKey);
const entryFiles = entryClosure.files;
const entryTotal = total(entryFiles);
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const views = [];

for (const viewKey of viewKeys) {
    const viewClosure = staticClosure(viewKey);
    const loadedFiles = new Set([...entryFiles, ...viewClosure.files]);
    const ownFiles = [...loadedFiles].filter((file) => !entryFiles.has(file));
    const startup = total(loadedFiles);
    const own = total(ownFiles);
    const later = laterFiles(viewClosure.keys, loadedFiles);
    const laterTotal = total(later);
    views.push({
        view: viewKey,
        startup: { raw: kb(startup.raw), gz: kb(startup.gz), files: loadedFiles.size },
        own: { raw: kb(own.raw), gz: kb(own.gz), files: ownFiles.length },
        later: { raw: kb(laterTotal.raw), gz: kb(laterTotal.gz), files: later.size },
    });
}

const entryCss = manifest["index.html"]?.css?.[0];
if (!entryCss) fail('Host CSS contract missing: manifest["index.html"].css[0] is not defined.');
if (!fs.existsSync(path.join(media, entryCss))) fail(`Host CSS contract broken: referenced CSS "${entryCss}" is missing.`);

const assetDirectory = path.join(media, "assets");
if (!fs.existsSync(assetDirectory)) fail(`Built assets directory is missing: ${assetDirectory}.`);
const allFiles = fs.readdirSync(assetDirectory).map((file) => `assets/${file}`);
const allTotal = total(allFiles);
const result = {
    entry: { gz: kb(entryTotal.gz), raw: kb(entryTotal.raw), files: [...entryFiles] },
    views,
    hostCss: entryCss,
    allAssets: { gz: kb(allTotal.gz), raw: kb(allTotal.raw), count: allFiles.length },
};

if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));
else {
    console.log(`entry                      ${String(result.entry.gz).padStart(7)} KB gz  (${result.entry.raw} KB raw)`);
    for (const view of result.views) {
        console.log(`${view.view.padEnd(34)} ${String(view.startup.gz).padStart(7)} KB gz / ${String(view.startup.raw).padStart(7)} KB raw startup (${view.startup.files} files)`);
        console.log(`${"".padEnd(34)} own ${view.own.gz} KB gz / ${view.own.raw} KB raw; later ${view.later.gz} KB gz / ${view.later.raw} KB raw (${view.later.files} files)`);
    }
    console.log(`host CSS contract           ${result.hostCss}`);
    console.log(`all assets (${result.allAssets.count} files)      ${String(result.allAssets.gz).padStart(7)} KB gz  (${result.allAssets.raw} KB raw)`);
}
