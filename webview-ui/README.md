# Webview UI

This folder contains the framework-free TypeScript webview for the extension. Vite builds the entry and its dynamic
views into the repository's `media/` folder. The host reads the first CSS file listed for `index.html` in Vite's
manifest, so keep that manifest entry and its CSS reference intact.

## Development

Install dependencies in this folder, then run:

```sh
npm start
```

Vite serves a development mock using `src/mock-data.ts` and `mock/test.json` (or `mock/test.csv`). To open the UI kit
gallery instead, use the dev server URL with `?gallery=1`; `?theme=dark`, `?theme=light` and
`?theme=high-contrast` select its preview theme. The ordinary mock starts the grid editor from the fixture data.

## Build and lint

```sh
npm run build
npm run lint
```

The build runs strict TypeScript project checks before Vite. The webview uses the local kit in `src/ui/`, av-grid,
and static CSS driven by VS Code theme variables. The Script UI and grid editor are separate dynamic views mounted by
`src/main.ts`.
