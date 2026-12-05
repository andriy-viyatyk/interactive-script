import { spawnSync } from 'node:child_process';
import { connect, evalInExtHost, pageTarget } from './cdp.mjs';
import { cdpPort, inspectPort, parseArgs, repoRoot, sleep } from './config.mjs';
import { waitReady } from './ready.mjs';
import { readState } from './state.mjs';
import { start } from './start.mjs';
import { stopInstance } from './stop.mjs';

async function key(client, type, params) {
  await client.send('Input.dispatchKeyEvent', { type, ...params });
}

async function reloadViaPalette(client) {
  const ctrlShift = 2 | 8;
  await key(client, 'rawKeyDown', { key: 'P', code: 'KeyP', windowsVirtualKeyCode: 80, modifiers: ctrlShift });
  await key(client, 'keyUp', { key: 'P', code: 'KeyP', windowsVirtualKeyCode: 80, modifiers: ctrlShift });
  await sleep(600);
  await client.send('Input.insertText', { text: '>Developer: Reload Window' });
  await sleep(600);
  await key(client, 'rawKeyDown', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await key(client, 'keyUp', { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
}

async function reloadViaCtrlR(client) {
  await key(client, 'rawKeyDown', { key: 'r', code: 'KeyR', windowsVirtualKeyCode: 82, modifiers: 2 });
  await key(client, 'keyUp', { key: 'r', code: 'KeyR', windowsVirtualKeyCode: 82, modifiers: 2 });
}

export async function restart(args) {
  const { flags } = parseArgs(args);
  if (flags.hard) {
    const previousState = readState();
    await stopInstance();
    const startArguments = [];
    if (flags.build) {
      startArguments.push('--build');
    }
    if (previousState?.workspace) {
      if (!previousState.restricted) startArguments.push('--workspace', previousState.workspace);
    }
    if (previousState?.vsixPath) {
      startArguments.push('--vsix', previousState.vsixPath);
    }
    if (previousState?.extensionMode === 'none') {
      startArguments.push('--no-extension');
    }
    if (previousState?.restricted) startArguments.push('--restricted');
    for (const extensionPath of previousState?.extraExtensionPaths ?? []) startArguments.push('--extension', extensionPath);
    await start(startArguments);
    return;
  }
  if (!readState()) {
    throw new Error('not running; use dev:start');
  }
  if (flags.build) {
    const r = spawnSync('npm run compile', { cwd: repoRoot, shell: true, stdio: 'inherit' });
    if (r.status !== 0) {
      throw new Error('npm run compile failed');
    }
  }
  const oldPid = await evalInExtHost(inspectPort, 'process.pid');
  const target = await pageTarget(cdpPort);
  if (!target) {
    throw new Error(`no workbench page on ${cdpPort}`);
  }
  const attempts = [
    ['command palette', reloadViaPalette],
    ['Ctrl+R', reloadViaCtrlR],
  ];
  for (const [name, fn] of attempts) {
    const client = await connect(target.webSocketDebuggerUrl);
    try {
      await fn(client);
    } finally {
      client.close();
    }
    try {
      const { hostPid } = await waitReady({ timeoutMs: name === 'Ctrl+R' ? 45_000 : 25_000, notPid: oldPid });
      console.log(`reloaded via ${name}: extHostPid ${oldPid} -> ${hostPid}`);
      return;
    } catch {
      console.error(`reload via ${name} did not take effect`);
    }
  }
  throw new Error('reload failed; try restart --hard');
}
