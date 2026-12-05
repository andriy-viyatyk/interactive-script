import { logs } from './logs.mjs';
import { evaluate } from './eval.mjs';
import { restart } from './restart.mjs';
import { screenshot } from './screenshot.mjs';
import { start } from './start.mjs';
import { status } from './status.mjs';
import { stop } from './stop.mjs';
import { answerDialog, evaluateHost, lowLevel, openFile, readPanel, runFile, stopScript, UsageError } from './script-ui.mjs';

const usage = `Usage: node tools/dev-instance/index.mjs <command> [options]

  start [--workspace <dir> | --restricted] [--extension <dir> ...] [--no-extension | --vsix <path>] [--fresh] [--build] [--timeout <s>]
  stop
  restart [--hard] [--build]        reload window (default) or stop + start; hard restart retains VSIX mode
  status
  screenshot [out.png] [--clip x,y,w,h]
  eval [--list] [--target <url-substring>] '<js>'
  eval --target <url-substring> --cdp <Input.insertText|Input.dispatchKeyEvent> --params '<JSON object>'
  logs [--tail N] [--since <ISO|minutes>] [--all] [--console]
  open <file> [--timeout <seconds>]
  run <file> [--separate] [--timeout <seconds>]
  panel [--separate <file>] [--tail <N>] [--json] [--timeout <seconds>]
  answer --button <label> [--text <text> | --check <label>=<on|off>... | --radio <label> | --date <YYYY-MM-DD> | --select <label> | --record <cell-text>] [--separate <file>] [--timeout <seconds>]
  script-stop [--separate <file>] [--timeout <seconds>]
  exthost-eval '<js>' [--json] [--timeout <seconds>]
  palette <command> | key <Key> [ctrl,shift] | click <x> <y> | rclick <x> <y> | type <text> | notifications

Default ports: CDP 9343, inspector 9344; override with DEV_CDP_PORT / DEV_INSPECT_PORT and isolate with DEV_INSTANCE.
Commands that act wait for observable effects. Timeout defaults to 20 seconds. Exit codes: 0 success, 1 failure/timeout,
2 usage. Ambiguous selectors fail. Panel reads virtualized rendered rows; --tail N reads the last N rows.
Inspector evaluation executes JavaScript in the extension host. Undefined results print as "undefined" (JSON: {"type":"undefined"}).
--restricted copies the dedicated fixture to a unique OS temp folder and keeps workspace trust enabled; it cannot be combined with --workspace.
Repeat --extension <dir> to load additional development extensions beside this repository. It cannot be combined with --no-extension or --vsix; hard restart preserves the extra paths and creates a fresh restricted workspace.
Low-level palette/key/click/type commands confirm dispatch only; open, run, answer and script-stop wait for their effects.`;

const commands = { start, stop, restart, status, screenshot, logs, eval: evaluate,
  open: openFile, run: runFile, panel: readPanel, answer: answerDialog, 'script-stop': stopScript,
  'exthost-eval': evaluateHost, palette: lowLevel, key: lowLevel, click: lowLevel,
  rclick: lowLevel, type: lowLevel, notifications: lowLevel };

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    console.error(`Node >= 22 required (found ${process.versions.node})`);
    process.exit(1);
  }
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(usage);
    process.exit(cmd ? 0 : 2);
  }
  const fn = commands[cmd];
  if (!fn) {
    console.error(`unknown command: ${cmd}\n\n${usage}`);
    process.exit(2);
  }
  try {
    await fn(['palette','key','click','rclick','type','notifications'].includes(cmd) ? [cmd, ...rest] : rest);
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exitCode = e instanceof UsageError ? 2 : 1;
  }
}

main();
