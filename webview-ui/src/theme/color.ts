const color = {
    background: {
        default: "var(--p-bg)",
        dark: "var(--p-bg-dark)",
        light: "var(--p-panel)",
        selection: "var(--p-accent)",
    },
    text: {
        default: "var(--p-text)",
        dark: "var(--p-text)",
        light: "var(--p-text-muted)",
        selection: "var(--p-accent-text)",
    },
    icon: {
        default: "var(--p-text)",
        dark: "var(--p-text)",
        light: "var(--p-text-muted)",
        disabled: "var(--p-text-muted)",
        selection: "var(--p-accent-text)",
        active: "var(--p-accent-hover)",
    },
    border: {
        active: "var(--p-accent-hover)",
        default: "var(--p-border)",
        light: "var(--p-border-light)",
    },
    shadow: {
        default: "var(--p-shadow)",
    },
    grid: {
        headerCellBackground: "var(--p-bg-dark)",
        headerCellColor: "var(--p-text)",
        dataCellBackground: "var(--p-bg)",
        borderColor: "var(--p-border)",
        dataCellColor: "var(--p-text)",
        selectionColor: {
            selected: "var(--p-scrollbar-thumb)",
            hovered: "var(--p-scrollbar-thumb)",
            border: "var(--p-grid-selection-border)",
            borderLight: "var(--p-border)",
        },
    },
    misc: {
        blue: "var(--p-info)",
        green: "var(--p-success)",
        red: "var(--p-error)",
        yellow: "var(--p-warning)",
        cian: "var(--p-accent)",
    },
};

export default color;
