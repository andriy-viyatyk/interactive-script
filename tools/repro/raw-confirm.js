// Speaks the protocol directly (no client library): asks for a confirm dialog and waits for the answer on stdin.
const id = "confirm-" + Date.now();
console.log("before dialog");
console.log("[>-command-<] " + JSON.stringify({ command: "input.confirm", commandId: id, data: { message: "Proceed?" } }));
require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.includes(id)) { console.log("answer: " + line.slice(0, 200)); process.exit(0); }
});
