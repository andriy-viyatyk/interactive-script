const ui = require("interactive-script-js").default;

ui.dialog.confirm("this request must not be answered by EOF").then(() => {
    ui.log("FALSE_SUCCESS_AFTER_EOF");
});
