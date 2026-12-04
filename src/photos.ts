import { createStore, get, set, keys } from 'idb-keyval';
import { useEffect, useState } from 'react';

// Photo files live in the browser's IndexedDB (much roomier than localStorage).
const photoDb = createStore('notebook-photos', 'files');

const listeners = new Map<string, Set<() => void>>();
function notify(id: string) {
  listeners.get(id)?.forEach((l) => l());
}

export async function putPhoto(id: string, blob: Blob) {
  await set(id, blob, photoDb);
  urlCache.delete(id);
  notify(id);
}

export function getPhoto(id: string): Promise<Blob | undefined> {
  return get<Blob>(id, photoDb);
}

export async function allPhotoIds(): Promise<string[]> {
  return (await keys(photoDb)).map(String);
}

const urlCache = new Map<string, string>();

/** Object URL for a stored photo, or null while it's missing (e.g. still downloading). */
export function usePhotoUrl(id: string): string | null {
  const [url, setUrl] = useState<string | null>(() => urlCache.get(id) ?? null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const load = async () => {
      if (urlCache.has(id)) return setUrl(urlCache.get(id)!);
      const blob = await getPhoto(id);
      if (!alive || !blob) return;
      const u = URL.createObjectURL(blob);
      urlCache.set(id, u);
      setUrl(u);
    };
    load();
    const set = listeners.get(id) ?? new Set();
    set.add(load);
    listeners.set(id, set);
    return () => {
      alive = false;
      set.delete(load);
    };
  }, [id]);
  return url;
}

const MAX_SIDE = 2400;

/** Shrinks very large photos (keeps them sharp but sync-friendly) and reads their size. */
export async function preparePhoto(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bmp = await createImageBitmap(file);
  const { width, height } = bmp;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const keepOriginal = scale === 1 && file.size < 2_500_000 && /^image\/(jpeg|png|webp|gif)$/.test(file.type);
  if (keepOriginal) {
    bmp.close();
    return { blob: file, width, height };
  }
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not process image'))), 'image/jpeg', 0.88),
  );
  return { blob, width: w, height: h };
}

export function extFor(type: string) {
  return ({ 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' } as Record<string, string>)[type] ?? 'jpg';
}
