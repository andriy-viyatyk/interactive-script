// Headless performance and behavior checks against the real view models.

const globals = globalThis as any;
globals.window = {
    vscode: { postMessage: () => undefined, setState: () => undefined, getState: () => undefined },
    appInput: { viewType: "json" },
    // The headless output model has no DOM dependencies.
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
};

const { OutputModel } = await import("../../webview-ui/src/views/output/OutputModel");
const { GridEditorModel } = await import("../../webview-ui/src/views/grid-editor/GridEditorModel");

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
    command: "log.text" as const,
    commandId,
    data,
});

const createOutputModel = () => new OutputModel();

// Warm the same model path before collecting the size series.
const warmupOutput = createOutputModel();
for (let i = 0; i < 100; i++) warmupOutput.append(message(`warm-${i}`, i));

let tenThousandMessageElapsed = 0;
for (const count of [2000, 5000, 10000]) {
    const model = createOutputModel();
    let notifications = 0;
    model.subscribe(() => notifications++);
    const elapsed = timeIt(`output model: ${count} distinct messages`, () => {
        for (let i = 0; i < count; i++) {
            model.append(message(`id-${i}`, `line ${i}`));
        }
    });
    if (count === 10000) tenThousandMessageElapsed = elapsed;
    check(`${count} messages preserve count and order`, model.entries.length === count && model.entries[0]?.commandId === "id-0" && model.entries[count - 1]?.commandId === `id-${count - 1}`);
    check(`${count} messages notify`, notifications === count);

    const retainedPosition = Math.floor(count / 2);
    const oldMessage = model.entries[retainedPosition]!;
    const beforeReplacementCount = model.entries.length;
    const beforeReplacementNotifications = notifications;
    const replacement = message(oldMessage.commandId, "updated");
    model.append(replacement);
    check("same ID replaces in place without append", model.entries.length === beforeReplacementCount && model.entries[retainedPosition] === replacement && model.entries[retainedPosition] !== oldMessage);
    check("replacement notifies", notifications === beforeReplacementNotifications + 1);

    const beforeUnknownNotifications = notifications;
    model.updateMessage(message("unknown-id", "ignored"));
    check("unknown updateMessage does not append or notify", model.entries.length === beforeReplacementCount && notifications === beforeUnknownNotifications);

    model.setState("state-id", "value", true);
    const beforeClearNotifications = notifications;
    model.clear();
    model.append(message("reinserted", "after clear"));
    check("clear then reinsert resets index and notifies", model.entries.length === 1 && model.entries[0]?.commandId === "reinserted" && notifications === beforeClearNotifications + 2);
    check("clear releases per-entry state", model.getState("state-id", "value", false) === false);
}
check("10,000 message model path is under 1000 ms", tenThousandMessageElapsed < 1000);

// Initialize 50,000 JSON rows outside the timed edit loop, then attach the DOM-free grid model.
const rowCount = 50000;
const rows = Array.from({ length: rowCount }, (_, index) => ({
    a: index,
    b: `x${index}`,
    ...Object.fromEntries(Array.from({ length: 20 }, (_, column) => [`c${column}`, -1])),
}));
const gridPosts: unknown[] = [];
const gridModel = new GridEditorModel((message) => gridPosts.push(message), () => {}, {
    initialDocument: { content: JSON.stringify(rows), isCsv: false },
    appInput: { viewType: "json", gridInput: {} },
});
const gridState = { rows: gridModel.snapshot.rows, columns: gridModel.snapshot.columns };
gridModel.attachGrid({
    getRows: () => gridState.rows,
    getColumns: () => gridState.columns as any,
    setRows: (nextRows) => { gridState.rows = nextRows as any[]; },
    setColumns: (columns) => { gridState.columns = columns as any[]; },
    clearFilters: () => {},
    setSort: () => {},
    clearFocus: () => {},
    setOptions: () => {},
});
const originalRows = gridState.rows;
const targetStart = rowCount - 10;
const startSerializations = gridModel.serializeCount;
const gridElapsed = timeIt(`grid model: 10x20 edits near end of ${rowCount} rows`, () => {
    for (let row = targetStart; row < rowCount; row++) {
        for (let column = 0; column < 20; column++) {
            gridState.rows[row][`c${column}`] = column;
        }
    }
    gridModel.markDirty();
});
await Promise.resolve();
await Promise.resolve();
const editedRows = gridState.rows;
check("grid edit loop keeps row objects and coalesces one save", editedRows === originalRows && gridPosts.length === 1 && gridModel.serializeCount - startSerializations === 1);
check("all 200 grid values are edited", Array.from({ length: 10 }, (_, offset) => targetStart + offset).every((row) =>
    Array.from({ length: 20 }, (_, column) => editedRows[row][`c${column}`] === column).every(Boolean)));
check("neighboring rows remain unchanged", editedRows[rowCount - 11].a === rowCount - 11 && editedRows[rowCount - 11].c0 === -1);

// Verify row keys stay attached to objects across structural changes and reset after reparse.
const existingKeys = new Set(gridState.rows.map((row) => gridModel.getRowKey(row)));
const addedRow = gridModel.newRow();
const addedRowKey = gridModel.getRowKey(addedRow);
check("row key is unique and stable for an added row object", !existingKeys.has(addedRowKey) && addedRowKey === gridModel.getRowKey(addedRow));
gridModel.markDirty(); // The grid's add callback fires before the row is inserted.
gridState.rows = [...gridState.rows, addedRow];
addedRow.afterAdd = "ok";
await Promise.resolve();
await Promise.resolve();
check("edit after add targets the inserted row", gridState.rows.at(-1) === addedRow && gridState.rows.at(-1)?.afterAdd === "ok");
const beforeDeleteKeys = gridState.rows.map((row) => gridModel.getRowKey(row));
gridModel.markDirty(); // The grid's delete callback also fires before the row is removed.
gridState.rows = gridState.rows.filter((row) => row !== originalRows[targetStart]);
const survivingRow = originalRows[targetStart + 1];
survivingRow.afterDelete = "ok";
await Promise.resolve();
await Promise.resolve();
check("delete leaves surviving row keys attached to their intended rows", !gridState.rows.includes(originalRows[targetStart]) && gridModel.getRowKey(survivingRow) === beforeDeleteKeys[targetStart + 1] && survivingRow.afterDelete === "ok");
const previousKeys = new Set(gridState.rows.map((row) => gridModel.getRowKey(row)));
gridModel.receiveContent('[{"value":1},{"value":2}]');
const reloadedRows = gridState.rows;
const reloadedKeys = reloadedRows.map((row) => gridModel.getRowKey(row));
check("reparse assigns fresh row identities", reloadedKeys.every((key) => !previousKeys.has(key)) && new Set(reloadedKeys).size === reloadedKeys.length);
reloadedRows[1].value = 99;
gridModel.markDirty();
await Promise.resolve();
await Promise.resolve();
check("edit after reparse targets the intended current row", gridState.rows[1].value === 99 && gridModel.content.includes('"value": 99'));
gridModel.dispose();

check("10x20 grid edit target is under 1000 ms", gridElapsed < 1000);
if (failures) {
    console.error(`FAILURES: ${failures}`);
    process.exitCode = 1;
} else {
    console.log("ALL CHECKS PASS");
}
