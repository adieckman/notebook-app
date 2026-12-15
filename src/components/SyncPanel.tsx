import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { createLinkCode, joinCode, leave, linkUrl, makeCode, redeemLinkCode, syncNow, useSync, friendlyError, getSyncCode } from '../sync';
import { QrScanner } from './QrScanner';

function ago(t: number | null) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  return m === 1 ? '1 minute ago' : `${m} minutes ago`;
}

/**
 * One simple Sync panel, the same on every device:
 *  - this device's 6-digit code and QR (sync turns itself on the first time you open it),
 *  - a box to type a code from another device (or scan its QR),
 *  - the backup code and "stop syncing" tucked away at the bottom.
 */
export function SyncPanel() {
  const sync = useSync();
  const [pin, setPin] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [entry, setEntry] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [more, setMore] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const making = useRef(false);

  // Make (or renew) this device's code. The first time, this quietly turns sync on.
  const make = async () => {
    if (making.current) return;
    making.current = true;
    setCodeErr(null);
    try {
      if (!getSyncCode()) await joinCode(makeCode());
      const p = await createLinkCode();
      setPin(p);
      setUntil(Date.now() + 10 * 60_000);
      setQr(await QRCode.toDataURL(linkUrl(p), { margin: 0, width: 224, color: { dark: '#0b1a33', light: '#ffffff' } }));
    } catch (e) {
      setCodeErr(friendlyError(e));
    } finally {
      making.current = false;
    }
  };
  useEffect(() => {
    if (sync.status !== 'unconfigured') make();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.round((until - now) / 1000));
  // Codes last 10 minutes; a fresh one appears on its own.
  useEffect(() => {
    if (pin && left === 0) make();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin, left === 0]);

  const link = async (code: string) => {
    setBusy(true);
    setErr(null);
    try {
      await redeemLinkCode(code);
      setEntry('');
      setLinked(true);
      setPin(null);
      make(); // this device's own code now belongs to the shared notebook
    } catch (e) {
      setErr(friendlyError(e));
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

  if (scanning) {
    return (
      <div className="popover popover-sync">
        <QrScanner onCode={(p) => { setScanning(false); link(p); }} onClose={() => setScanning(false)} />
      </div>
    );
  }

  const statusText =
    sync.status === 'synced' ? `Synced ${ago(sync.lastSynced)}`
    : sync.status === 'syncing' || sync.status === 'connecting' ? 'Syncing…'
    : sync.status === 'offline' ? 'Offline. Changes will sync when you reconnect.'
    : sync.status === 'error' ? sync.error ?? "Couldn't sync."
    : 'Setting up…';
  const digits = entry.replace(/\D/g, '');

  return (
    <div className="popover popover-sync">
      {/* The menu header already says "Sync"; here just a quiet status line. */}
      <div className="sync-statusline">
        <span className={`sync-dot s-${sync.status}`} /> {statusText}
      </div>

      <div className="link-box">
        {qr && left > 0 ? <img className="link-qr" src={qr} alt="QR code for linking" /> : <div className="link-qr" />}
        <div>
          <div className="pop-label">This device's code</div>
          <div className="link-pin">{pin && left > 0 ? `${pin.slice(0, 3)} ${pin.slice(3)}` : '··· ···'}</div>
          <div className="link-exp">
            {codeErr ? <button className="sync-link" onClick={make}>Try again</button>
              : !pin ? 'Making a code…'
              : `Good for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
          </div>
        </div>
      </div>
      {codeErr && <p className="sync-error">{codeErr}</p>}
      <p className="sync-hint">Scan this with your other device, or type the code into its Sync menu.</p>

      <form
        className="sync-section"
        onSubmit={(e) => {
          e.preventDefault();
          if (digits.length === 6) link(digits);
        }}
      >
        <div className="pop-label">Have a code from another device?</div>
        <div className="sync-row">
          <input
            className="sync-input pin-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000 000"
            maxLength={7}
            value={entry}
            onChange={(e) => { setEntry(e.target.value.replace(/[^\d ]/g, '')); setLinked(false); }}
            aria-label="Code from another device"
          />
          <button type="button" className="sync-scan" onClick={() => setScanning(true)} title="Scan a QR code" aria-label="Scan a QR code">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
              <circle cx="12" cy="12" r="3.2" />
            </svg>
          </button>
        </div>
        <button className="sync-primary" type="submit" disabled={busy || digits.length !== 6}>
          {busy ? 'Linking…' : 'Link'}
        </button>
        {linked && !err && <p className="sync-ok">Linked. Both devices now share the same notes.</p>}
        {!linked && !err && <p className="sync-hint">Notes on this device are merged in, not lost.</p>}
        {err && <p className="sync-error">{err}</p>}
      </form>

      <button className="sync-link sync-more" onClick={() => setMore((m) => !m)}>{more ? 'Less' : 'More'}</button>
      {more && sync.code && (
        <div className="sync-section">
          <div className="pop-label">Backup code</div>
          <div className="sync-code">
            <code>{showCode ? sync.code : '•••••• •••••• •••••• ••••'}</code>
            <button className="sync-small" onClick={() => setShowCode((v) => !v)}>{showCode ? 'Hide' : 'Show'}</button>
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
          <p className="sync-hint">Keep this somewhere safe. It gets your notes back if you ever lose every device.</p>
          <BackupEntry />
          <div className="sync-actions">
            <button className="sync-link" onClick={syncNow}>Sync now</button>
            {confirmLeave ? (
              <span className="sync-confirm">
                Stop syncing here?{' '}
                <button className="sync-link danger" onClick={() => { leave(); setConfirmLeave(false); setPin(null); }}>Yes, stop</button>{' '}
                <button className="sync-link" onClick={() => setConfirmLeave(false)}>No</button>
              </span>
            ) : (
              <button className="sync-link" onClick={() => setConfirmLeave(true)}>Stop syncing on this device</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Restore from a written-down backup code. */
function BackupEntry() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!open) return <button className="sync-link" onClick={() => setOpen(true)}>Use a backup code instead</button>;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!input.trim()) return;
        setBusy(true);
        setErr(null);
        try { await joinCode(input); setOpen(false); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
      }}
    >
      <input className="sync-input" placeholder="maple-orbit-tundra-fern-427" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={input} onChange={(e) => setInput(e.target.value)} />
      <button className="sync-primary" type="submit" disabled={busy || !input.trim()}>{busy ? 'Connecting…' : 'Use backup code'}</button>
      {err && <p className="sync-error">{err}</p>}
    </form>
  );
}
