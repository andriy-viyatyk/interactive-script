// (ext host) changes sample.grid.json through the TextDocument API (as a text editor / git / formatter would)
(async () => {
  // `vscode` is bound by `node tools/dev-instance/index.mjs exthost-eval` to this extension's API.
  if (!vscode) throw new Error("Interactive Script is not activated; run a script or show the Script UI view first");
  const extensionVscode = vscode;
  const doc = extensionVscode.workspace.textDocuments.find((d) => d.uri.fsPath.endsWith("sample.grid.json"));
  const step = globalThis.__gridStep = (globalThis.__gridStep || 0) + 1;
  const e = new extensionVscode.WorkspaceEdit();
  e.replace(doc.uri, new extensionVscode.Range(0, 0, doc.lineCount, 0), JSON.stringify([{ name: "edited", value: step }], null, 4));
  await extensionVscode.workspace.applyEdit(e);

  return { dirty: doc.isDirty };
})()
