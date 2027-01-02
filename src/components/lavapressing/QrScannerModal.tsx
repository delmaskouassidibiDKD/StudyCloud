import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, QrCode, Search } from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { LpModal } from './LpModal';
import { LP_BTN_PRIMARY, LP_INPUT, LP_LABEL } from './LpUi';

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

  return (
    <LpModal
      open={open}
      onClose={onClose}
      title="Scanner un QR Code ou une étiquette"
      subtitle="Client, commande ou étiquette vêtement"
      icon={<QrCode className="w-5 h-5" />}
      maxWidth="md"
    >
      <div className="space-y-4">
        {cameraActive ? (
          <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-video border border-slate-200">
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-40 h-40 rounded-2xl border-2 border-[#EA580C] shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
            <button
              type="button"
              onClick={stopCamera}
              className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-slate-900/90 text-white text-xs font-semibold"
            >
              Arrêter caméra
            </button>
          </div>
        ) : (
          cameraSupported && (
            <button
              type="button"
              onClick={startCamera}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 py-5 text-sm font-semibold text-slate-700 hover:border-[#EA580C] hover:bg-orange-50/40 transition-colors"
            >
              <Camera className="w-5 h-5 text-[#EA580C]" />
              Activer la caméra pour scanner
            </button>
          )
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            resolveCode(manualCode);
          }}
          className="space-y-2"
        >
          <label className={LP_LABEL}>Saisie manuelle ou lecteur douchette USB</label>
          <div className="flex gap-2">
            <input
              type="text"
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Ex : LPQR_... ou LP-202612-0001"
              className={LP_INPUT}
            />
            <button type="submit" disabled={loading || !manualCode.trim()} className={LP_BTN_PRIMARY}>
              <Search className="w-4 h-4" />
              {loading ? '...' : 'Identifier'}
            </button>
          </div>
        </form>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Contrôle multi-tenant actif : seuls les codes de votre pressing sont reconnus.</span>
        </div>
      </div>
    </LpModal>
  );
};
