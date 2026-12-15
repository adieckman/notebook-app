import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { createLinkCode, joinCode, leave, linkUrl, makeCode, redeemLinkCode, syncNow, useSync, friendlyError } from '../sync';
import { QrScanner } from './QrScanner';

function ago(t: number | null) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  return m === 1 ? '1 minute ago' : `${m} minutes ago`;
}

/** Shows a QR + 6-digit code that another device can use for the next 10 minutes. */
function LinkDevice({ onDone }: { onDone: () => void }) {
  const [pin, setPin] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [err, setErr] = useState<string | null>(null);

  const make = async () => {
    setErr(null);
    setPin(null);
    try {
      const p = await createLinkCode();
      setPin(p);
      setUntil(Date.now() + 10 * 60_000);
      setQr(await QRCode.toDataURL(linkUrl(p), { margin: 0, width: 224, color: { dark: '#0b1a33', light: '#ffffff' } }));
    } catch (e) {
      setErr(friendlyError(e));
    }
  };
  useEffect(() => {
    make();
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const left = Math.max(0, Math.round((until - now) / 1000));
  const expired = pin && left === 0;

  return (
    <>
      <div className="sync-title">Link a device</div>
      {err ? (
        <p className="sync-error">{err}</p>
      ) : (
        <div className="link-box">
          {qr && !expired ? <img className="link-qr" src={qr} alt="QR code for linking" /> : <div className="link-qr" />}
          <div>
            <div className="link-pin">{pin ? `${pin.slice(0, 3)} ${pin.slice(3)}` : '··· ···'}</div>
            <div className="link-exp">
              {!pin ? 'Making a code…' : expired ? 'Expired' : `Works once, for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}
            </div>
          </div>
        </div>
      )}
      <p className="sync-hint">
        On the new device, open the app, tap the cloud, then <b>Link to my other device</b>. Scan this QR or type the 6 digits.
      </p>
      <div className="sync-actions">
        <button className="sync-link" onClick={make}>New code</button>
        <button className="sync-link" onClick={onDone}>Done</button>
      </div>
    </>
  );
}

export function SyncPanel() {
  const sync = useSync();
  const [mode, setMode] = useState<'start' | 'link' | 'scan' | 'long'>('start');
  const [input, setInput] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [linking, setLinking] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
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

  if (!sync.code) {
    return (
      <div className="popover popover-sync">
        <div className="sync-title">Sync your notebook</div>
        {mode === 'start' && (
          <>
            <p className="sync-text">Keep the same notes on your phone and computer. No account or password needed.</p>
            <button className="sync-primary" onClick={() => setMode('link')}>Link to my other device</button>
            <button className="sync-secondary" style={{ width: '100%' }} disabled={busy} onClick={() => run(() => joinCode(makeCode()))}>
              {busy ? 'Setting up…' : 'This is my first device'}
            </button>
            <button className="sync-link" onClick={() => setMode('long')}>Use my backup code</button>
          </>
        )}
        {mode === 'link' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => redeemLinkCode(pin));
            }}
          >
            <p className="sync-text">On your synced device, tap the cloud, then <b>Link a device</b>. Then scan its QR code or type the 6 digits here.</p>
            <button type="button" className="sync-secondary" style={{ width: '100%', marginBottom: 8 }} onClick={() => setMode('scan')}>
              Scan QR code
            </button>
            <input
              id="link-pin-input"
              className="sync-input pin-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000 000"
              maxLength={7}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^\d ]/g, ''))}
            />
            <button className="sync-primary" type="submit" disabled={busy || pin.replace(/\D/g, '').length !== 6}>
              {busy ? 'Linking…' : 'Link this device'}
            </button>
            <p className="sync-hint">Notes already on this device will be merged in, not lost.</p>
            <button type="button" className="sync-link" onClick={() => setMode('start')}>Back</button>
          </form>
        )}
        {mode === 'scan' && (
          <QrScanner
            onCode={(p) => {
              setPin(p);
              setMode('link');
              run(() => redeemLinkCode(p));
            }}
            onClose={() => setMode('link')}
          />
        )}
        {mode === 'long' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (input.trim()) run(() => joinCode(input));
            }}
          >
            <p className="sync-text">Type the long backup code you wrote down.</p>
            <input
              id="sync-code-input"
              className="sync-input"
              placeholder="maple-orbit-tundra-fern-427"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button className="sync-primary" type="submit" disabled={busy || !input.trim()}>
              {busy ? 'Connecting…' : 'Connect this device'}
            </button>
            <button type="button" className="sync-link" onClick={() => setMode('start')}>Back</button>
          </form>
        )}
        {err && <p className="sync-error">{err}</p>}
      </div>
    );
  }

  if (linking) {
    return (
      <div className="popover popover-sync">
        <LinkDevice onDone={() => setLinking(false)} />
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
      <button className="sync-primary" onClick={() => setLinking(true)}>Link a device</button>
      <div className="sync-section">
        <div className="pop-label">Backup code</div>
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
        <p className="sync-hint">Keep this somewhere safe. You'll only need it if you ever lose all your devices.</p>
      </div>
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
