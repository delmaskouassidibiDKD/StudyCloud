/**
 * ============================================================================
 * STUDYCLOUD — SILERO VAD v5 LOCAL (ONNX / WASM SUR L'APPAREIL)
 * ============================================================================
 * Détection neuronale de la voix humaine en temps réel (0 € côté serveur,
 * fonctionne dans 100 % des langues du monde) grâce à `@ricky0123/vad-web` :
 *  - Distingue une vraie voix humaine des bruits ambiants (clavier, ventilateur,
 *    toux, bruits de rue) pour un barge-in chirurgical et sans faux départs.
 *  - Segmente proprement chaque prise de parole en 16 kHz PCM (`Float32Array`)
 *    et l'encode en WAV 16-bit compact prêt pour Whisper Cloudflare (99 langues),
 *    offrant le mains-libres total même sur Firefox / Safari ou en mode Auto 99 langues !
 *  - Chargement paresseux (`import('@ricky0123/vad-web')`) pour 0 impact sur le
 *    démarrage de StudyCloud, avec assets hébergés localement dans `/vad/`.
 * ============================================================================
 */

export interface SileroVadSession {
  start: () => Promise<void>;
  pause: () => Promise<void>;
  destroy: () => Promise<void>;
  isActive: () => boolean;
}

export interface SileroVadCallbacks {
  stream: MediaStream;
  /** Appelé dès que le modèle neural détecte un début de parole probable. */
  onSpeechStart?: () => void;
  /** Appelé uniquement lorsque la parole est confirmée (filtre les bruits brefs). */
  onSpeechRealStart?: () => void;
  /** Appelé lorsque l'utilisateur marque une pause naturelle en fin de phrase. */
  onSpeechEnd?: (wavBlob: Blob, durationMs: number, samples: Float32Array) => void;
  /** Appelé si un son bref a été rejeté comme faux positif. */
  onVADMisfire?: () => void;
  /** Probabilité vocale neuronale (0..1) à chaque trame audio (~32 ms). */
  onProbability?: (speechProb: number) => void;
  /** Seuil de détection positive (défaut 0.62 pour limiter les faux positifs d'écho). */
  positiveSpeechThreshold?: number;
  /** Seuil de fin de parole (défaut 0.35). */
  negativeSpeechThreshold?: number;
  /** Durée de silence avant fin de tour en ms (défaut 760 ms). */
  redemptionMs?: number;
  /** Durée minimale de parole réelle en ms (défaut 260 ms). */
  minSpeechMs?: number;
}

/**
 * Encode un signal audio mono Float32 (-1..1, 16 kHz par défaut) en Blob WAV 16-bit PCM.
 * Compact (~32 Ko/seconde) et directement compatible avec Cloudflare Workers AI Whisper.
 */
export function encodeFloat32ToWavBlob(
  samples: Float32Array,
  sampleRate = 16000
): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM linear format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Crée et démarre une session Silero VAD v5 locale sur un MediaStream existant.
 * Retourne `null` proprement si WASM ou AudioWorklet est bloqué sur l'appareil,
 * afin que l'interface bascule sans accroc sur l'analyseur spectral Web Audio.
 */
export async function createSileroVadSession(
  options: SileroVadCallbacks
): Promise<SileroVadSession | null> {
  if (typeof window === 'undefined') return null;

  try {
    const vadMod = await import('@ricky0123/vad-web');
    const MicVAD = vadMod?.MicVAD;
    if (!MicVAD) return null;

    let destroyed = false;
    let active = false;

    const micVad = await MicVAD.new({
      model: 'v5',
      baseAssetPath: '/vad/',
      onnxWASMBasePath: '/vad/',
      startOnLoad: true,
      processorType: 'auto',
      positiveSpeechThreshold: options.positiveSpeechThreshold ?? 0.62,
      negativeSpeechThreshold: options.negativeSpeechThreshold ?? 0.35,
      redemptionMs: options.redemptionMs ?? 760,
      minSpeechMs: options.minSpeechMs ?? 260,
      preSpeechPadMs: 280,
      // Réutiliser le flux micro déjà ouvert (évite une double demande de permission
      // et laisse LiveVoiceOverlay contrôler la fermeture propre des pistes micro).
      getStream: async () => options.stream,
      pauseStream: async () => {
        // Ne pas couper les pistes ici : elles sont partagées avec l'analyseur et gérées par LiveVoiceOverlay.
      },
      resumeStream: async () => options.stream,
      ortConfig: (ort) => {
        ort.env.logLevel = 'error';
        if (ort.env.wasm) {
          // Single-thread WASM : aucune exigence SharedArrayBuffer / COOP / COEP -> 100 % compatible iframes & mobiles
          ort.env.wasm.numThreads = 1;
          ort.env.wasm.wasmPaths = '/vad/';
        }
      },
      onSpeechStart: () => {
        if (!destroyed) options.onSpeechStart?.();
      },
      onSpeechRealStart: () => {
        if (!destroyed) options.onSpeechRealStart?.();
      },
      onVADMisfire: () => {
        if (!destroyed) options.onVADMisfire?.();
      },
      onFrameProcessed: (probs) => {
        if (!destroyed && typeof probs?.isSpeech === 'number') {
          options.onProbability?.(probs.isSpeech);
        }
      },
      onSpeechEnd: (audio) => {
        if (destroyed || !audio || audio.length < 2400) return; // < 150ms ignoré
        const durationMs = Math.round((audio.length / 16000) * 1000);
        const wavBlob = encodeFloat32ToWavBlob(audio, 16000);
        options.onSpeechEnd?.(wavBlob, durationMs, audio);
      },
    });

    if (destroyed) {
      await micVad.destroy().catch(() => {});
      return null;
    }

    active = true;

    return {
      start: async () => {
        if (destroyed) return;
        await micVad.start();
        active = true;
      },
      pause: async () => {
        if (destroyed) return;
        await micVad.pause();
        active = false;
      },
      destroy: async () => {
        if (destroyed) return;
        destroyed = true;
        active = false;
        await micVad.destroy().catch(() => {});
      },
      isActive: () => active && !destroyed,
    };
  } catch (err) {
    console.warn('[SileroVAD] Repli sur analyseur spectral Web Audio :', err);
    return null;
  }
}
