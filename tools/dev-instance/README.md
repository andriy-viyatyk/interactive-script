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

Use `start --extension <dir>` one or more times to load extra development extensions beside this repository. This
cannot be combined with `--no-extension` or `--vsix`; hard restart retains the extra extension paths. Use
`start --restricted` to copy `fixtures/restricted` to a unique OS temp folder and launch it with workspace trust enabled.
The restricted copy is recreated on hard restart. `--restricted` cannot be combined with `--workspace`.

See `node tools/dev-instance/index.mjs --help` for the command list.
