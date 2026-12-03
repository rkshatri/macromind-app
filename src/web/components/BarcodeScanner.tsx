import { useEffect, useRef, useState } from 'react';
import { cleanCode, createDetector } from '../lib/barcode';
import { Icon } from './Icon';

type Phase = 'starting' | 'scanning' | 'error';

/** Full-screen rear-camera scanner. Calls onDetected once with the digits, then stops the camera. */
export function BarcodeScanner({ onDetected, onClose }: { onDetected: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<Phase>('starting');
  const [error, setError] = useState('');
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    dialogRef.current?.showModal();
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer = 0;

    const stop = () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser can’t use the camera. Type the digits under the barcode instead.');
        setPhase('error');
        return;
      }
      try {
        const [s, detector] = await Promise.all([
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }),
          createDetector(),
        ]);
        stream = s;
        if (stopped) return stop();
        const v = videoRef.current!;
        v.srcObject = s;
        await v.play();
        setPhase('scanning');
        const tick = async () => {
          if (stopped) return;
          try {
            if (v.readyState >= 2) {
              const codes = await detector.detect(v);
              const hit = codes.map((c) => cleanCode(c.rawValue)).find((c) => c.length >= 8);
              if (hit && !stopped) {
                navigator.vibrate?.(60);
                stop();
                onDetectedRef.current(hit);
                return;
              }
            }
          } catch {
            /* a frame failed to decode; keep going */
          }
          timer = window.setTimeout(tick, 180);
        };
        void tick();
      } catch (e) {
        const name = (e as Error)?.name;
        setError(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'Camera access is blocked. Allow the camera for MacroMind in your browser settings, or type the digits instead.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'No camera found on this device. Type the digits under the barcode instead.'
              : 'Couldn’t start the scanner. Type the digits under the barcode instead.',
        );
        setPhase('error');
        stop();
      }
    })();

    return stop;
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="scanner"
      aria-label="Scan a barcode"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <video ref={videoRef} className="scanner-video" playsInline muted aria-hidden="true" />
      <div className="scanner-ui">
        <div className="scanner-top">
          <button type="button" className="icon-btn scanner-close" aria-label="Close scanner" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {phase !== 'error' && <div className="scanner-frame" aria-hidden="true" />}
        <p className="scanner-msg" role="status" aria-live="polite">
          {phase === 'starting' && 'Starting camera…'}
          {phase === 'scanning' && 'Point at the barcode. Hold steady.'}
          {phase === 'error' && error}
        </p>
        {phase === 'error' && (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Type the digits
          </button>
        )}
      </div>
    </dialog>
  );
}
