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
const bridgeKey = Object.keys(manifest).find((key) => manifest[key].src === "src/react-root.tsx");
const entryDynamicKeys = new Set(entry.dynamicImports ?? []);
const viewKeys = [...entryDynamicKeys].filter((key) => key !== bridgeKey);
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
            if (entryDynamicKeys.has(dynamicKey) || visited.has(dynamicKey)) continue;
            const closure = staticClosure(dynamicKey);
            for (const file of closure.files) if (!loadedFiles.has(file)) found.add(file);
            for (const closureKey of closure.keys) pending.push(closureKey);
        }
    }
    return found;
}

const entryClosure = staticClosure(entryKey);
const bridgeClosure = bridgeKey ? staticClosure(bridgeKey) : undefined;
const entryFiles = entryClosure.files;
const entryKeys = entryClosure.keys;
const entryTotal = total(entryFiles);
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const views = [];

for (const viewKey of viewKeys) {
    const viewClosure = staticClosure(viewKey);
    const isReact = Boolean(bridgeClosure && (
        viewClosure.keys.has(bridgeKey) ||
        [...viewClosure.keys].some((key) => !entryKeys.has(key) && bridgeClosure.keys.has(key))
    ));
    const loadedFiles = new Set([...entryFiles, ...viewClosure.files]);
    if (isReact && bridgeClosure) for (const file of bridgeClosure.files) loadedFiles.add(file);
    const ownFiles = [...loadedFiles].filter((file) => !entryFiles.has(file));
    const ownTotal = total(ownFiles);
    const delayedFrom = new Set(viewClosure.keys);
    if (isReact && bridgeClosure) for (const key of bridgeClosure.keys) delayedFrom.add(key);
    const later = laterFiles(delayedFrom, loadedFiles);
    const laterTotal = total(later);
    views.push({
        view: viewKey,
        bridge: isReact ? "react" : "vanilla",
        loadGz: kb(total(loadedFiles).gz),
        loadRaw: kb(total(loadedFiles).raw),
        ownGz: kb(ownTotal.gz),
        laterGz: kb(laterTotal.gz),
        files: ownFiles,
        later: [...later],
    });
}

const assetDirectory = path.join(media, "assets");
if (!fs.existsSync(assetDirectory)) fail(`Built assets directory is missing: ${assetDirectory}.`);
const allFiles = fs.readdirSync(assetDirectory).map((file) => `assets/${file}`);
const allTotal = total(allFiles);
const result = {
    entry: { gz: kb(entryTotal.gz), raw: kb(entryTotal.raw), files: [...entryFiles] },
    views,
    allAssets: { gz: kb(allTotal.gz), raw: kb(allTotal.raw), count: allFiles.length },
};

if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));
else {
    console.log(`entry                      ${String(result.entry.gz).padStart(7)} KB gz  (${result.entry.raw} KB raw)`);
    for (const view of views) {
        const later = view.laterGz ? `, +${view.laterGz} later` : "";
        console.log(`${view.view.padEnd(26)} ${String(view.loadGz).padStart(7)} KB gz  (own ${view.ownGz}, ${view.bridge}${later})`);
    }
    console.log(`all assets (${result.allAssets.count} files)      ${String(result.allAssets.gz).padStart(7)} KB gz  (${result.allAssets.raw} KB raw)`);
}
