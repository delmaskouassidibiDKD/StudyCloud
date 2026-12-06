import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  Image as ImageIcon,
  RefreshCw,
  Square,
  Video,
  X,
  AlertCircle,
  Loader2,
} from 'lucide-react';

interface ClipTokCameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCaptureFile: (file: File) => void;
  onOpenGallery: () => void;
}

/**
 * Caméra intégrée ClipTok Business (Photo & Vidéo <= 60s + accès direct Galerie)
 * - Évite de quitter l'application sur Android/iOS (corrige définitivement le retour sur l'écran d'accueil)
 * - Permet de prendre une photo/vidéo OU d'ouvrir directement la galerie depuis le même écran
 */
export const ClipTokCameraModal: React.FC<ClipTokCameraModalProps> = ({
  isOpen,
  onClose,
  onCaptureFile,
  onOpenGallery,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [flashPulse, setFlashPulse] = useState(false);

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    setIsRecording(false);
    setRecordSec(0);
  }, []);

  const startCamera = useCallback(
    async (targetFacing: 'environment' | 'user', targetMode: 'photo' | 'video') => {
      stopStream();
      setIsStarting(true);
      setCameraError(null);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Votre navigateur ne permet pas la caméra directe ici. Utilisez la galerie ci-dessous.');
        setIsStarting(false);
        return;
      }

      try {
        let stream: MediaStream | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: targetMode === 'video',
          });
        } catch {
          // Repli sans audio ou sans facingMode strict (ex: webcam PC ou permission micro refusée)
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: any) {
        const name = String(err?.name || '');
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            "Autorisation caméra refusée. Cliquez sur l'icône cadenas dans la barre d'adresse pour autoriser la caméra, ou sélectionnez directement depuis votre galerie."
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('Aucune caméra détectée sur cet appareil. Vous pouvez importer directement depuis votre galerie.');
        } else {
          setCameraError("Impossible d'ouvrir la caméra. Essayez à nouveau ou ouvrez votre galerie.");
        }
      } finally {
        setIsStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      return;
    }
    startCamera(facingMode, mode);
    return () => stopStream();
  }, [isOpen, facingMode, mode, startCamera, stopStream]);

  const handleSnapPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    setFlashPulse(true);
    window.setTimeout(() => setFlashPulse(false), 180);

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `Photo_ClipTok_${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopStream();
        onCaptureFile(file);
      },
      'image/jpeg',
      0.9
    );
  };

  const handleToggleVideoRecord = () => {
    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      return;
    }

    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setCameraError("L'enregistrement vidéo direct n'est pas supporté sur ce navigateur. Utilisez la galerie.");
      return;
    }

    try {
      const candidates = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      const chosenMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? candidates.find((c) => MediaRecorder.isTypeSupported(c)) || ''
          : '';
      const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setIsRecording(false);
        setRecordSec(0);
        if (chunksRef.current.length === 0) return;
        const mime = recorder.mimeType || chosenMime || 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const file = new File([blob], `Video_ClipTok_${Date.now()}.${ext}`, { type: mime });
        stopStream();
        onCaptureFile(file);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordSec(0);
      timerRef.current = window.setInterval(() => {
        setRecordSec((prev) => {
          if (prev >= 59) {
            try {
              recorder.stop();
            } catch {}
            return 60;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setCameraError("Impossible de démarrer l'enregistrement vidéo. Essayez la galerie.");
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100040] bg-black text-white flex flex-col overflow-hidden animate-fadeIn select-none">
      {/* Barre supérieure */}
      <div className="absolute top-0 inset-x-0 z-20 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-3 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent">
        <button
          type="button"
          onClick={() => {
            stopStream();
            onClose();
          }}
          className="w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 border border-white/15 flex items-center justify-center backdrop-blur-md cursor-pointer active:scale-95 transition"
          title="Fermer la caméra"
        >
          <X className="w-5 h-5" />
        </button>

        {isRecording ? (
          <div className="px-3.5 py-1.5 rounded-full bg-rose-600/90 text-white text-xs font-black flex items-center gap-2 shadow-lg">
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
            <span>
              0:{String(recordSec).padStart(2, '0')} / 1:00
            </span>
          </div>
        ) : (
          <span className="px-3 py-1 rounded-full bg-black/45 border border-white/15 text-[11px] font-bold tracking-wide backdrop-blur-md">
            Caméra ClipTok
          </span>
        )}

        <button
          type="button"
          disabled={isRecording}
          onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
          className="w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 border border-white/15 flex items-center justify-center backdrop-blur-md cursor-pointer active:scale-95 transition disabled:opacity-40"
          title="Inverser la caméra"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* Aperçu vidéo plein écran */}
      <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
        {flashPulse && <div className="absolute inset-0 z-30 bg-white/80 pointer-events-none" />}

        {cameraError ? (
          <div className="max-w-sm mx-auto px-6 text-center space-y-4 z-10">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-purple-600/20 border border-purple-400/40 flex items-center justify-center text-purple-300">
              <AlertCircle className="w-8 h-8" />
            </div>
            <p className="text-sm font-semibold text-slate-200 leading-relaxed">{cameraError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => startCamera(facingMode, mode)}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold cursor-pointer transition"
              >
                Autoriser la caméra
              </button>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onClose();
                  onOpenGallery();
                }}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#9333EA] to-[#EC4899] hover:brightness-110 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition shadow-lg"
              >
                <ImageIcon className="w-4 h-4" />
                <span>Ouvrir la galerie</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
            />
            {isStarting && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-xs">
                <Loader2 className="w-8 h-8 animate-spin text-[#E879F9]" />
              </div>
            )}
          </>
        )}
      </div>

      {/* Commandes inférieures (Galerie + Déclencheur + Flip + Onglets Photo / Vidéo) */}
      <div className="relative z-20 bg-gradient-to-t from-black via-black/90 to-transparent pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] px-6 space-y-5">
        <div className="max-w-md mx-auto flex items-center justify-between">
          {/* Accès direct Galerie (sélection multiple photos/vidéos) */}
          <button
            type="button"
            disabled={isRecording}
            onClick={() => {
              stopStream();
              onClose();
              onOpenGallery();
            }}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-95 transition disabled:opacity-40"
            title="Choisir dans la galerie"
          >
            <div className="w-12 h-12 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center backdrop-blur-md">
              <ImageIcon className="w-5 h-5 text-white" />
            </div>
            <span className="text-[10.5px] font-bold text-white/85">Galerie</span>
          </button>

          {/* Bouton déclencheur Photo ou Vidéo */}
          <button
            type="button"
            disabled={Boolean(cameraError) || isStarting}
            onClick={mode === 'photo' ? handleSnapPhoto : handleToggleVideoRecord}
            className={`w-[74px] h-[74px] rounded-full border-4 flex items-center justify-center transition active:scale-90 cursor-pointer disabled:opacity-40 ${
              mode === 'video'
                ? 'border-rose-400 bg-rose-600/20'
                : 'border-white bg-white/15'
            }`}
            title={mode === 'photo' ? 'Prendre une photo' : isRecording ? 'Arrêter la vidéo' : 'Enregistrer une vidéo (max 60s)'}
          >
            {mode === 'video' ? (
              isRecording ? (
                <Square className="w-7 h-7 fill-rose-500 text-rose-500 rounded-xs" />
              ) : (
                <span className="w-12 h-12 rounded-full bg-rose-500 shadow-lg" />
              )
            ) : (
              <span className="w-14 h-14 rounded-full bg-white shadow-lg" />
            )}
          </button>

          {/* Inverser caméra (symétrie ergonomique) */}
          <button
            type="button"
            disabled={isRecording}
            onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-95 transition disabled:opacity-40"
            title="Changer de caméra"
          >
            <div className="w-12 h-12 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center backdrop-blur-md">
              <RefreshCw className="w-5 h-5 text-white" />
            </div>
            <span className="text-[10.5px] font-bold text-white/85">Inverser</span>
          </button>
        </div>

        {/* Sélecteur Photo / Vidéo <= 60s */}
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={isRecording}
            onClick={() => setMode('photo')}
            className={`px-4 py-1.5 rounded-full text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer ${
              mode === 'photo'
                ? 'bg-gradient-to-r from-[#9333EA] to-[#EC4899] text-white shadow'
                : 'bg-white/10 text-white/70 hover:text-white'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            disabled={isRecording}
            onClick={() => setMode('video')}
            className={`px-4 py-1.5 rounded-full text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer ${
              mode === 'video'
                ? 'bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow'
                : 'bg-white/10 text-white/70 hover:text-white'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Vidéo (≤ 60s)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
