import { StrictMode, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { Global } from "@emotion/react";
import { Poppers } from "./dialogs/Poppers";
import { showPopupMenu } from "./dialogs/showPopupMenu";
import { globalStyles } from "./theme/global-styles";

let contextMenuInstalled = false;

export function mountReactView(root: HTMLElement, Component: ComponentType): void {
    if (!contextMenuInstalled) {
        document.addEventListener("contextmenu", (event) => {
            showPopupMenu(event.clientX, event.clientY, []);
            event.preventDefault();
        });
        contextMenuInstalled = true;
    }
    createRoot(root).render(
        <StrictMode>
            <DndProvider backend={HTML5Backend}>
                <Global styles={globalStyles} />
                <Component />
                <Poppers />
            </DndProvider>
        </StrictMode>
    );
}
