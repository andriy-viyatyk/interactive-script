import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..') // C:\projects\interactive-script;
export const cdpPort = Number(process.env.DEV_CDP_PORT ?? 9343);
export const inspectPort = Number(process.env.DEV_INSPECT_PORT ?? 9344);
export const instanceDir = path.join(repoRoot, '.vscode-test', 'dev-instance-' + (process.env.DEV_INSTANCE ?? 'a'));
export const userDataDir = path.join(instanceDir, 'user');
export const extensionsDir = path.join(instanceDir, 'ext');
export const stateFile = path.join(instanceDir, 'state.json');
export const screenshotsDir = path.join(instanceDir, 'screenshots');
export const defaultWorkspace = repoRoot;
export const fallbackWorkspace = path.join(instanceDir, 'workspace');
export const restrictedWorkspace = path.join(repoRoot, 'tools', 'dev-instance', 'fixtures', 'restricted');
export const readyTimeoutMs = 60_000;
export const extensionId = 'andriy-viyatyk.interactive-script';
export const channelName = 'Script UI';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Parses `--key value` / `--flag` args. Returns { flags, positional }. */
export function parseArgs(args, valueFlags = []) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      flags[key] = valueFlags.includes(key) ? args[++i] : true;
    } else {
      positional.push(a);
    }
  }
  return { flags, positional };
}
