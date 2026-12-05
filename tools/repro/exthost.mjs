// Legacy wrapper for `tools/dev-instance/index.mjs exthost-eval`; evaluate host expressions there directly.
import { evaluateHost } from '../dev-instance/script-ui.mjs';

const expression = process.argv[2];
if (!expression) {
  console.error("Usage: node tools/repro/exthost.mjs '<js expression>'");
  process.exitCode = 2;
} else {
  await evaluateHost([expression]);
}
