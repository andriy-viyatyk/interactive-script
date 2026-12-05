import ui from "interactive-script-js";

async function annoyingProcess() {
    const int = setInterval(() => {
        console.log("I am console log from annoying process");
        console.error("I am console error from annoying process");
    }, 500);

    return new Promise((resolve) => {
        setTimeout(() => {
            clearInterval(int);
            resolve(undefined);
        }, 6000);
    });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleConsoleDemo() {
    const doHandle = await ui.dialog.confirm(
        "Do you want to handle console logs?"
    );
    if (doHandle === "Yes") {
        ui.output.clear();
        const logSub = ui.on.consoleLog((message) => {
            console.log("consoleLog callback:", message);
            ui.output.append(message);
        });
        const errorSub = ui.on.consoleError((message) => {
            console.error("consoleError callback:", message);
            ui.output.append(message);
        });
        const proc = annoyingProcess();
        await wait(3000);
        logSub.unsubscribe();
        errorSub.unsubscribe();
        // stderr is a separate pipe: give the extension a moment to process the unsubscribe before writing to it.
        await wait(200);
        console.log("stdout restored after unsubscribe");
        console.error("stderr restored after unsubscribe");
        await proc;
        return;
    }
    const proc = annoyingProcess();
    await wait(1000);
    ui.text("I am a ui.text message").color("lightseagreen").print();
    await wait(1000);
    ui.text(
        "If you selected 'Yes' to handle console logs, you can find console logs on 'OUTPUT' panel under 'Script UI' channel"
    )
        .color("lightseagreen")
        .print();
    await proc;
}

handleConsoleDemo()
    .catch(e => console.error(e))
    .finally(() => process.exit(0));
