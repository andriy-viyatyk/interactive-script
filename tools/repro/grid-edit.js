// (ext host) changes sample.grid.json through the TextDocument API (as a text editor / git / formatter would)
(async () => {
  const m = require.cache[Object.keys(require.cache).find((k) => k.endsWith("extension.js") && k.includes("interactive-script"))];
  const vscode = m.require("vscode");
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.fsPath.endsWith("sample.grid.json"));
  const step = globalThis.__gridStep = (globalThis.__gridStep || 0) + 1;
  const e = new vscode.WorkspaceEdit();
  e.replace(doc.uri, new vscode.Range(0, 0, doc.lineCount, 0), JSON.stringify([{ name: "edited", value: step }], null, 4));
  await vscode.workspace.applyEdit(e);



  return { dirty: doc.isDirty };
})()
