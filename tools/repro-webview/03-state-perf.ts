// Headless performance and behavior checks against the real view models.

const globals = globalThis as any;
globals.window = {
    vscode: { postMessage: () => undefined, setState: () => undefined, getState: () => undefined },
    appInput: { viewType: "json" },
    // UI modules imported along with OutputView register window listeners at load time.
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
};

const { TGlobalState } = await import("../../webview-ui/src/common/classes/state");
const { OutputViewModel } = await import("../../webview-ui/src/components/OutputView/OutputView");
const { gridViewModel } = await import("../../webview-ui/src/components/GridView/GridViewModel");

let failures = 0;
const check = (label: string, condition: boolean) => {
    console.log(`${condition ? "PASS" : "FAIL"} ${label}`);
    if (!condition) failures++;
};
const timeIt = (label: string, action: () => void) => {
    const started = performance.now();
    action();
    const elapsed = performance.now() - started;
    console.log(`${label}: ${elapsed.toFixed(1)} ms`);
    return elapsed;
};
const message = (commandId: string, data: unknown) => ({
    command: "log.text",
    commandId,
    data,
});

const createOutputModel = () => new OutputViewModel(new TGlobalState({
    itemsVersion: 0,
    itemsState: {} as Record<string, Record<string, any>>,
    isRunning: false,
}));

// Warm the same model path before collecting the size series.
const warmupOutput = createOutputModel();
for (let i = 0; i < 100; i++) warmupOutput.onWindowMessage({ data: message(`warm-${i}`, i) } as MessageEvent);

let tenThousandMessageElapsed = 0;
for (const count of [2000, 5000, 10000]) {
    const model = createOutputModel();
    let notifications = 0;
    model.state.subscribe(() => notifications++);
    const startVersion = model.state.get().itemsVersion;
    const elapsed = timeIt(`output model: ${count} distinct messages`, () => {
        for (let i = 0; i < count; i++) {
            model.onWindowMessage({ data: message(`id-${i}`, `line ${i}`) } as MessageEvent);
        }
    });
    if (count === 10000) tenThousandMessageElapsed = elapsed;
    check(`${count} messages preserve count and order`, model.items.length === count && model.items[0].commandId === "id-0" && model.items[count - 1].commandId === `id-${count - 1}`);
    check(`${count} messages notify and increment version`, notifications === count && model.state.get().itemsVersion === startVersion + count);

    const retainedPosition = Math.floor(count / 2);
    const oldMessage = model.items[retainedPosition];
    const beforeReplacementCount = model.items.length;
    const beforeReplacementVersion = model.state.get().itemsVersion;
    const replacement = message(oldMessage.commandId, "updated");
    model.onWindowMessage({ data: replacement } as MessageEvent);
    check("same ID replaces in place without append", model.items.length === beforeReplacementCount && model.items[retainedPosition] === replacement && model.items[retainedPosition] !== oldMessage);
    check("replacement notifies and increments version", model.state.get().itemsVersion === beforeReplacementVersion + 1);

    const beforeUnknownVersion = model.state.get().itemsVersion;
    model.updateMessage(message("unknown-id", "ignored"));
    check("unknown updateMessage does not append or notify", model.items.length === beforeReplacementCount && model.state.get().itemsVersion === beforeUnknownVersion);

    model.clearConsole();
    const afterClearVersion = model.state.get().itemsVersion;
    model.onWindowMessage({ data: message("reinserted", "after clear") } as MessageEvent);
    check("clear then reinsert resets index and advances version", model.items.length === 1 && model.items[0].commandId === "reinserted" && model.state.get().itemsVersion === afterClearVersion + 1);
}
check("10,000 message model path is under 1000 ms", tenThousandMessageElapsed < 1000);

// Initialize 50,000 current mutable rows outside the timed edit loop.
const rowCount = 50000;
const rows = Array.from({ length: rowCount }, (_, index) => ({
    "#intrnl-id": String(index),
    a: index,
    b: `x${index}`,
}));
gridViewModel.state.set({
    ...gridViewModel.state.get(),
    rows,
    error: "",
});
// Rows injected straight into state bypass the parse pipeline, which is what advances the row-id counter.
gridViewModel.maxRowId = rowCount;
let gridNotifications = 0;
const unsubscribe = gridViewModel.state.subscribe(() => gridNotifications++);
const originalRows = gridViewModel.state.get().rows;
const targetStart = rowCount - 10;
const gridElapsed = timeIt(`grid model: 10x20 edits near end of ${rowCount} rows`, () => {
    for (let row = targetStart; row < rowCount; row++) {
        for (let column = 0; column < 20; column++) {
            gridViewModel.editRow(`c${column}`, String(row), column);
        }
    }
});
const editedRows = gridViewModel.state.get().rows;
check("grid edits publish a new rows array and notify each edit", editedRows !== originalRows && gridNotifications === 200);
check("all 200 grid values are edited", Array.from({ length: 10 }, (_, offset) => targetStart + offset).every((row) =>
    Array.from({ length: 20 }, (_, column) => editedRows[row][`c${column}`] === column).every(Boolean)));
check("neighboring rows remain unchanged", editedRows[rowCount - 11].a === rowCount - 11 && editedRows[rowCount - 11].c0 === undefined);

// Verify the lazy row index follows structural changes and replacement row arrays.
const addedRows = gridViewModel.onAddRows(1);
const addedRowKey = addedRows[0]?.["#intrnl-id"];
if (addedRowKey !== undefined) gridViewModel.editRow("afterAdd", addedRowKey, "ok");
check("edit after add resolves the added row", addedRowKey !== undefined && gridViewModel.state.get().rows.find((row) => row["#intrnl-id"] === addedRowKey)?.afterAdd === "ok");
gridViewModel.onDeleteRows([String(targetStart)]);
gridViewModel.editRow("afterDelete", String(targetStart + 1), "ok");
check("edit after delete uses current row keys", !gridViewModel.state.get().rows.some((row) => row["#intrnl-id"] === String(targetStart)) && gridViewModel.state.get().rows.find((row) => row["#intrnl-id"] === String(targetStart + 1))?.afterDelete === "ok");
const reloadedRows = [{ "#intrnl-id": "reload-0", value: 1 }, { "#intrnl-id": "reload-1", value: 2 }];
gridViewModel.state.set({ ...gridViewModel.state.get(), rows: reloadedRows });
gridViewModel.editRow("value", "reload-1", 99);
check("edit after row reload rebuilds index", gridViewModel.state.get().rows[1].value === 99);
unsubscribe();

check("10x20 grid edit target is under 1000 ms", gridElapsed < 1000);
if (failures) {
    console.error(`FAILURES: ${failures}`);
    process.exitCode = 1;
} else {
    console.log("ALL CHECKS PASS");
}
