import { injectStyles, showMenu as showAvGridMenu } from "av-grid";
import type { MenuOptions } from "av-grid";

export function showMenu(options: MenuOptions): ReturnType<typeof showAvGridMenu> {
    injectStyles();
    return showAvGridMenu(options);
}
