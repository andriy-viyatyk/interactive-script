const ui = require("interactive-script-js").default;

async function main() {
    const answers = await Promise.all([
        ui.dialog.confirm("first concurrent dialog"),
        ui.dialog.confirm("second concurrent dialog"),
    ]);
    ui.log(`concurrent answers: ${answers.join(",")}`);
    const later = await ui.dialog.confirm("dialog after idle transition");
    ui.log(`later answer: ${later}`);
    ui.log("dialog fixture complete");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
