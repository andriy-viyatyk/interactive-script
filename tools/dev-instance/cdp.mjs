export async function listTargets(port, timeoutMs = 3000) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(timeoutMs) });
  return res.json();
}

export async function pageTarget(port) {
  const targets = await listTargets(port);
  return targets.find((t) => t.type === 'page' && t.url.includes('workbench.html')) ?? null;
}

/** Connects to a CDP websocket. Resolves { send, on, close }. */
export function connect(wsUrl, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`CDP connect timeout: ${wsUrl}`));
    }, timeoutMs);

    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error(`CDP connect failed: ${wsUrl}`));
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej, t } = pending.get(msg.id);
        clearTimeout(t);
        pending.delete(msg.id);
        if (msg.error) {
          rej(new Error(msg.error.message));
        } else {
          res(msg.result);
        }
      } else if (msg.method) {
        for (const fn of listeners.get(msg.method) ?? []) {
          fn(msg.params);
        }
      }
    });
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        send: (method, params = {}, reqTimeoutMs = 10_000) =>
          new Promise((res, rej) => {
            const id = nextId++;
            const t = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`CDP timeout: ${method}`));
            }, reqTimeoutMs);
            pending.set(id, { res, rej, t });
            ws.send(JSON.stringify({ id, method, params }));
          }),
        on: (method, fn) => {
          listeners.set(method, [...(listeners.get(method) ?? []), fn]);
        },
        close: () => ws.close(),
      });
    });
  });
}

/** Evaluates an expression in the extension host via the inspector port. Returns the value. */
export async function evalInExtHost(inspectPort, expression) {
  const targets = await listTargets(inspectPort);
  const target = targets.find((t) => t.type === 'node');
  if (!target) {
    throw new Error('no extension host inspector target');
  }
  const client = await connect(target.webSocketDebuggerUrl);
  try {
    const r = await client.send('Runtime.evaluate', { expression, returnByValue: true });
    return r.result.value;
  } finally {
    client.close();
  }
}

/** Inspector evaluation with the options needed by tool commands and explicit exception reporting. */
export async function evalInExtHostDetailed(inspectPort, expression, timeoutMs = 10_000) {
  const targets = await listTargets(inspectPort, timeoutMs);
  const nodes = targets.filter((t) => t.type === 'node' && t.webSocketDebuggerUrl);
  if (nodes.length !== 1) throw new Error(nodes.length ? 'ambiguous extension host inspector targets' : 'no extension host inspector target');
  const client = await connect(nodes[0].webSocketDebuggerUrl, timeoutMs);
  try {
    const r = await client.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      includeCommandLineAPI: true,
    }, timeoutMs);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'extension-host evaluation failed');
    return r.result;
  } finally {
    client.close();
  }
}
