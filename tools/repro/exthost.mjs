// Evaluates an expression in the dev instance's extension host (inspector port 9344).
// The extension's own modules are reached through require.cache (compiled out/ files).
import { connect } from "../dev-instance/cdp.mjs";
const list = await (await fetch(`http://127.0.0.1:${process.env.DEV_INSPECT_PORT || 9344}/json/list`)).json();
const cdp = await connect(list[0].webSocketDebuggerUrl);
const r = await cdp.send("Runtime.evaluate", { expression: process.argv[2], awaitPromise: true, returnByValue: true, includeCommandLineAPI: true });
console.log(r.exceptionDetails ? "ERR " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text) : JSON.stringify(r.result.value, null, 1));
cdp.close();
