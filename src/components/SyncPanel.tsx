import { useState } from 'react';
import { joinCode, leave, makeCode, syncNow, useSync } from '../sync';

function ago(t: number | null) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  return m === 1 ? '1 minute ago' : `${m} minutes ago`;
}

export function SyncPanel() {
  const sync = useSync();
  const [mode, setMode] = useState<'start' | 'enter'>('start');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const go = async (code: string) => {
    setBusy(true);
    setErr(null);
    try {
      await joinCode(code);
      setShowCode(true);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (sync.status === 'unconfigured') {
    return (
      <div className="popover popover-sync">
        <div className="sync-title">Sync</div>
        <p className="sync-text">Sync isn't connected to a cloud database yet. Your notes are saved on this device.</p>
      </div>
    );
  }

  if (!sync.code) {
    return (
      <div className="popover popover-sync">
        <div className="sync-title">Sync your notebook</div>
        <p className="sync-text">
          One private code links your devices. There's no account and no password. Anyone with the code can see these notes, so keep it safe.
        </p>
        {mode === 'start' ? (
          <>
            <button className="sync-primary" disabled={busy} onClick={() => go(makeCode())}>
              {busy ? 'Setting up…' : 'Create my sync code'}
            </button>
            <button className="sync-link" onClick={() => setMode('enter')}>I already have a code</button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (input.trim()) go(input);
            }}
          >
            <input
              id="sync-code-input"
              className="sync-input"
              placeholder="maple-orbit-tundra-fern-427"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              autoFocus
            />
            <button className="sync-primary" type="submit" disabled={busy || !input.trim()}>
              {busy ? 'Connecting…' : 'Connect this device'}
            </button>
            <p className="sync-hint">Notes already on this device will be merged in, not lost.</p>
            <button type="button" className="sync-link" onClick={() => setMode('start')}>Back</button>
          </form>
        )}
        {err && <p className="sync-error">{err}</p>}
      </div>
    );
  }

  const statusText =
    sync.status === 'synced' ? `Synced ${ago(sync.lastSynced)}`
    : sync.status === 'syncing' || sync.status === 'connecting' ? 'Syncing…'
    : sync.status === 'offline' ? 'Offline. Changes will sync when you reconnect.'
    : sync.status === 'error' ? `Couldn't sync: ${sync.error ?? 'unknown error'}`
    : '';

  return (
    <div className="popover popover-sync">
      <div className="sync-title">
        <span className={`sync-dot s-${sync.status}`} /> Sync is on
      </div>
      <p className="sync-text">{statusText}</p>
      <div className="pop-label">Your sync code</div>
      <div className="sync-code">
        <code>{showCode ? sync.code : '•••••• •••••• •••••• ••••'}</code>
        <button className="sync-small" onClick={() => setShowCode((s) => !s)}>{showCode ? 'Hide' : 'Show'}</button>
        <button
          className="sync-small"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(sync.code!);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              setShowCode(true);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="sync-hint">Type this code on your other devices to see the same notes. Write it down somewhere safe.</p>
      <div className="sync-actions">
        <button className="sync-link" onClick={syncNow}>Sync now</button>
        {confirmLeave ? (
          <span className="sync-confirm">
            Stop syncing here?{' '}
            <button className="sync-link danger" onClick={() => { leave(); setConfirmLeave(false); }}>Yes, stop</button>{' '}
            <button className="sync-link" onClick={() => setConfirmLeave(false)}>No</button>
          </span>
        ) : (
          <button className="sync-link" onClick={() => setConfirmLeave(true)}>Stop syncing on this device</button>
        )}
      </div>
    </div>
  );
}
