# Grid Editor

The Grid Editor is a spreadsheet-like VS Code editor for tabular JSON and CSV files. It opens `.grid.json` and
`.grid.csv` automatically; for other JSON or CSV files, use the grid editor button in the editor title bar.

## Opening files

JSON must contain an array of objects. Other JSON shapes show **Not tabular JSON** and are read-only. If the JSON text
does not parse, the editor shows the parse error, keeps the last valid rows visible and blocks grid writes until the
text is valid again. An empty `.grid.json` opens as an empty grid.

An empty `.grid.csv` opens in CSV mode but cannot be edited until it has content. The **CSV options** popover controls
the delimiter and **First row is header** setting. Changing either re-parses the current document without writing it.
Ragged CSV rows are supported: the grid includes columns up to the longest row. Duplicate header names get suffixes
such as `x_2`, and those names are used when saving.

## Editing and columns

JSON columns are inferred from their values. Number and boolean input is validated. Invalid number input is rejected and
keeps the cell's previous value. Clearing a JSON number or boolean cell removes that property; Delete clears the
selected editable cells. A blank number entered through the editor is treated as an absent value.

Objects and arrays display as JSON text. A column containing structured values is read-only. Numeric `0` is displayed
and included in search. Click a column header to sort it: ascending, descending, then unsorted. Numbers stored as text
(typical in CSV files) sort as numbers. Search highlights matches, and Ctrl+F focuses the search field. The row count follows the
currently visible rows. Use the header funnel or Alt+Down to filter a column; active filters appear as removable chips
in the filter bar. Click and drag a header to reorder columns, or drag its edge to resize it.

The grid follows changes made in another editor or another grid editor for the same document. After an outside change,
it re-parses the text and keeps the view state for columns whose keys remain.

For JSON files, **Edit Columns** lets you show or hide columns, rename a key, change its caption or type, and add or
delete columns. Apply saves the changes together; Cancel discards them. A type change on a structured column is not
allowed. Changing a column to number converts values such as `3.14` and `1e3` to numbers; blank or invalid values such
as `12abc` are removed from the JSON rows. Captions, hidden state, column order and width are editor-session view
state; they are not stored in the JSON.
On an outside document change or undo, surviving keys keep their caption, visibility, order and width. Types are
inferred again from the new values. New keys get inferred defaults, and removed keys lose their view state. Reopening
the file resets this view state.

Each user action is saved as one document change. VS Code's document undo and redo apply to grid edits; Ctrl+Z and
Ctrl+Y outside a text input undo or redo the document, and the grid follows the resulting content. Sorting, filtering,
selection and other view state are not part of document undo.

## Copy, paste and save

The grid context menu provides Copy, Copy with headers, Copy as JSON, Copy as HTML, Paste, and row Insert/Add/Delete
actions. The toolbar's **Copy as…** menu offers JSON, CSV and formatted output. Copy uses the visible rows. Text
inputs such as Search keep VS Code's native Cut / Copy / Paste menu; the grid has its own menu.

Ctrl+C copies a selected cell or range as tab-separated values; Ctrl+Shift+C includes a header row. Ctrl+X copies and
clears editable cells. Ctrl+V pastes tab-separated clipboard data into the grid and can add rows when the pasted data
extends beyond the current rows.

The toolbar's **Save as…** menu exports JSON or CSV. CSV export includes the header when the current CSV option has
headers enabled; exporting JSON as CSV includes a header.

## Keyboard shortcuts

The grid editor's keyboard shortcuts:

| Key | Action |
| :--- | :--- |
| `←` / `→` / `↑` / `↓` | Move one cell. Hold `Shift` to extend the selection. |
| `Ctrl+←` / `Ctrl+→` | Move to the first / last column. Hold `Shift` to extend the selection. |
| `Ctrl+↑` / `Ctrl+↓`, `PageUp` / `PageDown` | Move by one viewport. Hold `Shift` to extend the selection. |
| `Home` / `End` | Move to the first / last row. Hold `Shift` to extend the selection. |
| `Ctrl+Home` / `Ctrl+End` | Move to the first / last cell. Hold `Shift` to extend the selection. |
| `Tab` / `Shift+Tab` | Move to the next / previous cell, wrapping across rows. Tab off the last cell adds a row. |
| `Ctrl+A` | Select all cells. |
| `Alt+↓` | Open the focused column's filter popover. |
| Menu key (`≣`) | Open the grid context menu at the focused cell. |
| `Enter` / `F2` | Open the cell editor. For a boolean cell, Enter toggles its value. |
| Printable key | Open the editor with that character. |
| `Space` | Toggle a boolean cell. |
| `Escape` | Cancel the active cell edit. |
| `Enter` / `Tab` / `↑` / `↓` in a text editor | Commit and move; Enter moves down. |
| `Delete` | Clear editable cells in the selection. |
| `Ctrl+Insert` | Insert blank rows above the selection. |
| `Ctrl+Delete` | Delete selected rows. |
| `Ctrl+C` | Copy the selection as tab-separated values. |
| `Ctrl+Shift+C` | Copy with a header row. |
| `Ctrl+X` | Copy, then clear editable cells. |
| `Ctrl+V` | Paste clipboard data into the grid. |

When the focus is on the last row, Down adds a row. A newly added empty row is removed if focus leaves it without a
value. Clicking an already focused cell places the text caret at the clicked position.

## Undo and redo

The editor uses VS Code's document undo history. Only data changes are undone or redone; filters, sorting, column view
state and selection are not. Undoing a document change re-parses the grid from the restored text.
