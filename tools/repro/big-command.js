// Sends one large command (a grid of N rows) on a single stdout line, like ui.show.gridFromJsonArray(bigArray).
const n = Number(process.env.BIG_N || 200000);
const rows = Array.from({ length: n }, (_, i) => ({ id: i, name: "row " + i, note: "x".repeat(40) }));
console.log("[>-command-<] " + JSON.stringify({ command: "output.grid", commandId: "g", data: { data: rows } }));
