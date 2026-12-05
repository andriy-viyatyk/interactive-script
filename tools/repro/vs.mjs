// Compatibility wrapper for the shared tools/dev-instance commands.
import { lowLevel, openFile } from '../dev-instance/script-ui.mjs';
import { evaluate } from '../dev-instance/eval.mjs';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'open') await openFile(args);
  else if (command === 'eval') await evaluate(args);
  else if (['palette', 'key', 'click', 'rclick', 'type', 'notifications'].includes(command)) await lowLevel([command, ...args]);
  else throw new Error(`unsupported command: ${command ?? '(missing)'}`);
}

main().catch(error => { console.error(`error: ${error.message}`); process.exitCode = 1; });
