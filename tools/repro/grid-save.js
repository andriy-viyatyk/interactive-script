// (ext host) saves sample.grid.json
(async () => {
  const m = require.cache[Object.keys(require.cache).find((k) => k.endsWith("extension.js") && k.includes("interactive-script"))];
  const vscode = m.require("vscode");
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.fsPath.endsWith("sample.grid.json"));
  await doc.save();
  return { dirty: doc.isDirty };
})()
