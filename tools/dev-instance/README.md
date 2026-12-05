# Isolated VS Code development instance

The commands in this directory use isolated user-data and extension folders under `.vscode-test/`.

Use `node tools/dev-instance/index.mjs start` for an Extension Development Host. To check an installed package,
build a VSIX and pass its path to `start --fresh --vsix`. The instance installs it with the matching VS Code CLI and
starts without `--extensionDevelopmentPath`:

```powershell
npm run build
node tools/dev-instance/index.mjs start --fresh --vsix "C:\path with spaces\interactive-script.vsix"
```

Stop an already running instance before requesting `--vsix`. `restart --hard` preserves the VSIX path and mode;
`--build` recompiles the extension but does not rebuild or reinstall the packaged VSIX. Rebuild the package and start
again to check package changes.

See `node tools/dev-instance/index.mjs --help` for the command list.
