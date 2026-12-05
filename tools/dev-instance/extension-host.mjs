import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, cdpPort, inspectPort, sleep } from './config.mjs';
import { connect, evalInExtHostDetailed, listTargets } from './cdp.mjs';

function serializeCall(pageFunction, args) {
  return `(${pageFunction.toString()})(${JSON.stringify(args)})`;
}

// Runs inside the extension host. Returns this extension's `vscode` API, or undefined while the extension is not
// activated. The main module is found by package identity, so this works for the development host (repo folder) and
// for an installed VSIX (the instance's extensions folder) alike, and never depends on the bundle's internal modules.
function findExtensionApi(identity) {
  const fs = require('node:fs');
  const path = require('node:path');
  const normalize = value => process.platform === 'win32' ? value.toLowerCase() : value;
  const isExtensionMain = module => {
    if (!module.filename || path.basename(module.filename) !== identity.mainFileName) return false;
    try {
      const packageDirectory = path.resolve(path.dirname(module.filename), identity.mainToPackageRoot);
      const manifest = JSON.parse(fs.readFileSync(path.join(packageDirectory, 'package.json'), 'utf8'));
      const mainFile = path.resolve(packageDirectory, manifest.main);
      return `${manifest.publisher}.${manifest.name}` === identity.extensionId &&
        normalize(fs.realpathSync(mainFile)) === normalize(fs.realpathSync(module.filename));
    } catch {
      return false;
    }
  };
  const matches = Object.values(require.cache).filter(isExtensionMain);
  if (matches.length > 1) throw new Error('extension main module is ambiguous');
  if (matches.length === 0) return undefined;
  return matches[0].constructor._load('vscode', matches[0]);
}

// Runs inside the extension host with `vscode` from findExtensionApi.
async function hostOperation(vscode, args) {
  if (!vscode) throw new Error('extension main module is not loaded');
  const path = require('node:path');
  const normalize = value => process.platform === 'win32' ? value.toLowerCase() : value;

  if (args.operation === 'open') {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(args.file));
    await vscode.window.showTextDocument(document);
    const activePath = vscode.window.activeTextEditor?.document.uri.fsPath;
    if (!activePath || normalize(path.resolve(activePath)) !== normalize(path.resolve(args.file))) {
      throw new Error('requested file did not become the active editor');
    }
    return { path: activePath };
  }
  if (args.operation === 'focus') {
    await vscode.commands.executeCommand('interactiveScript.bottomPanel.focus');
    return true;
  }
  if (args.operation === 'stop') {
    await vscode.commands.executeCommand('interactiveScript.stopScript');
    return true;
  }

  const command = args.separate
    ? 'interactiveScript.runScriptSeparate'
    : 'interactiveScript.runScript';
  await vscode.commands.executeCommand(command);
  return { path: args.file, command };
}

function extensionIdentity() {
  const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const mainPath = path.resolve(repoRoot, manifest.main);
  return {
    mainFileName: path.basename(mainPath),
    mainToPackageRoot: path.relative(path.dirname(mainPath), repoRoot) || '.',
    extensionId: `${manifest.publisher}.${manifest.name}`,
  };
}

/**
 * Wraps a user expression for `exthost-eval`: it runs with `vscode` bound to this extension's API (undefined while the
 * extension is not activated; run `open`/`run` first, or show the Script UI view).
 */
export function withExtensionApi(expression) {
  const lookup = serializeCall(findExtensionApi, extensionIdentity());
  // A block keeps script semantics (statements such as `throw` work, and the result is the block's completion value)
  // while `vscode` stays block-scoped instead of becoming a global in the extension host.
  return `{ const vscode = ${lookup};
${expression}
}`;
}

async function activateFromWorkbench(timeoutMs) {
  const targets = await listTargets(cdpPort, timeoutMs);
  const pages = targets.filter(target =>
    target.type === 'page' && target.url.includes('workbench.html') && target.webSocketDebuggerUrl
  );
  if (pages.length !== 1) {
    throw new Error(pages.length ? 'ambiguous workbench targets' : 'workbench target is unavailable');
  }

  const client = await connect(pages[0].webSocketDebuggerUrl, timeoutMs);
  const deadline = Date.now() + timeoutMs;
  const dispatchKey = (key, code, keyCode, modifiers = 0, type = 'rawKeyDown') =>
    client.send('Input.dispatchKeyEvent', {
      type,
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      modifiers,
    }, Math.max(1, deadline - Date.now()));

  try {
    await dispatchKey('p', 'KeyP', 80, 10);
    await dispatchKey('p', 'KeyP', 80, 10, 'keyUp');
    await sleep(250);
    await client.send('Input.insertText', {
      // Showing the Script UI view activates the extension (inferred `onView` activation event).
      text: 'Focus on Script UI View',
    }, Math.max(1, deadline - Date.now()));
    await sleep(250);
    await dispatchKey('Enter', 'Enter', 13);
    await dispatchKey('Enter', 'Enter', 13, 0, 'keyUp');
  } finally {
    client.close();
  }
}

export async function runExtensionOperation(operation, file, separate, timeoutMs) {
  const lookup = serializeCall(findExtensionApi, extensionIdentity());
  const expression = `(${hostOperation.toString()})(${lookup}, ${JSON.stringify({ operation, file, separate })})`;
  const deadline = Date.now() + timeoutMs;
  let lastError;

  while (Date.now() < deadline) {
    try {
      return await evalInExtHostDetailed(inspectPort, expression, Math.max(1, deadline - Date.now()));
    } catch (error) {
      lastError = error;
      if (!String(error.message).includes('not loaded')) throw error;
      await activateFromWorkbench(Math.max(1, deadline - Date.now()));
      await sleep(Math.min(200, Math.max(1, deadline - Date.now())));
    }
  }
  throw new Error(`extension main module unavailable before timeout: ${lastError?.message ?? 'unknown error'}`);
}
