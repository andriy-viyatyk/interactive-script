import { logs } from './logs.mjs';
import { evaluate } from './eval.mjs';
import { restart } from './restart.mjs';
import { screenshot } from './screenshot.mjs';
import { start } from './start.mjs';
import { status } from './status.mjs';
import { stop } from './stop.mjs';

const usage = `Usage: node tools/dev-instance/index.mjs <command> [options]

  start [--workspace <dir>] [--no-extension] [--fresh] [--build] [--timeout <s>]
  stop
  restart [--hard] [--build]        reload window (default) or stop + start
  status
  screenshot [out.png] [--clip x,y,w,h]
  eval [--list] [--target <url-substring>] '<js>'
  logs [--tail N] [--since <ISO|minutes>] [--all] [--console]


Exit codes: 0 ok, 1 failure, 2 usage.`;

const commands = { start, stop, restart, status, screenshot, logs, eval: evaluate };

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
    await fn(rest);
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exitCode = 1;
  }
}

main();
