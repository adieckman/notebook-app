# Notebook

A notes app on an endless graph-paper canvas. Drop **Notes** (vertical index cards) and **Snippets** (strips of torn tape for a phone number or serial number) anywhere, and drag them around.

Runs in the browser today. The plan is to add sync, photos, folders, and then wrap the same code as an iOS app.

## Using it

- **New note:** double-tap/double-click empty space, the **Note** button, or press `N`.
- **New snippet:** the **Snippet** button, or press `S`. Press Enter when done.
- **Edit:** tap an item. **Move:** drag it. **Delete:** the × on a selected item, or `Delete`.
- **Pan:** drag empty space or two-finger scroll. **Zoom:** pinch, or ctrl/cmd + scroll. Tap the % to go back to the middle.
- **Grid:** the # button sets the paper color, square size, line strength and bold-line spacing.
- **Export everything:** the ··· menu saves a `.zip` with `notebook.json` (full backup, restorable) and `notes.md` (plain text).

Empty notes are removed automatically when you leave them.

## Developing

```sh
npm install
npm run dev      # http://localhost:5173
npm run build
```

React + TypeScript + Vite. Data is saved in the browser's localStorage for now (`src/store.ts`).
