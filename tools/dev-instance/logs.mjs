import fs from 'node:fs';
import path from 'node:path';
import { connect, listTargets } from './cdp.mjs';
import { channelName, extensionId, inspectPort, parseArgs, sleep, userDataDir } from './config.mjs';

function newestChild(dir) {
  if (!fs.existsSync(dir)) {
    return null;
  }
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ p: path.join(dir, e.name), t: fs.statSync(path.join(dir, e.name)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return entries[0]?.p ?? null;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(p, out);
    } else {
      out.push(p);
    }
  }
  return out;
}

const lineRe = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?)\s+\[(\w+)\]/;

/** Picks lines at error/warning level (with their continuation lines) from a log file. */
function severeLines(file, sinceMs) {
  const result = [];
  let keep = false;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = lineRe.exec(line);
    if (m) {
      const level = m[2].toLowerCase();
      const ts = Date.parse(m[1].replace(' ', 'T'));
      keep = (level === 'error' || level === 'warning' || level === 'warn') && (!sinceMs || ts >= sinceMs);
    }
    if (keep && line) {
      result.push(line);
    }
  }
  return result;
}

function parseSince(value) {
  if (!value) {
    return 0;
  }
  if (/^\d+$/.test(value)) {
    return Date.now() - Number(value) * 60_000;
  }
  const t = Date.parse(value);
  if (Number.isNaN(t)) {
    throw new Error(`bad --since value: ${value}`);
  }
  return t;
}

async function consoleSnapshot() {
  const targets = await listTargets(inspectPort);
  const target = targets.find((t) => t.type === 'node');
  if (!target) {
    throw new Error('no extension host inspector target');
  }
  const client = await connect(target.webSocketDebuggerUrl);
  const events = [];
  client.on('Runtime.consoleAPICalled', (p) => events.push(p));
  await client.send('Runtime.enable');
  await sleep(1000);
  client.close();
  console.log(`--- console (replayed snapshot, ${events.length} entries)`);
  for (const ev of events) {
    const text = ev.args
      .map((a) => (a.value !== undefined ? String(a.value) : (a.description ?? a.type)))
      .join(' ');
    const frame = ev.stackTrace?.callFrames?.[0];
    const where = frame ? ` (${path.basename(frame.url)}:${frame.lineNumber + 1})` : '';
    console.log(`[${ev.type}] ${text}${where}`);
  }
}

export async function logs(args) {
  const { flags } = parseArgs(args, ['tail', 'since']);
  const tail = flags.tail ? Number(flags.tail) : 100;
  const sinceMs = parseSince(flags.since);

  const launchDir = newestChild(path.join(userDataDir, 'logs'));
  if (!launchDir) {
    throw new Error(`no logs under ${path.join(userDataDir, 'logs')}; has the instance ever started?`);
  }
  const windowDir = fs
    .readdirSync(launchDir)
    .filter((n) => n.startsWith('window'))
    .map((n) => path.join(launchDir, n))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  console.log(`--- log dir ${launchDir}`);
  if (!windowDir) {
    console.log('(no window logs yet)');
  } else {
    const files = walk(windowDir);
    const sources = files.filter((f) => /[\\/](exthost\.log|renderer\.log)$/.test(f));
    const out = [];
    for (const f of sources) {
      const lines = flags.all
        ? fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean)
        : severeLines(f, sinceMs);
      for (const l of lines) {
        out.push(`${path.basename(f)}: ${l}`);
      }
    }
    console.log(`--- errors/warnings (exthost.log, renderer.log): ${out.length} lines${flags.all ? ' (all)' : ''}`);
    console.log(out.slice(-tail).join('\n'));

    const channelFiles = files.filter(
      (f) => f.includes(extensionId) || path.basename(f).includes(channelName),
    );
    for (const f of channelFiles) {
      const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean);
      console.log(`--- ${path.relative(windowDir, f)} (last ${Math.min(tail, lines.length)})`);
      console.log(lines.slice(-tail).join('\n'));
    }
    if (channelFiles.length === 0) {
      console.log(`--- no channel log for "${channelName}" (extension not activated, or no output channel yet)`);
    }
  }

  if (flags.console) {
    await consoleSnapshot();
  }
}
