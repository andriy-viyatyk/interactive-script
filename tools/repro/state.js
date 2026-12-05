// Expression evaluated in the dev instance's extension host by exthost.mjs: reports CodeRunner / Views state.
(() => {
  const mod = (s) => require.cache[Object.keys(require.cache).find((k) => k.split(String.fromCharCode(92)).join("/").endsWith(s))].exports;
  const B = mod("web-view/BaseView.js");
  const C = mod("code-runner/CodeRunner.js").default;
  const out = B.Views.output;
  return { output: !!out, outputDisposed: out ? out.disposed : null, hasPanel: !!(out && out.panel), views: B.Views.views.size, running: [...C.runningProcess.keys()] };
})()
