import type { IAiVisible } from "./aiVisionLoader";
import { createGuidesNode } from "./guidesNode";
import { createPanelNode } from "./panelNode";
import { createScriptsNode } from "./scriptsNode";
import { createGridNode } from "./gridNode";

export function createAgentTree(): IAiVisible {
    const panel = createPanelNode();
    const scripts = createScriptsNode();
    const grid = createGridNode();
    const guides = createGuidesNode();
    const overview = "Drive Script UI through interactiveScript.call(path, args), or object form {path, args}. Use args: [] for zero-argument methods and $help on panel, scripts, grid or guides. Check the returned error field; see guides[\"overview\"] for examples and safety rules.";
    return {
        aiVision: {
            kind: "InteractiveScript",
            summary: "Agent access to Script UI.",
            overview,
            // $help prints the overview and then this text, so it adds to the overview instead of repeating it.
            help: "Read guides[\"entries\"] for the panel.push entry format. Dialogs are answered only by the user's click. Method calls and assignments are refused in Restricted Mode, and every call is refused while the interactiveScript.agentAccess setting is off.",
            members: [
                { name: "panel", kind: "property", summary: "Show and read the Script UI panel.", node: true },
                { name: "scripts", kind: "property", summary: "Run, stop and inspect workspace scripts.", node: true },
                { name: "grid", kind: "property", summary: "Open grid files and show untitled grid data.", node: true },
                { name: "guides", kind: "property", summary: "Short guides for agent access.", node: true },
            ],
            provide(name) {
                if (name === "panel") return { value: panel };
                if (name === "scripts") return { value: scripts };
                if (name === "grid") return { value: grid };
                if (name === "guides") return { value: guides };
                return undefined;
            },
        },
    };
}
