import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item } from '../types';
import { colorHex } from '../themes';
import { folderPath } from '../store';

interface Props {
  items: Record<string, Item>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (id: string) => void;
}

const SEARCHABLE = new Set(['note', 'snippet', 'folder']);

function label(it: Item) {
  const firstLine = it.body.split('\n').find((l) => l.trim()) ?? '';
  if (it.kind === 'folder') return it.title.trim() || 'Untitled folder';
  if (it.kind === 'snippet') return firstLine || 'Empty snippet';
  return it.title.trim() || firstLine || 'Untitled note';
}

/** A short piece of the text around the first match, with the matched words marked. */
function excerpt(text: string, words: string[]) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  let at = -1;
  for (const w of words) {
    const i = lower.indexOf(w);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return null;
  const start = Math.max(0, at - 30);
  const piece = (start > 0 ? '…' : '') + flat.slice(start, start + 110) + (start + 110 < flat.length ? '…' : '');
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return piece.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export function Search({ items, open, onOpenChange, onPick }: Props) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) onOpenChange(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open, onOpenChange]);

  const words = useMemo(() => q.toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const results = useMemo(() => {
    if (!words.length) return [];
    const out: { it: Item; score: number }[] = [];
    for (const it of Object.values(items)) {
      if (!SEARCHABLE.has(it.kind)) continue;
      const title = it.title.toLowerCase();
      const hay = `${title}\n${it.body.toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) continue;
      const inTitle = words.filter((w) => title.includes(w)).length;
      out.push({ it, score: inTitle * 1e13 + it.updatedAt });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 40).map((r) => r.it);
  }, [items, words]);

  useEffect(() => setActive(0), [q]);

  const pick = (id: string) => {
    onOpenChange(false);
    onPick(id);
  };

  return (
    <div className="search" ref={boxRef} onPointerDown={(e) => e.stopPropagation()}>
      {!open ? (
        <button className="search-btn" onClick={() => onOpenChange(true)} title="Search (/ or ⌘K)" aria-label="Search">
          <SearchIcon />
        </button>
      ) : (
        <div className="search-box">
          <div className="search-field">
            <SearchIcon />
            <input
              ref={inputRef}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              value={q}
              placeholder="Search your notes"
              aria-label="Search your notes"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.preventDefault(); onOpenChange(false); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
                else if (e.key === 'Enter' && results[active]) { e.preventDefault(); pick(results[active].id); }
              }}
            />
            {q && <button className="search-clear" onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label="Clear">×</button>}
          </div>
          {words.length > 0 && (
            <div className="search-results" role="listbox">
              {results.length === 0 && <div className="search-empty">Nothing matches “{q.trim()}”.</div>}
              {results.map((it, i) => {
                const path = folderPath(items, it.parent).map((f) => f.title.trim() || 'Untitled folder');
                const body = it.kind === 'folder' ? null : excerpt(it.kind === 'note' ? it.body : it.body, words);
                return (
                  <button
                    key={it.id}
                    role="option"
                    aria-selected={i === active}
                    className={`search-result${i === active ? ' active' : ''}`}
                    onPointerEnter={() => setActive(i)}
                    onClick={() => pick(it.id)}
                  >
                    <span className={`search-kind kind-${it.kind}`} style={{ background: colorHex(it.kind, it.color) }} />
                    <span className="search-text">
                      <span className="search-title">{label(it)}</span>
                      {body && it.kind === 'note' && <span className="search-excerpt">{body}</span>}
                      <span className="search-where">{path.length ? `in ${path.join(' / ')}` : 'on Home'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const SearchIcon = () => (
  <svg className="flat-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
    <circle cx="8.5" cy="8.5" r="5.6" fill="#c3cee3" />
    <circle cx="8.5" cy="8.5" r="3.7" fill="#16223a" />
    <rect x="12.2" y="11.4" width="3" height="7.4" rx="1.4" transform="rotate(-45 13.7 15.1)" fill="#f3c877" />
  </svg>
);
