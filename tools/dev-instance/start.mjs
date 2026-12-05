import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import {
  cdpPort,
  defaultWorkspace,
  extensionsDir,
  fallbackWorkspace,
  inspectPort,
  instanceDir,
  parseArgs,
  readyTimeoutMs,
  repoRoot,
  restrictedWorkspace,
  userDataDir,
} from './config.mjs';
import { waitReady } from './ready.mjs';
import { commandLine, isAlive, killTree, portInUse, portOwner, readState, writeState } from './state.mjs';
import { stopInstance } from './stop.mjs';
import { resolveVscodeCli, resolveVscodeExe } from './vscode-exe.mjs';

const seededSettings = {
  'workbench.startupEditor': 'none',
  'security.workspace.trust.enabled': false,
  'telemetry.telemetryLevel': 'off',
  'update.mode': 'none',
  'extensions.autoUpdate': false,
  'window.restoreWindows': 'none',
  'workbench.tips.enabled': false,
  // Keep the Chat/Copilot secondary side bar out of board screenshots.
  'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'chat.disableAIFeatures': true,
  // samples/workspace sits inside this repo; don't prompt to open the parent git repository.
  'git.openRepositoryInParentFolders': 'never',
  // Modal dialogs (trust prompts) render in the workbench DOM, so CDP screenshots and clicks reach them.
  'window.dialogStyle': 'custom',
};

/** Settings forced on every start (not just seeded): Restricted Mode needs trust on, a normal start needs it off. */
export function forcedSettings(restricted) {
  return restricted
    ? { 'security.workspace.trust.enabled': true, 'security.workspace.trust.startupPrompt': 'never' }
    : { 'security.workspace.trust.enabled': false };
}

/** Launch args that depend on the mode: Restricted Mode must not pass --disable-workspace-trust. */
export function trustArgs(restricted) {
  return restricted ? [] : ['--disable-workspace-trust'];
}

/** Adds any missing seeded keys, then applies the forced ones; keeps other values already in the profile. */
function seedSettings(restricted) {
  const file = path.join(userDataDir, 'User', 'settings.json');
  let current = {};
  if (fs.existsSync(file)) {
    try {
      current = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return; // hand-edited with comments: leave it alone
    }
  }
  const merged = { ...seededSettings, ...current, ...forcedSettings(restricted) };
  if (JSON.stringify(merged) === JSON.stringify(current)) {
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(merged, null, 2));
}

function resolveWorkspace(requested) {
  if (requested) {
    return path.resolve(requested);
  }
  if (fs.existsSync(defaultWorkspace)) {
    return defaultWorkspace;
  }
  fs.mkdirSync(fallbackWorkspace, { recursive: true });
  return fallbackWorkspace;
}

/**
 * A fresh copy of the sample workspace at a never-seen path, so no earlier trust decision or trusted parent matches.
 * It lives in the OS temp folder, not under this repo: trust is inherited from trusted parent folders, and the repo
 * itself is usually trusted in the test profile.
 */
function createUntrustedWorkspace() {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'interactive-script-untrusted-'));
  fs.cpSync(restrictedWorkspace, target, { recursive: true });
  return target;
}

function collectRepeatedFlag(args, flag) {
  const values = [];
  const remaining = [];
  for (let index = 0; index < args.length; index++) {
    if (args[index] !== `--${flag}`) {
      remaining.push(args[index]);
      continue;
    }
    const value = args[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`--${flag} requires a directory`);
    values.push(path.resolve(value));
    index++;
  }
  for (const value of values) {
    if (!fs.existsSync(value) || !fs.statSync(value).isDirectory()) throw new Error(`Extension directory does not exist: ${value}`);
  }
  return { values, remaining };
}

function printSummary(state, hostPid) {
  console.log(`running pid=${state.pid} extHostPid=${hostPid}`);
  console.log(`cdp=http://127.0.0.1:${state.cdpPort} inspect=${state.inspectPort}`);
  if (state.restricted) {
    console.log(`restricted=true workspace=${state.workspace}`);
  } else {
    console.log(`workspace=${state.workspace}`);
  }
  console.log(`userDataDir=${state.userDataDir}`);
  console.log(`logs=${path.join(state.userDataDir, 'logs')}`);
  console.log(`mcp: chrome-devtools --browserUrl http://127.0.0.1:${state.cdpPort}`);
}

export async function start(args) {
  const vsixIndex = args.indexOf('--vsix');
  if (vsixIndex !== -1 && (!args[vsixIndex + 1] || args[vsixIndex + 1].startsWith('--'))) {
    throw new Error('--vsix requires a path');
  }
  const extensions = collectRepeatedFlag(args, 'extension');
  const { flags } = parseArgs(extensions.remaining, ['workspace', 'timeout', 'vsix']);
  if (flags.vsix === true || flags.vsix === '') {
    throw new Error('--vsix requires a path');
  }
  if (flags.vsix && flags['no-extension']) {
    throw new Error('--vsix cannot be combined with --no-extension');
  }
  if (extensions.values.length && (flags['no-extension'] || flags.vsix)) {
    throw new Error('--extension cannot be combined with --no-extension or --vsix');
  }
  if (flags.restricted && flags.workspace) throw new Error('--restricted cannot be combined with --workspace');
  const timeoutMs = flags.timeout ? Number(flags.timeout) * 1000 : readyTimeoutMs;

  const existing = readState();
  if (existing && isAlive(existing.pid) && (await portInUse(existing.cdpPort))) {
    if (flags.vsix) {
      throw new Error('stop the dev instance before starting with --vsix');
    }
    console.log('already running');
    const { hostPid } = await waitReady({ timeoutMs });
    printSummary(existing, hostPid);
    return;
  }

  for (const port of [cdpPort, inspectPort]) {
    if (await portInUse(port)) {
      const owner = portOwner(port);
      const cmd = owner ? commandLine(owner).slice(0, 200) : '';
      console.error(`port ${port} is already in use${owner ? ` by pid ${owner}: ${cmd}` : ''}`);
      process.exitCode = 1;
      return;
    }
  }

  if (flags.build) {
    const r = spawnSync('npm run compile', { cwd: repoRoot, shell: true, stdio: 'inherit' });
    if (r.status !== 0) {
      throw new Error('npm run compile failed');
    }
  }

  const exePath = resolveVscodeExe();
  const vsixPath = flags.vsix ? path.resolve(flags.vsix) : undefined;
  if (flags.fresh) {
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(extensionsDir, { recursive: true, force: true });
  }
  fs.mkdirSync(extensionsDir, { recursive: true });
  if (vsixPath) {
    installVsix(exePath, vsixPath);
  }
  const restricted = Boolean(flags.restricted);
  seedSettings(restricted);
  const workspace = restricted ? createUntrustedWorkspace() : resolveWorkspace(flags.workspace);

  const launchArgs = [
    `--user-data-dir=${userDataDir}`,
    `--extensions-dir=${extensionsDir}`,
    `--remote-debugging-port=${cdpPort}`,
    `--inspect-extensions=${inspectPort}`,
    '--skip-welcome',
    '--skip-release-notes',
    ...trustArgs(restricted),
    '--disable-telemetry',
    '--disable-updates',
    '--new-window',
  ];
  if (!flags['no-extension'] && !vsixPath) {
    launchArgs.push(`--extensionDevelopmentPath=${repoRoot}`);
    for (const extensionPath of extensions.values) launchArgs.push(`--extensionDevelopmentPath=${extensionPath}`);
  }
  launchArgs.push(workspace);

  const child = spawn(exePath, launchArgs, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  const state = {
    pid: child.pid,
    startedAt: new Date().toISOString(),
    cdpPort,
    inspectPort,
    userDataDir,
    workspace,
    restricted,
    extraExtensionPaths: extensions.values,
    exePath,
    extensionMode: vsixPath ? 'vsix' : flags['no-extension'] ? 'none' : 'development',
    vsixPath,
  };
  fs.mkdirSync(instanceDir, { recursive: true });
  writeState(state);

  try {
    const { hostPid } = await waitReady({ timeoutMs });
    printSummary(state, hostPid);
  } catch (e) {
    console.error(`start failed: ${e.message}`);
    printLogTail();
    killTree(child.pid);
    await stopInstance().catch(() => undefined);
    process.exitCode = 1;
  }
}

function installVsix(exePath, vsixPath) {
  if (!fs.existsSync(vsixPath)) {
    throw new Error(`VSIX file does not exist: ${vsixPath}`);
  }
  const cliPath = resolveVscodeCli(exePath);
  const cliArguments = [
    '--user-data-dir', userDataDir,
    '--extensions-dir', extensionsDir,
    '--install-extension', vsixPath,
    '--force',
  ];
  const result = process.platform === 'win32'
    ? spawnSync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '$cliArguments = ConvertFrom-Json -InputObject $env:DEV_INSTANCE_CLI_ARGUMENTS; & $env:DEV_INSTANCE_CLI_PATH @cliArguments; exit $LASTEXITCODE',
    ], {
      encoding: 'utf8',
      stdio: 'inherit',
      env: {
        ...process.env,
        DEV_INSTANCE_CLI_PATH: cliPath,
        DEV_INSTANCE_CLI_ARGUMENTS: JSON.stringify(cliArguments),
      },
    })
    : spawnSync(cliPath, cliArguments, { encoding: 'utf8', stdio: 'inherit' });
  if (result.error) {
    throw new Error(`VS Code CLI failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`VS Code CLI install failed with exit status ${result.status}`);
  }
}

function printLogTail() {
  try {
    const logsRoot = path.join(userDataDir, 'logs');
    const newest = fs
      .readdirSync(logsRoot)
      .map((d) => ({ d, t: fs.statSync(path.join(logsRoot, d)).mtimeMs }))
      .sort((a, b) => b.t - a.t)[0];
    if (newest) {
      const main = path.join(logsRoot, newest.d, 'main.log');
      const lines = fs.readFileSync(main, 'utf8').split(/\r?\n/).slice(-15);
      console.error(`--- tail of ${main}\n${lines.join('\n')}`);
    }
  } catch {
    // no logs yet
  }
}
