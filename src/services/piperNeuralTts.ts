/**
 * ============================================================================
 * STUDYCLOUD — VOIX NEURONALE OPEN SOURCE 100 % GRATUITE (PIPER TTS WASM)
 * ============================================================================
 * Exécute les voix neuronales open-source Piper (`fr_FR-siwis-medium`,
 * `fr_FR-tom-medium`, `fr_FR-upmc-medium`, etc.) DIRECTEMENT dans le navigateur
 * via ONNX Runtime Web (`/vad/` local) :
 *  - 0 € à vie, zéro clé API, zéro serveur externe
 *  - Téléchargement unique (~60 Mo) mis en cache définitivement (OPFS navigateur)
 *  - Sortie audio WAV réelle lue via `<audio>` -> active l'annulation d'écho
 *    matérielle (AEC) sur PC, Android et iPhone !
 * ============================================================================
 */

export interface PiperVoicePreset {
  id: string;
  lang: string;
  label: string;
  description: string;
  mobileLight?: boolean;
}

export interface PiperStatusSnapshot {
  state: 'idle' | 'downloading' | 'ready' | 'error';
  voiceId: string | null;
  progress: number; // 0 à 100
  error: string | null;
}

export const PIPER_VOICE_PRESETS: PiperVoicePreset[] = [
  {
    id: 'fr_FR-siwis-medium',
    lang: 'fr',
    label: 'Siwis — Française Naturelle (Recommandée)',
    description: 'Voix féminine neuronale claire et fluide (0 €)',
  },
  {
    id: 'fr_FR-tom-medium',
    lang: 'fr',
    label: 'Tom — Français Naturel',
    description: 'Voix masculine neuronale posée (0 €)',
  },
  {
    id: 'fr_FR-upmc-medium',
    lang: 'fr',
    label: 'UPMC — Française Studio',
    description: 'Voix neuronale précise et pédagogique (0 €)',
  },
  {
    id: 'fr_FR-siwis-low',
    lang: 'fr',
    label: 'Siwis Rapide — Spécial Mobile',
    description: 'Plus légère et ultra-rapide sur smartphone (0 €)',
    mobileLight: true,
  },
  {
    id: 'en_US-lessac-medium',
    lang: 'en',
    label: 'Lessac — English Natural',
    description: 'Natural English neural voice (0 €)',
  },
  {
    id: 'es_ES-davefx-medium',
    lang: 'es',
    label: 'DaveFX — Español Natural',
    description: 'Voz neuronal en español (0 €)',
  },
  {
    id: 'de_DE-thorsten-medium',
    lang: 'de',
    label: 'Thorsten — Deutsch Natürlich',
    description: 'Natürliche deutsche Stimme (0 €)',
  },
  {
    id: 'it_IT-paola-medium',
    lang: 'it',
    label: 'Paola — Italiano Naturale',
    description: 'Voce neurale italiana (0 €)',
  },
  {
    id: 'pt_BR-faber-medium',
    lang: 'pt',
    label: 'Faber — Português Natural',
    description: 'Voz neural em português (0 €)',
  },
  {
    id: 'ar_JO-kareem-medium',
    lang: 'ar',
    label: 'Kareem — العربية الطبيعية',
    description: 'صوت عربي طبيعي مجاني (0 €)',
  },
  {
    id: 'ru_RU-irina-medium',
    lang: 'ru',
    label: 'Irina — Русский',
    description: 'Естественный русский голос (0 €)',
  },
  {
    id: 'zh_CN-huayan-medium',
    lang: 'zh',
    label: 'Huayan — 中文自然语音',
    description: '免费开源中文神经语音 (0 €)',
  },
];

export function getPiperVoicesForLanguage(langCode: string): PiperVoicePreset[] {
  const norm = String(langCode || 'fr').toLowerCase().slice(0, 2);
  const matching = PIPER_VOICE_PRESETS.filter((v) => v.lang === norm);
  return matching.length > 0 ? matching : [];
}

export function getDefaultPiperVoiceId(langCode: string, preferLight = false): string | null {
  const list = getPiperVoicesForLanguage(langCode);
  if (list.length === 0) return null;
  if (preferLight) {
    const light = list.find((v) => v.mobileLight);
    if (light) return light.id;
  }
  return list[0].id;
}

type StatusListener = (snapshot: PiperStatusSnapshot) => void;

const WASM_PHONEMIZE_BASE =
  'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';

class PiperNeuralTtsManager {
  private activeVoiceId: string | null = null;
  private activeSession: any = null;
  private loadingPromise: Promise<boolean> | null = null;
  private status: PiperStatusSnapshot = {
    state: 'idle',
    voiceId: null,
    progress: 0,
    error: null,
  };
  private listeners = new Set<StatusListener>();
  // File séquentielle : une seule inférence ONNX à la fois pour éviter les collisions mémoire
  private synthesisChain: Promise<void> = Promise.resolve();

  public getStatus(): PiperStatusSnapshot {
    return { ...this.status };
  }

  public isReadyForVoice(voiceId: string | null): boolean {
    return Boolean(
      voiceId &&
        this.status.state === 'ready' &&
        this.activeVoiceId === voiceId &&
        this.activeSession
    );
  }

  public subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(next: Partial<PiperStatusSnapshot>): void {
    this.status = { ...this.status, ...next };
    const snap = this.getStatus();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {
        // Non-bloquant
      }
    }
  }

  /**
   * Précharge en arrière-plan une voix neuronale Piper (mise en cache OPFS dès le 1er chargement).
   * Ne bloque jamais l'interface : pendant le téléchargement, la voix de l'appareil assure le relais.
   */
  public async preloadVoice(voiceId: string): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    const cleanId = String(voiceId || '').trim();
    if (!cleanId) return false;

    if (this.isReadyForVoice(cleanId)) {
      return true;
    }
    if (this.loadingPromise && this.activeVoiceId === cleanId) {
      return this.loadingPromise;
    }

    this.activeVoiceId = cleanId;
    this.activeSession = null;
    this.emit({
      state: 'downloading',
      voiceId: cleanId,
      progress: 5,
      error: null,
    });

    const loadTask = (async (): Promise<boolean> => {
      try {
        const mod = await import('@mintplex-labs/piper-tts-web');
        const TtsSessionCtor = mod.TtsSession as any;
        if (!TtsSessionCtor) {
          throw new Error('Module Piper TTS indisponible.');
        }

        // Réinitialiser le singleton interne si l'utilisateur change de voix
        if (TtsSessionCtor._instance && TtsSessionCtor._instance.voiceId !== cleanId) {
          TtsSessionCtor._instance = null;
        }

        // Utiliser nos fichiers locaux /vad/ (onnxruntime-web exact du projet -> 0 conflit de version !)
        const origin = window.location.origin;
        const session = await TtsSessionCtor.create({
          voiceId: cleanId,
          wasmPaths: {
            onnxWasm: `${origin}/vad/`,
            piperData: `${WASM_PHONEMIZE_BASE}.data`,
            piperWasm: `${WASM_PHONEMIZE_BASE}.wasm`,
          },
          progress: (info: { loaded?: number; total?: number; url?: string }) => {
            if (this.activeVoiceId !== cleanId) return;
            if (info?.url && String(info.url).startsWith('tts://')) return;
            if (info && typeof info.total === 'number' && info.total > 0 && typeof info.loaded === 'number') {
              const pct = Math.max(5, Math.min(98, Math.round((info.loaded / info.total) * 100)));
              this.emit({ state: 'downloading', voiceId: cleanId, progress: pct });
            }
          },
        });

        if (this.activeVoiceId !== cleanId) {
          return false;
        }

        this.activeSession = session;
        this.emit({
          state: 'ready',
          voiceId: cleanId,
          progress: 100,
          error: null,
        });
        return true;
      } catch (err: any) {
        if (this.activeVoiceId === cleanId) {
          this.activeSession = null;
          this.emit({
            state: 'error',
            voiceId: cleanId,
            progress: 0,
            error: err?.message || 'Voix haute qualité indisponible sur cet appareil.',
          });
        }
        return false;
      } finally {
        if (this.loadingPromise === loadTask) {
          this.loadingPromise = null;
        }
      }
    })();

    this.loadingPromise = loadTask;
    return loadTask;
  }

  /**
   * Synthétise une phrase en Blob WAV local (0 €) si la voix Piper est déjà prête.
   * Retourne `null` immédiatement si Piper n'est pas encore prêt (zéro latence bloquante -> repli appareil).
   */
  public async synthesizeIfReady(
    text: string,
    voiceId: string,
    signal?: AbortSignal
  ): Promise<Blob | null> {
    const clean = String(text || '').trim();
    if (!clean || signal?.aborted) return null;
    if (!this.isReadyForVoice(voiceId)) return null;

    const session = this.activeSession;
    if (!session) return null;

    let resultBlob: Blob | null = null;
    const run = this.synthesisChain.then(async () => {
      if (signal?.aborted || this.activeVoiceId !== voiceId || this.activeSession !== session) {
        return;
      }
      try {
        const blob: Blob = await session.predict(clean);
        if (!signal?.aborted && blob && blob.size > 128) {
          resultBlob = blob;
        }
      } catch {
        resultBlob = null;
      }
    });

    this.synthesisChain = run.catch(() => {});
    await run;
    return resultBlob;
  }
}

export const piperNeuralTts = new PiperNeuralTtsManager();
