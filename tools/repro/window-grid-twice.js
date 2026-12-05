// Run tools/repro/window-grid-twice-fixture.js (`index.mjs run`) first, which issues two actual ui.window.showGrid calls.
(async () => {
  // `vscode` is bound by `node tools/dev-instance/index.mjs exthost-eval` to this extension's API.
  if (!vscode) throw new Error("Interactive Script is not activated; run a script or show the Script UI view first");
  const extensionVscode = vscode;
  const deadline = Date.now() + 10000;
  let documents = [];
  while (Date.now() < deadline) {
    documents = extensionVscode.workspace.textDocuments.filter((document) =>
      document.uri.scheme === "untitled" && /^Report(?:-\d+)?\.grid\.json$/.test(document.uri.path.split("/").pop())
    );
    if (documents.length === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const results = documents.map((document) => ({
    uri: document.uri.toString(),
    text: document.getText(),
    data: JSON.parse(document.getText()),
  }));
  if (results.length !== 2) {
    throw new Error(`expected two Report documents, found ${results.length}`);
  }
  const rows = results.map((result) => result.data[0]?.run).sort();
  if (rows[0] !== 1 || rows[1] !== 2) {
    throw new Error("Report documents do not contain distinct run rows");
  }
  return results;
})()
