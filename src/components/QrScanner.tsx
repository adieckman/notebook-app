import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

/** Camera view that calls onCode with the 6-digit code from a "link a device" QR. */
export function QrScanner({ onCode, onClose }: { onCode: (pin: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let done = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const tick = () => {
          if (done) return;
          if (v.videoWidth) {
            const scale = Math.min(1, 640 / v.videoWidth);
            canvas.width = v.videoWidth * scale;
            canvas.height = v.videoHeight * scale;
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const found = jsQR(img.data, img.width, img.height);
            const m = found?.data.match(/#link=(\d{6})/) ?? found?.data.match(/^(\d{6})$/);
            if (m) {
              done = true;
              onCode(m[1]);
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setErr('Camera not available. Type the 6-digit code instead.');
      }
    })();
    return () => {
      done = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <div className="scanner">
      {err ? <p className="sync-error">{err}</p> : <video ref={video} playsInline muted />}
      {!err && <div className="scanner-frame" />}
      <button className="sync-link" onClick={onClose}>Cancel</button>
    </div>
  );
}
