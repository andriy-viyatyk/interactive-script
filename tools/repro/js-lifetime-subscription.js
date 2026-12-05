const ui = require("interactive-script-js").default;

async function main() {
    const subscription = ui.on.consoleLog((value) => ui.log(`subscription received: ${value}`));
    const dialog = ui.dialog.confirm("dialog while subscribed");
    setTimeout(() => {
        subscription.unsubscribe();
        subscription.unsubscribe();
        process.stdout.write("SUBSCRIPTION_REMOVED\n");
    }, 250);
    const answer = await dialog;
    ui.log(`dialog while subscribed answered: ${answer}`);
    ui.log("subscription fixture complete");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
