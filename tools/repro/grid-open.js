// (ext host) opens tools/repro/sample.grid.json in the Interactive Script grid editor
(async () => {
  // `vscode` is bound by `node tools/dev-instance/index.mjs exthost-eval` to this extension's API.
  if (!vscode) throw new Error("Interactive Script is not activated; run a script or show the Script UI view first");
  const extensionVscode = vscode;
  const workspace = extensionVscode.workspace.workspaceFolders?.[0];
  if (!workspace) {
    throw new Error("an open workspace is required");
  }
  const uri = extensionVscode.Uri.joinPath(workspace.uri, "tools", "repro", "sample.grid.json");
  await extensionVscode.commands.executeCommand("vscode.openWith", uri, "interactiveScript.gridEditor");
  return "opened";
})()
