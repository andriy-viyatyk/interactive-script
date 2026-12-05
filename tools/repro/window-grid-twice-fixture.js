const ui = require("interactive-script-js");

ui.window.showGrid({ title: "Report", data: [{ run: 1 }] });
setTimeout(() => {
    ui.window.showGrid({ title: "Report", data: [{ run: 2 }] });
}, 500);
