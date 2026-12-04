import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import type { NotebookDoc } from './types';
import { normalizeDoc } from './store';

function toMarkdown(doc: NotebookDoc): string {
  const items = Object.values(doc.items).sort((a, b) => a.createdAt - b.createdAt);
  const notes = items.filter((i) => i.kind === 'note');
  const snippets = items.filter((i) => i.kind === 'snippet');
  const date = (t: number) => new Date(t).toISOString().slice(0, 10);
  let md = `# My notebook\n\nExported ${new Date().toLocaleString()}\n\n## Notes\n\n`;
  for (const n of notes) {
    md += `### ${n.title.trim() || '(untitled)'}\n\n_${date(n.createdAt)}_\n\n${n.body.trim()}\n\n`;
  }
  md += `## Snippets\n\n`;
  for (const s of snippets) md += `- ${s.body.trim() || '(empty)'}\n`;
  return md;
}

const README = `This is a complete export of your notebook.

notebook.json  Every note and snippet with its position on the canvas, and your grid settings.
               Import this file into the app to restore everything exactly.
notes.md       The same notes as plain text, readable in any text editor.
`;

export function exportEverything(doc: NotebookDoc) {
  const zip = zipSync({
    'notebook.json': strToU8(JSON.stringify(doc, null, 2)),
    'notes.md': strToU8(toMarkdown(doc)),
    'README.txt': strToU8(README),
  });
  const blob = new Blob([zip], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `notebook-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Reads an exported .zip or notebook.json file. */
export async function readImportFile(file: File): Promise<NotebookDoc> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let text: string;
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const files = unzipSync(buf);
    const json = files['notebook.json'];
    if (!json) throw new Error('This zip has no notebook.json inside.');
    text = strFromU8(json);
  } else {
    text = strFromU8(buf);
  }
  const doc = normalizeDoc(JSON.parse(text));
  if (!doc) throw new Error('This file does not look like a notebook export.');
  return doc;
}
