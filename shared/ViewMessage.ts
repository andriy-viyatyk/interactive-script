import { randomUUID } from "./randomUUID";

export type Command =
    | "hello"
    | "view.ready"
    | "script.start"
    | "script.stop"
    | "ping"
    | "clear"
    | "output"
    | "output.clear"
    | "log.text"
    | "log.log"
    | "log.info"
    | "log.success"
    | "log.warn"
    | "log.error"
    | "input.confirm"
    | "input.text"
    | "input.buttons"
    | "input.checkboxes"
    | "input.radioboxes"
    | "input.selectRecord"
    | "input.date"
    | "input.grid"
    | "inline.select"
    | "inline.confirm"
    | "inline.text"
    | "inline.date"
    | "output.grid"
    | "output.text"
    | "output.progress"
    | "window.grid"
    | "window.text"
    | "on.console.log"
    | "on.console.error"
    | "off.console.log"
    | "off.console.error"
    | "file.open"
    | "file.save"
    | "file.openFolder"
    | "file.showOpen"
    | "file.showSave"
    | "file.showOpenFolder"
    | "file.exists";

export interface ViewMessage<T = any, C extends string = Command> {
    command: C;
    commandId: string;
    data?: T;
    isEvent?: boolean;
}

export function newMessage<T, C extends string = Command>(
    command: C,
    data?: T,
    commandId?: string,
    isEvent?: boolean
): ViewMessage<T, C> {
    return {
        command,
        commandId: commandId || randomUUID(),
        data,
        isEvent
    };
}

export interface Styles {
    [key: string]: string | number;
}

export type TextWithStyle = { text: string; styles?: Styles };
export type UiTextBlock = string | TextWithStyle;
export type UiText = string | UiTextBlock[];

export function isUiText(text: any): text is UiText {
    return typeof text === "string" || Array.isArray(text);
}

export function uiTextToString(uiText?: UiText): string {
    if (uiText === undefined) {
        return "";
    }

    if (typeof uiText === "string") {
        return uiText;
    }

    if (Array.isArray(uiText)) {
        return uiText
            .map((block) => (typeof block === "string" ? block : block.text))
            .join("");
    }

    return "";
}
