import React, { useEffect, useRef, useState } from 'react';
import { Camera, QrCode, Search, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (result: { type: 'customer' | 'garment_tag' | 'order'; data: any }) => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({ open, onClose, onDetected }) => {
  const [manualCode, setManualCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraSupported, setCameraSupported] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setCameraSupported(typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia));
  }, []);

  const stopCamera = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setError('');
      setManualCode('');
    }
    return () => stopCamera();
  }, [open]);

  const resolveCode = async (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    try {
      const res = await lavaPressingApi.scanQrCode(clean);
      stopCamera();
      if (res.type === 'customer') {
        onDetected({ type: 'customer', data: res });
      } else if (res.type === 'garment_tag') {
        onDetected({ type: 'garment_tag', data: res.item });
      } else if (res.type === 'order') {
        onDetected({ type: 'order', data: res.order });
      }
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Code QR introuvable dans votre pressing.');
    } finally {
      setLoading(false);
    }
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      const BarcodeDetectorCtor = (window as any).BarcodeDetector;
      if (BarcodeDetectorCtor) {
        const detector = new BarcodeDetectorCtor({ formats: ['qr_code', 'code_128'] });
        timerRef.current = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes && codes.length > 0 && codes[0].rawValue) {
              await resolveCode(String(codes[0].rawValue));
            }
          } catch {}
        }, 450);
      } else {
        setError(
          'Caméra ouverte : votre navigateur ne prend pas en charge la détection QR native. Utilisez une douchette USB ou saisissez le code manuellement ci-dessous.'
        );
      }
    } catch {
      setError('Impossible d’accéder à la caméra. Vérifiez les autorisations ou saisissez le code manuellement.');
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[9998] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-md w-full shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#111827] px-5 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#F97316]/20 text-[#FB923C] flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Scanner un QR Code ou une étiquette</h3>
              <p className="text-xs text-slate-400">Client, commande ou étiquette vêtement</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {cameraActive ? (
            <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-video border border-slate-200">
              <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-40 h-40 rounded-2xl border-2 border-[#F97316] shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="absolute bottom-2.5 right-2.5 px-3 py-1.5 rounded-lg bg-slate-900/85 text-white text-xs font-medium"
              >
                Arrêter caméra
              </button>
            </div>
          ) : (
            cameraSupported && (
              <button
                type="button"
                onClick={startCamera}
                className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 py-5 text-sm font-semibold text-slate-700 hover:border-[#F97316] hover:bg-orange-50/40 transition"
              >
                <Camera className="w-5 h-5 text-[#F97316]" />
                Activer la caméra pour scanner
              </button>
            )
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              resolveCode(manualCode);
            }}
            className="space-y-2.5"
          >
            <label className="block text-xs font-semibold text-slate-700">
              Saisie manuelle ou lecteur douchette USB
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                autoFocus
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Ex : LPQR_... ou LP-202612-0001"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-100"
              />
              <button
                type="submit"
                disabled={loading || !manualCode.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
              >
                <Search className="w-4 h-4" />
                {loading ? '...' : 'Identifier'}
              </button>
            </div>
          </form>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-slate-500 pt-1 border-t border-slate-100">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Contrôle multi-tenant actif : seuls les codes de votre pressing sont reconnus.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
