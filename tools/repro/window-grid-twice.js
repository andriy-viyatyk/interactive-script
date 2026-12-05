// (ext host) calls the extension's own handleWindowGridCommand twice with the same title,
// exactly as two ui.window.showGrid({ title: "Report", data }) calls from a script would.
(async () => {
  const mod = (s) => require.cache[Object.keys(require.cache).find((k) => k.split(String.fromCharCode(92)).join("/").endsWith(s))].exports;
  const cc = mod("utils/common-commands.js");
  const m = require.cache[Object.keys(require.cache).find((k) => k.endsWith("extension.js") && k.includes("interactive-script"))];
  const vscode = m.require("vscode");
  await cc.handleWindowGridCommand({ command: "window.grid", commandId: "1", data: { title: "Report", data: [{ run: 1 }] } });
  await new Promise((r) => setTimeout(r, 1500));
  await cc.handleWindowGridCommand({ command: "window.grid", commandId: "2", data: { title: "Report", data: [{ run: 2 }] } });
  await new Promise((r) => setTimeout(r, 1500));
  const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === "untitled:Report.grid.json");
  let valid = true; try { JSON.parse(doc.getText()); } catch { valid = false; }
  return { text: doc.getText(), validJson: valid };
})()
