// Feeds RunningProcess.onStdout (the real compiled code) with chunked stdout data.
const { RunningProcess, fakeView } = require("./harness");

function feed(label, chunks) {
  const view = fakeView();
  const rp = new RunningProcess(view, () => {});
  rp.child = { kill() {}, stdin: { write() {} } }; // pretend a process is running
  for (const c of chunks) rp.onStdout(Buffer.isBuffer(c) ? c : Buffer.from(c));
  const summary = view.messages.map((m) =>
    m.command === "log.log" && Array.isArray(m.data) ? "LOG " + JSON.stringify(m.data.map((p) => p.text).join("")) : "CMD " + m.command + " " + JSON.stringify(m.data)
  );
  console.log(`\n== ${label}`);
  summary.forEach((s) => console.log("  " + s));
  if (rp.unprocessedLine) console.log("  [held in unprocessedLine]: " + JSON.stringify(rp.unprocessedLine.slice(0, 120)));
}

const P = "[>-command-<]";
// 1. plain console.log line split across two data events
feed("1. plain line split across chunks", ["Hello, wor", "ld\n"]);

// 2. command containing a multibyte char, split in the middle of the UTF-8 sequence
const cmd = Buffer.from(`${P} {"command":"log.log","commandId":"x","data":"Привіт"}\n`, "utf8");
const cut = cmd.indexOf(Buffer.from("Привіт", "utf8")) + 1; // inside the first 2-byte char
feed("2. UTF-8 char split across chunks (command)", [cmd.subarray(0, cut), cmd.subarray(cut)]);

// 3. plain text with a multibyte char split
const t = Buffer.from("Ціна: 100€\n", "utf8");
feed("3. UTF-8 char split across chunks (plain text)", [t.subarray(0, 3), t.subarray(3)]);

// 4. PowerShell lib: Write-Host -NoNewline => commands concatenated on one line
//    (exact bytes captured from powershell.exe by ps-nonewline.ps1)
feed("4. PowerShell -NoNewline: two commands then plain output", [
  `${P} {"command":"log.log","commandId":"a","data":"first"}${P} {"command":"log.log","commandId":"b","data":"second"}plain\r\n`,
  "later output 1\r\n",
  "later output 2\r\n",
]);

// 5. A line that starts with the prefix but is not valid JSON (e.g. a user print / a truncated command)
feed("5. malformed command line swallows everything after it", [
  `${P} {"command": oops}\n`,
  "line A\n",
  `${P} {"command":"log.log","commandId":"c","data":"valid"}\n`,
  "line B\n",
]);

// 6. single PS command (as written by the PS lib) followed by nothing
feed("6. single PS-style command without trailing newline", [`${P} {"command":"log.log","commandId":"d","data":"only"}`]);

// 7. stderr: per-chunk trim() + no line buffering
(() => {
  const view = fakeView();
  const rp = new RunningProcess(view, () => {});
  rp.child = { kill() {}, stdin: { write() {} } };
  rp.onStderr(Buffer.from('  File "app.py", line 3, in <module>\n'));
  rp.onStderr(Buffer.from("    result = compute(valu"));
  rp.onStderr(Buffer.from("e)\nNameError: name 'value' is not defined\n"));
  console.log("\n== 7. stderr traceback split across chunks");
  view.messages.forEach((m) => console.log("  ERR " + JSON.stringify(m.data.map((p) => p.text).join(""))));
})();
