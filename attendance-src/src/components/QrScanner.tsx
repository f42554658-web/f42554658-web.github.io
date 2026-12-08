import { useEffect, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeScannerState } from "html5-qrcode";

interface Props {
  onDecode: (text: string) => void;
  paused?: boolean;
}

export function QrScanner({ onDecode, paused }: Props) {
  const elId = "qr-scanner-region";
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onDecodeRef = useRef(onDecode);
  onDecodeRef.current = onDecode;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let scanner: Html5Qrcode | null = null;
    try {
      scanner = new Html5Qrcode(elId, { verbose: false });
    } catch (e) {
      setError(String(e));
      return;
    }
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decoded) => onDecodeRef.current(decoded),
        () => {},
      )
      .catch((err) => {
        if (!cancelled) {
          console.error("Camera start failed:", err);
          setError(
            "Could not access camera. Please allow camera permission and reload.",
          );
        }
      });

    return () => {
      cancelled = true;
      const s = scannerRef.current;
      scannerRef.current = null;
      if (!s) return;
      try {
        const state = s.getState();
        if (
          state === Html5QrcodeScannerState.SCANNING ||
          state === Html5QrcodeScannerState.PAUSED
        ) {
          s.stop()
            .then(() => {
              try {
                s.clear();
              } catch {
                /* ignore */
              }
            })
            .catch(() => {});
        } else {
          try {
            s.clear();
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* ignore */
      }
    };
  }, []);

  useEffect(() => {
    const s = scannerRef.current;
    if (!s) return;
    try {
      const state = s.getState();
      if (paused && state === Html5QrcodeScannerState.SCANNING) {
        s.pause(true);
      } else if (!paused && state === Html5QrcodeScannerState.PAUSED) {
        s.resume();
      }
    } catch {
      /* ignore */
    }
  }, [paused]);

  return (
    <div className="space-y-2">
      <div
        id={elId}
        className="w-full overflow-hidden rounded-2xl border border-border bg-black"
        style={{ minHeight: 320 }}
      />
      {error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
