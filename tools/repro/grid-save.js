// (ext host) saves sample.grid.json
(async () => {
  // `vscode` is bound by `node tools/dev-instance/index.mjs exthost-eval` to this extension's API.
  if (!vscode) throw new Error("Interactive Script is not activated; run a script or show the Script UI view first");
  const extensionVscode = vscode;
  const doc = extensionVscode.workspace.textDocuments.find((d) => d.uri.fsPath.endsWith("sample.grid.json"));
  await doc.save();
  return { dirty: doc.isDirty };
})()
