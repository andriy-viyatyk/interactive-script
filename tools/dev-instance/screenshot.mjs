import fs from 'node:fs';
import path from 'node:path';
import { connect, pageTarget } from './cdp.mjs';
import { cdpPort, parseArgs, repoRoot, screenshotsDir } from './config.mjs';

export async function screenshot(args) {
  const { flags, positional } = parseArgs(args, ['clip']);
  const target = await pageTarget(cdpPort);
  if (!target) {
    throw new Error(`no workbench page on port ${cdpPort}; is the instance running?`);
  }
  const params = { format: 'png' };
  if (flags.clip) {
    const [x, y, width, height] = String(flags.clip).split(',').map(Number);
    params.clip = { x, y, width, height, scale: 1 };
  }
  const client = await connect(target.webSocketDebuggerUrl);
  try {
    const { data } = await client.send('Page.captureScreenshot', params, 20_000);
    const out = positional[0]
      ? path.resolve(process.cwd(), positional[0])
      : path.join(screenshotsDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.png`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(data, 'base64'));
    console.log(path.isAbsolute(out) ? out : path.resolve(repoRoot, out));
  } finally {
    client.close();
  }
}
