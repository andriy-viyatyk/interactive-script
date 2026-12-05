<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>

# Version Compatibility Guide

The Interactive Script extension and its JavaScript/TypeScript, Python and PowerShell libraries exchange commands over
the script's standard output and input. The libraries announce their protocol version to the extension when they send
their first command. This lets the extension identify a client that declares a newer protocol and show an update
warning.

## Protocol handshake and warning

Protocol version 1 describes clients from before the handshake. Protocol version 2 adds the one-way `hello` message
used by current libraries. The message includes the library name, its own release version and protocol version. It is
sent immediately before the first ordinary command, so importing a library or dot-sourcing the PowerShell file does
not write to the command stream.

When a run's first valid hello declares a protocol newer than the extension supports, the Script UI panel shows a
warning naming the library and its version and asks the user to update the Interactive Script extension. The warning
is informational: it does not stop the script. Equal or lower protocol versions produce no warning. Libraries from
before the handshake send no hello and receive no warning; their absence cannot distinguish an old library from a
script that does not use a library.

The warning compares declared protocol versions. It does not prove that every feature works with every extension
version. New libraries still run against old extensions because hello is one-way and receives no reply. An old
extension may forward the unknown hello command to the webview, where the default output handler stores it without a
renderer; it does not display hello content or block the script. Features that an old extension does not know about
remain unavailable.

To update a library, use the package manager for that language:

- JavaScript/TypeScript: `npm update interactive-script-js`
- Python: `pip install --upgrade interactive-script-py`
- PowerShell: copy the latest `interactive-script-ps.ps1` from the project repository.

To update the extension, open VS Code's Extensions view, find **Interactive Script**, apply the available update, and
reload VS Code if prompted.

## Installing Older Extension Versions

In situations where a specific client library version is required for compatibility, or if you encounter issues with the latest extension update, you have the option to install an older version of the "Interactive Script" VS Code extension.

To do this:

1.  Go to the Extensions view in VS Code (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2.  Search for "Interactive Script".
3.  Click on the "Interactive Script" entry to open its details page.
4.  On the extension's detail page, click the **gear icon** (⚙️) or the **"Uninstall" dropdown** (next to the "Disable" or "Uninstall" button).
5.  From the dropdown menu, select **"Install Another Version..."**.
6.  A list of available older versions will appear. Select the version you wish to install.

VS Code will then install the selected older version of the extension. For releases before the handshake, check the [compatibility matrix](#compatibility-matrix-before-the-handshake) to pick matching library versions.

## Compatibility matrix before the handshake

This is the historical compatibility matrix for releases before protocol handshakes. It is preserved as a reference;
it does not describe the newer protocol warning behavior.

| VS Code Extension Version | `interactive-script-js` Version | `interactive-script-py` Version | `interactive-script-ps` Version |
| :--- | :--- | :--- | :--- |
| 1.0.9 | 1.0.7 | 1.0.7 | 1.0.1 |
| 1.0.8 | 1.0.6 | 1.0.6 | 1.0.0 |
| 1.0.7 | 1.0.6 | 1.0.6 |
| 1.0.6 | 1.0.5 | 1.0.5 |
| 1.0.5 | 1.0.4 | 1.0.4 |
| 1.0.4 | 1.0.3 | 1.0.3 |
| 1.0.3 | 1.0.3 | 1.0.3 |

---

<div style="text-align: right;">
    <a href="documentation.md">Back to Documentation Home</a>
</div>
