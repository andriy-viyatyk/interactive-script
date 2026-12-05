// (ext host) hides the Script UI webview view ("Hide 'Script UI'" = <viewId>.removeView) or shows it again (<viewId>.focus)
(async () => {
  const m = require.cache[Object.keys(require.cache).find((k) => k.endsWith("extension.js") && k.includes("interactive-script"))];
  const vscode = m.require("vscode");
  const cmd = globalThis.__viewCmd;
  try { await vscode.commands.executeCommand(cmd); } catch (e) { return cmd + " failed: " + e.message; }
  await new Promise((r) => setTimeout(r, 1500));
  return cmd + " ok";
})()
