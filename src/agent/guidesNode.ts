import type { IAiVisible } from "./aiVisionLoader";

const overview = `# Script UI agent guide

Call the VS Code command interactiveScript.call with a path and args array, or an object: {"path":"panel.read","args":[]}. A zero-argument method still needs args: []. The result envelope is {path,result?,error?,code?,hint?,truncated?,totalLength?,shown?,total?,resolvedUpTo?}; always check error before using result. Serialized args may be at most 100,000 UTF-8 bytes. Text results default to 20,000 characters; maxLength can request up to 100,000.

The tree has panel, scripts, grid and guides. Use panel.show(), panel.push(entries), panel.read(), panel.entries(), panel.state and panel.clear(). Push returns entryIds and dialogIds immediately. Dialogs are answered only by a user's click; read the answer later with panel.dialogResult(id). Never try to answer a dialog through a call. A push that contains a dialog brings a hidden panel into view.

Run a workspace script with scripts.run("demo/example.js", {"separate":true}) or scripts.run("demo/example.js", {}). The same saved file launchers as the Run button are used; no command line or script arguments are accepted. An open dirty document is not saved: its on-disk version runs and the result includes unsavedChanges:true. scripts.list is a side-effect-free snapshot. scripts.stop() stops the bottom-panel process; scripts.stop("demo/example.js") stops matching separate panels.

Open a workspace JSON or CSV file using grid.open("data/report.csv"). Show rows with grid.show([{ "name":"Ada" }], {"title":"Report"}); this creates an untitled grid document and does not write to disk unless the user saves it. Workspace paths are checked after realpath resolution; relative paths use the first workspace folder. In Restricted Mode an installed copy of the extension is not activated, so the command is not found; wherever it is active in an untrusted workspace, method calls and assignments are refused with code restricted (reads and $help still work). Set interactiveScript.agentAccess to false to disable calls; it defaults to true and disabled calls return code disabled.

From vscode-persephone-boards, commands.execute("interactiveScript.call", "panel.push", [["hello"]]) calls this extension. For a board with appScripting: await persephone.call("commands.execute", { args: ["interactiveScript.call", "panel.push", [["hello"]]] }).

Read guides["entries"] for accepted panel.push commands. See documentation/api.md for script commands, documentation/grid.md for grid files, and documentation/settings.md for settings. documentation/agent-access.md describes agent access for users.`;

const entries = `# panel.push entries

panel.push accepts either a string (displayed as log.log) or an object {command, data?, commandId?}. command is the wire command name. A supplied commandId updates an entry in place; new ids are generated when omitted. Every entry is validated before any are sent, so a bad entry rejects the whole batch without partial output. output and output.clear route to the Script UI output channel. The call returns {entryIds,dialogIds} immediately. Dialog ids are also returned in dialogIds; the user must click to answer, then read the result with panel.dialogResult(id). File, window, console-subscription and script lifecycle commands are refused.

Valid examples:

\`\`\`json
{"command":"log.text","data":"Heading"}
{"command":"log.log","data":"Message"}
{"command":"log.info","data":"Info"}
{"command":"log.success","data":"Done"}
{"command":"log.warn","data":"Warning"}
{"command":"log.error","data":"Error"}
{"command":"output","data":"Output channel text"}
{"command":"output.clear"}
{"command":"output.grid","data":{"data":[{"name":"Ada"}]}}
{"command":"output.text","data":{"text":"Details"}}
{"command":"output.progress","commandId":"progress-1","data":{"label":"Working","value":1,"max":2}}
{"command":"input.confirm","data":{"message":"Continue?","buttons":["Yes","No"]}}
{"command":"input.text","data":{"title":"Name"}}
{"command":"input.buttons","data":{"buttons":["Yes","No"]}}
{"command":"input.checkboxes","data":{"items":[{"label":"One","checked":true}]}}
{"command":"input.radioboxes","data":{"items":["One","Two"]}}
{"command":"input.selectRecord","data":{"records":[{"name":"Ada"}]}}
{"command":"input.date","data":{"title":"Date"}}
{"command":"input.grid","data":{"columns":[{"key":"name"}],"result":[{"name":"Ada"}]}}
{"command":"inline.select","data":{"label":"Choose","options":["One","Two"]}}
{"command":"inline.confirm","data":{"message":"Continue?"}}
{"command":"inline.text","data":{"title":"Name"}}
{"command":"inline.date","data":{"title":"Date"}}
\`\`\``;

const pages: Record<string, string> = { overview, entries };

export function createGuidesNode(): IAiVisible {
    return {
        aiVision: {
            kind: "Guides",
            summary: "Bundled guides for Script UI agent access.",
            overview: "Read guides[\"overview\"] for workflows and guides[\"entries\"] for accepted panel.push wire commands.",
            help: "Read guides[\"overview\"] for the agent access guide, and guides[\"entries\"] for panel.push command examples.",
            members: [],
            children: () => [
                { segment: '["overview"]', kind: "Guide", summary: "Call format, safety and panel, scripts and grid workflows." },
                { segment: '["entries"]', kind: "Guide", summary: "Accepted panel.push commands and valid JSON examples." },
            ],
            index: (key) => typeof key === "string" ? pages[key] : undefined,
        },
    };
}
