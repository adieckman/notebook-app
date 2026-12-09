import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import type { NotebookDoc } from './types';
import { folderPath, normalizeDoc } from './store';
import { extFor, getPhoto } from './photos';

function toMarkdown(doc: NotebookDoc): string {
  const items = Object.values(doc.items).sort((a, b) => a.createdAt - b.createdAt);
  const notes = items.filter((i) => i.kind === 'note');
  const snippets = items.filter((i) => i.kind === 'snippet');
  const photos = items.filter((i) => i.kind === 'photo');
  const date = (t: number) => new Date(t).toISOString().slice(0, 10);
  let md = `# My notebook\n\nExported ${new Date().toLocaleString()}\n\n## Notes\n\n`;
  for (const n of notes) {
    const where = folderPath(doc.items, n.parent).map((f) => f.title.trim() || 'Untitled folder').join(' / ');
    md += `### ${n.title.trim() || '(untitled)'}\n\n_${date(n.createdAt)}${where ? ` · in ${where}` : ''}_\n\n${n.body.trim()}\n\n`;
  }
  md += `## Snippets\n\n`;
  for (const s of snippets) {
    const where = folderPath(doc.items, s.parent).map((f) => f.title.trim() || 'Untitled folder').join(' / ');
    md += `- ${s.body.trim().replace(/\n/g, ' / ') || '(empty)'}${where ? ` _(in ${where})_` : ''}\n`;
  }
  if (photos.length) {
    md += `\n## Photos\n\n`;
    for (const p of photos) md += `- photos/${p.imageId} (${date(p.createdAt)})\n`;
  }
  return md;
}

const README = `This is a complete export of your notebook.

notebook.json  Every note and snippet with its position on the canvas, and your grid settings.
               Import this file into the app to restore everything exactly.
notes.md       The same notes as plain text, readable in any text editor.
photos/        Every photo on the canvas, as ordinary image files.
`;

export async function exportEverything(doc: NotebookDoc) {
  const files: Record<string, Uint8Array> = {
    'notebook.json': strToU8(JSON.stringify(doc, null, 2)),
    'README.txt': strToU8(README),
  };
  const names: Record<string, string> = {};
  for (const it of Object.values(doc.items)) {
    if (it.kind !== 'photo' || !it.imageId) continue;
    const blob = await getPhoto(it.imageId);
    if (!blob) continue;
    const name = `${it.imageId}.${extFor(blob.type)}`;
    names[it.imageId] = name;
    files[`photos/${name}`] = new Uint8Array(await blob.arrayBuffer());
  }
  files['notes.md'] = strToU8(toMarkdown(doc).replace(/photos\/([\w-]+) /g, (m, id) => (names[id] ? `photos/${names[id]} ` : m)));
  const zip = zipSync(files, { level: 0 });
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

const TYPES: Record<string, string> = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', jpg: 'image/jpeg' };

/** Reads an exported .zip (with photos) or a bare notebook.json file. */
export async function readImportFile(file: File): Promise<{ doc: NotebookDoc; photos: Record<string, Blob> }> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let text: string;
  const photos: Record<string, Blob> = {};
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const files = unzipSync(buf);
    const json = files['notebook.json'];
    if (!json) throw new Error('This zip has no notebook.json inside.');
    text = strFromU8(json);
    for (const [path, data] of Object.entries(files)) {
      const m = path.match(/^photos\/(.+)\.(\w+)$/);
      if (m) photos[m[1]] = new Blob([data], { type: TYPES[m[2]] ?? 'image/jpeg' });
    }
  } else {
    text = strFromU8(buf);
  }
  const doc = normalizeDoc(JSON.parse(text));
  if (!doc) throw new Error('This file does not look like a notebook export.');
  return { doc, photos };
}
