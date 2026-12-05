import { cdpPort, inspectPort, sleep, userDataDir } from './config.mjs';
import { commandLine, deleteState, isAlive, killTree, portInUse, portOwner, readState } from './state.mjs';

/** Stops our instance. Idempotent. Returns true if something was stopped. */
export async function stopInstance() {
  const state = readState();
  let pid = state && isAlive(state.pid) ? state.pid : null;

  if (!pid) {
    // Fallback: owner of the CDP port, only if its command line carries our user-data-dir.
    const owner = portOwner(cdpPort);
    if (owner) {
      const cmd = commandLine(owner).toLowerCase();
      if (cmd.includes(userDataDir.toLowerCase())) {
        pid = owner;
      } else {
        console.log(`port ${cdpPort} is owned by pid ${owner}, which is not the dev instance; leaving it alone`);
      }
    }
  }

  if (!pid) {
    deleteState();
    console.log('not running');
    return false;
  }

  killTree(pid);
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (!(await portInUse(cdpPort)) && !(await portInUse(inspectPort))) {
      break;
    }
    await sleep(500);
  }
  const stillOpen = (await portInUse(cdpPort)) || (await portInUse(inspectPort));
  deleteState();
  if (stillOpen) {
    throw new Error(`killed pid ${pid} but ports ${cdpPort}/${inspectPort} are still open`);
  }
  console.log(`stopped pid=${pid} ports ${cdpPort},${inspectPort} closed`);
  return true;
}

export async function stop() {
  await stopInstance();
}
