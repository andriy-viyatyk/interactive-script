// Prints a lot of plain output right before exiting; the extension stops reading 100 ms after 'exit'.
const lines = [];
for (let i = 1; i <= 100000; i++) lines.push("line " + i + " " + "x".repeat(60));
process.stdout.write(lines.join("\n") + "\nLAST LINE\n");
