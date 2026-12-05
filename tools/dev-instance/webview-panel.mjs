import { cdpPort, sleep } from './config.mjs';
import { connect, listTargets } from './cdp.mjs';

function serializeCall(pageFunction, args) {
  return `(${pageFunction.toString()})(${JSON.stringify(args)})`;
}

export async function evaluateInPanel(panel, pageFunction, args = {}, timeoutMs = 10_000) {
  const expression = serializeCall(pageFunction, args);
  const result = await panel.client.send('Runtime.evaluate', {
    expression,
    contextId: panel.contextId,
    awaitPromise: true,
    returnByValue: true,
  }, timeoutMs);
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  }
  return result.result.value;
}

function childFrameId(frameTree) {
  const children = frameTree.childFrames ?? [];
  for (const child of children) {
    if (child.frame.name === 'active-frame') return child.frame.id;
    const nested = childFrameId(child);
    if (nested) return nested;
  }
  if (children.length === 1) return children[0].frame.id;
  return undefined;
}

async function resolvePanelContext(client, timeoutMs) {
  await client.send('Page.enable', {}, timeoutMs);
  const tree = await client.send('Page.getFrameTree', {}, timeoutMs);
  const frameId = childFrameId(tree.frameTree);
  if (!frameId) throw new Error('webview active-frame child frame is missing');

  const contexts = [];
  client.on('Runtime.executionContextCreated', event => {
    if (event.context.auxData?.frameId === frameId && event.context.auxData?.isDefault) {
      contexts.push(event.context.id);
    }
  });
  await client.send('Runtime.enable', {}, timeoutMs);
  const deadline = Date.now() + Math.min(timeoutMs, 750);
  while (!contexts.length && Date.now() < deadline) await sleep(20);
  if (contexts.length) return contexts[0];

  const isolated = await client.send('Page.createIsolatedWorld', {
    frameId,
    worldName: 'interactive-script-tools',
  }, timeoutMs);
  return isolated.executionContextId;
}

export async function connectPanelTarget(target, timeoutMs = 10_000) {
  const client = await connect(target.webSocketDebuggerUrl, timeoutMs);
  try {
    const contextId = await resolvePanelContext(client, timeoutMs);
    return { target, client, contextId, close: () => client.close() };
  } catch (error) {
    client.close();
    throw error;
  }
}

function isDesiredPanel(
  { file, separate },
  { path: panelPath, separate: panelSeparate, viewType, hasRenderGrid, hasOutputItems },
) {
  if (!hasRenderGrid) return false;
  if (separate) {
    return panelSeparate && samePath(panelPath, file);
  }
  return !panelSeparate && (viewType === 'output' || (viewType === undefined && panelPath === null && hasOutputItems));
}

function samePath(left, right) {
  if (!left || !right) return false;
  return process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

async function inspectPanel(panel, timeoutMs) {
  return evaluateInPanel(panel, function inspect() {
    const header = document.querySelector('.output-header');
    const pathElement = header?.querySelector('[title]');
    const control = header?.querySelector('button');
    // Isolated worlds cannot read appInput, so rendered rows/header identify the panel there.
    return {
      viewType: window.appInput?.viewType,
      separate: Boolean(header),
      path: pathElement?.getAttribute('title') ?? null,
      hasRenderGrid: Boolean(document.querySelector('#avg-container')),
      hasOutputItems: Boolean(document.querySelector('.output-item')),
      // StopIcon is a rect; ARightIcon is a path.
      hasStopControl: Boolean(
        control?.getClientRects().length && control.querySelector('svg rect'),
      ),
    };
  }, {}, timeoutMs);
}

export async function withPanel(selector, callback, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const targets = await listTargets(cdpPort, Math.max(1, deadline - Date.now()));
    const webviews = targets.filter(target =>
      target.type === 'iframe' &&
      target.url.startsWith('vscode-webview://') &&
      target.webSocketDebuggerUrl
    );
    const matches = [];

    for (const target of webviews) {
      let panel;
      try {
        panel = await connectPanelTarget(target, Math.max(1, deadline - Date.now()));
        const info = await inspectPanel(panel, Math.max(1, deadline - Date.now()));
        if (isDesiredPanel(selector, info)) matches.push({ panel, info });
        else panel.close();
      } catch {
        panel?.close();
        // Webview frames can be replaced during discovery; retry from the current target list.
      }
    }

    if (matches.length === 1) {
      const { panel, info } = matches[0];
      try {
        return await callback(panel, info, deadline);
      } finally {
        panel.close();
      }
    }
    for (const match of matches) match.panel.close();
    if (matches.length > 1) throw new Error('ambiguous Script UI panel targets');
    await sleep(Math.min(150, Math.max(1, deadline - Date.now())));
  }
  throw new Error('Script UI panel target is unavailable before timeout');
}

export async function findPanelTargets(selector, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  const targets = await listTargets(cdpPort, Math.max(1, deadline - Date.now()));
  const matches = [];
  for (const target of targets.filter(target =>
    target.type === 'iframe' && target.url.startsWith('vscode-webview://') && target.webSocketDebuggerUrl
  )) {
    let panel;
    try {
      const remaining = Math.max(1, deadline - Date.now());
      panel = await connectPanelTarget(target, remaining);
      const info = await inspectPanel(panel, Math.max(1, deadline - Date.now()));
      if (isDesiredPanel(selector, info)) matches.push({ target, info });
    } catch {
      // A stale frame is ignored; callers can retry until their deadline.
    } finally {
      panel?.close();
    }
  }
  return matches;
}
