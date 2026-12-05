// Loads the extension's compiled out/ modules with a stub `vscode` module,
// so the real RunningProcess parsing/launch/kill code can be exercised outside VS Code.
const Module = require("module");
const path = require("path");
const ROOT = path.resolve(__dirname, "../..");

require(path.join(ROOT, "out/shared/randomUUID.js"))
  .setRandomUUIDFallback(require("crypto").randomUUID);

const calls = { setContext: [], errors: [] };
const config = {};
const vscodeStub = {
  Disposable: class { constructor(fn) { this._fn = fn; } dispose() { this._fn && this._fn(); } },
  commands: { executeCommand: (...a) => { if (a[0] === "setContext") calls.setContext.push(a[2]); return Promise.resolve(); } },
  workspace: {
    getConfiguration: () => ({ get: (k, d) => (k in config ? config[k] : d) }),
    getWorkspaceFolder: () => undefined,
    workspaceFolders: undefined,
  },
  window: { showErrorMessage: (m) => calls.errors.push(m), createOutputChannel: () => ({ appendLine() {}, clear() {} }) },
  extensions: { getExtension: () => undefined },
  Uri: { file: (p) => ({ fsPath: p }) },
};
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req === "vscode") return vscodeStub;
  return origLoad.apply(this, arguments);
};

const { Subscription } = require(path.join(ROOT, "out/src/utils/events.js"));
const { RunningProcess } = require(path.join(ROOT, "out/src/code-runner/RunningProcess.js"));

function fakeView() {
  const view = {
    id: "v1",
    isBottomPanel: true,
    messages: [],
    onDispose: new Subscription(),
    onOutputMessage: new Subscription(),
    messageToOutput(m) { view.messages.push(m); },
  };
  return view;
}

module.exports = { RunningProcess, fakeView, calls, config, vscodeStub, ROOT };
