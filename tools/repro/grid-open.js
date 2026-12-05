// (ext host) opens tools/repro/sample.grid.json in the Interactive Script grid editor
(async () => {
  const m = require.cache[Object.keys(require.cache).find((k) => k.endsWith("extension.js") && k.includes("interactive-script"))];
  const vscode = m.require("vscode");
  const uri = vscode.Uri.file("c:/projects/interactive-script/tools/repro/sample.grid.json");
  await vscode.commands.executeCommand("vscode.openWith", uri, "interactiveScript.gridEditor");
  return "opened";
})()
