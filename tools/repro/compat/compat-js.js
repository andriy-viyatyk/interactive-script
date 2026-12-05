// Old-library check: interactive-script-js 1.0.7 from npm (tools/repro/.compat), see README.md.
const lib = require("../.compat/node_modules/interactive-script-js");
const ui = lib.default;

(async () => {
    ui.log("compat js: plain log");
    ui.log([{ text: "compat js: styled", styles: { color: "cyan" } }]);
    ui.warn("compat js: warn");
    const progress = ui.show.progress("compat js: progress");
    progress.conpleteWhenPromise(new Promise((resolve) => setTimeout(resolve, 100)), "compat js: progress done");
    const block = ui.show.textBlock({ title: "compat js: block", text: "first" });
    block.text = "second";
    const answer = await ui.dialog.confirm("compat js: confirm?");
    ui.log(`compat js: answer ${answer}`);
    const sub = ui.on.consoleLog((line) => { /* swallow redirected output */ });
    console.log("compat js: redirected");
    sub.unsubscribe();
    await new Promise((resolve) => setTimeout(resolve, 200));
    ui.success("compat js done");
    process.exit(0); // 1.0.7 keeps Node alive after the last line
})();
