// (ext host) hides the Script UI webview view ("Hide 'Script UI'" = <viewId>.removeView) or shows it again (<viewId>.focus)
(async () => {
  // `vscode` is bound by `node tools/dev-instance/index.mjs exthost-eval` to this extension's API.
  if (!vscode) throw new Error("Interactive Script is not activated; run a script or show the Script UI view first");
  const extensionVscode = vscode;
  const cmd = globalThis.__viewCmd;
  try { await extensionVscode.commands.executeCommand(cmd); } catch (e) { return cmd + " failed: " + e.message; }
  await new Promise((r) => setTimeout(r, 1500));
  return cmd + " ok";
})()
