import { evalInExtHost, pageTarget } from './cdp.mjs';
import { cdpPort, inspectPort, readyTimeoutMs, sleep } from './config.mjs';

/** Returns the extension-host pid if both halves are ready, else null with `missing` info. */
export async function probeReady() {
  let page = null;
  let hostPid = null;
  try {
    page = await pageTarget(cdpPort);
  } catch {
    // not up yet
  }
  try {
    const v = await evalInExtHost(inspectPort, 'process.pid');
    hostPid = typeof v === 'number' ? v : null;
  } catch {
    // not up yet
  }
  return { page, hostPid };
}

/** Waits until the page target exists and the ext host answers. Optionally requires a pid different from `notPid`. */
export async function waitReady({ timeoutMs = readyTimeoutMs, notPid = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = { page: null, hostPid: null };
  while (Date.now() < deadline) {
    last = await probeReady();
    if (last.page && last.hostPid && last.hostPid !== notPid) {
      return last;
    }
    await sleep(1000);
  }
  const missing = [];
  if (!last.page) {
    missing.push(`workbench page target on ${cdpPort}`);
  }
  if (!last.hostPid) {
    missing.push(`extension host inspector on ${inspectPort}`);
  } else if (last.hostPid === notPid) {
    missing.push('new extension host (pid unchanged)');
  }
  throw new Error(`not ready after ${Math.round(timeoutMs / 1000)}s; missing: ${missing.join(', ')}`);
}
