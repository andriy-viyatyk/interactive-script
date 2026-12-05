// node tools/dev-instance/index.mjs eval [--target <url-substring>] '<js expression>'
// Evaluates an expression in a CDP target of the running instance: the workbench page by default, or the first
// target whose url contains <url-substring> (webviews are iframe targets with vscode-webview:// urls).
// `eval --list` prints all targets.
import { cdpPort, parseArgs } from './config.mjs';
import { connect, listTargets } from './cdp.mjs';

export async function evaluate(args) {
  const { flags, positional } = parseArgs(args, ['target', 'cdp', 'params']);
  const targets = await listTargets(cdpPort);
  if (flags.list) {
    for (const t of targets) console.log(`${t.type}\t${t.title}\t${t.url}`);
    return;
  }
  const target = flags.target
    ? targets.find((t) => t.url.includes(flags.target) && t.webSocketDebuggerUrl)
    : targets.find((t) => t.type === 'page' && t.url.includes('workbench.html'));
  if (!target) throw new Error(`no target${flags.target ? ` matching ${flags.target}` : ''}`);
  const cdp = await connect(target.webSocketDebuggerUrl);
  try {
    if (flags.cdp !== undefined) {
      if (!['Input.insertText', 'Input.dispatchKeyEvent'].includes(flags.cdp)) {
        throw new Error('--cdp must be Input.insertText or Input.dispatchKeyEvent');
      }
      if (positional.length || flags.params === undefined || flags.params === true) {
        throw new Error('--cdp requires --params <JSON> and no JavaScript expression');
      }
      let params;
      try { params = JSON.parse(flags.params); }
      catch { throw new Error('--params must be valid JSON'); }
      if (!params || typeof params !== 'object' || Array.isArray(params)) {
        throw new Error('--params must be a JSON object');
      }
      const result = await cdp.send(flags.cdp, params);
      console.log(JSON.stringify(result));
      return;
    }
    if (flags.params !== undefined) throw new Error('--params requires --cdp');
    if (!positional.length) throw new Error('eval requires a JavaScript expression');
    const r = await cdp.send('Runtime.evaluate', { expression: positional.join(' '), awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    console.log(typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value, null, 2));
  } finally {
    cdp.close();
  }
}
