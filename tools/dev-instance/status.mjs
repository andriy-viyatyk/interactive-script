import { listTargets } from './cdp.mjs';
import { cdpPort, inspectPort } from './config.mjs';
import { probeReady } from './ready.mjs';
import { isAlive, portInUse, readState } from './state.mjs';

export async function status() {
  const state = readState();
  const cdpOpen = await portInUse(cdpPort);
  const inspectOpen = await portInUse(inspectPort);
  const alive = state ? isAlive(state.pid) : false;
  if (!alive && !cdpOpen) {
    console.log('not running');
    process.exitCode = 1;
    return;
  }
  console.log(`running=${alive} pid=${state?.pid ?? 'unknown'} startedAt=${state?.startedAt ?? 'unknown'}`);
  console.log(`cdpPort=${cdpPort} open=${cdpOpen} inspectPort=${inspectPort} open=${inspectOpen}`);
  if (state) {
    console.log(`workspace=${state.workspace}`);
  }
  const { page, hostPid } = await probeReady();
  console.log(`extHostPid=${hostPid ?? 'unavailable'}`);
  console.log(`page=${page ? page.title : 'none'}`);
  if (cdpOpen) {
    try {
      const targets = await listTargets(cdpPort);
      for (const t of targets) {
        console.log(`target type=${t.type} title=${JSON.stringify(t.title)} url=${t.url.slice(0, 100)}`);
      }
    } catch {
      console.log('targets=unavailable');
    }
  }
}
