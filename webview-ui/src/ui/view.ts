export abstract class View<P> {
    readonly root: HTMLElement;
    protected props: P;
    private readonly cleanups: Array<() => void> = [];
    private readonly children = new Set<View<any>>();
    private mounted = false;
    private disposed = false;

    protected constructor(root: HTMLElement, props: P) {
        this.root = root;
        this.props = props;
    }

    mount(): HTMLElement {
        if (this.disposed) throw new Error("Cannot mount a disposed view");
        if (this.mounted) return this.root;
        try {
            this.mounted = true;
            this.onMount();
            this.onUpdate(this.props);
            return this.root;
        } catch (error) {
            try { this.dispose(); } catch { /* Preserve the mount failure. */ }
            throw error;
        }
    }

    update(props: P): void {
        if (this.disposed) return;
        this.props = props;
        if (this.mounted) this.onUpdate(props);
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        let firstError: unknown;
        let hasError = false;
        for (const child of [...this.children].reverse()) {
            try { child.dispose(); } catch (error) { if (!hasError) { firstError = error; hasError = true; } }
        }
        this.children.clear();
        for (const cleanup of this.cleanups.splice(0).reverse()) {
            try { cleanup(); } catch (error) { if (!hasError) { firstError = error; hasError = true; } }
        }
        if (hasError) throw firstError;
    }

    protected own(cleanup: () => void): void {
        if (this.disposed) {
            cleanup();
            return;
        }
        this.cleanups.push(cleanup);
    }

    protected listen<K extends keyof HTMLElementEventMap>(
        element: HTMLElement,
        type: K,
        handler: (event: HTMLElementEventMap[K]) => void,
        options?: boolean | AddEventListenerOptions
    ): void {
        element.addEventListener(type, handler as EventListener, options);
        this.own(() => element.removeEventListener(type, handler as EventListener, options));
    }

    protected child<T extends View<any>>(view: T): T {
        if (this.children.has(view)) throw new Error("Child view is already registered");
        this.children.add(view);
        this.own(() => this.children.delete(view));
        return view;
    }

    protected onMount(): void {}
    protected abstract onUpdate(props: P): void;
}
