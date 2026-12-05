// Raw-wire handshake fixture for the protocol warning repro; it deliberately imports no client library.
const prefix = "[>-command-<] ";

function send(message) {
    process.stdout.write(prefix + JSON.stringify(message) + "\n");
}

function hello(commandId, data) {
    return { command: "hello", commandId, data };
}

const mode = process.env.HELLO_MODE || process.argv[2] || "newer"; // e2e.js passes no script arguments: use HELLO_MODE
if (mode === "invalid-only") {
    send(hello("", { protocol: 99, library: "js", version: "fixture-1" }));
    send(hello("missing-data", undefined));
    send(hello("wrong-library", { protocol: 99, library: "fixture", version: "fixture-1" }));
    send(hello("wrong-protocol", { protocol: 99.5, library: "js", version: "fixture-1" }));
} else if (mode === "equal-then-newer") {
    send(hello("equal", { protocol: 2, library: "js", version: "fixture-1" }));
    send(hello("later-newer", { protocol: 99, library: "js", version: "fixture-2" }));
} else if (mode === "lower-then-newer") {
    send(hello("lower", { protocol: 1, library: "python", version: "fixture-1" }));
    send(hello("later-newer", { protocol: 99, library: "python", version: "fixture-2" }));
} else {
    send(hello("malformed", { protocol: 99, library: "not-a-library", version: "fixture-0" }));
    send(hello("newer-first", { protocol: 99, library: "js", version: "fixture-1" }));
    send(hello("newer-second", { protocol: 99, library: "python", version: "fixture-2" }));
}

send({ command: "log.log", commandId: "ordinary-log", data: `hello fixture ${mode} done` });
