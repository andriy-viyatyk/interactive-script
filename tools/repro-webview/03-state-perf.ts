// Cost of the immer-backed TOneState.update used by OutputViewModel and GridViewModel.
import { TGlobalState } from "../../webview-ui/src/common/classes/state";

function timeIt(label: string, f: () => void) {
    const t = performance.now(); f(); console.log(label.padEnd(64), (performance.now() - t).toFixed(0), "ms");
}

// OutputViewModel.onWindowMessage default branch (OutputView.tsx:86-96): findIndex + push inside a draft.
for (const n of [2000, 5000, 10000]) {
    const st = new TGlobalState({ items: [] as any[] });
    timeIt(`output: ${n} log messages through state.update(findIndex+push)`, () => {
        for (let i = 0; i < n; i++) {
            const message = { command: "log.text", commandId: "id" + i, data: "line " + i };
            st.update((state) => {
                const existingIndex = state.items.findIndex((item: any) => item.commandId === message.commandId);
                if (existingIndex >= 0) state.items[existingIndex] = message; else state.items.push(message);
            });
        }
    });
}

// GridViewModel.editRow (GridViewModel.ts:169-176): find by row key inside a draft, once per pasted cell.
const N = 50000;
const st = new TGlobalState({ rows: [] as any[] });
st.update((s) => { s.rows = Array.from({ length: N }, (_, i) => ({ "#intrnl-id": String(i), a: i, b: "x" + i })); });
timeIt(`grid: paste 10x20 cells near the end of a ${N}-row file (200 editRow)`, () => {
    for (let r = N - 10; r < N; r++) for (let c = 0; c < 20; c++) {
        st.update((s) => { const row = s.rows.find((x: any) => x["#intrnl-id"] === String(r)); if (row) row["c" + c] = c; });
    }
});
