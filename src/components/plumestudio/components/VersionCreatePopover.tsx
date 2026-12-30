import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Feather, Loader2, Mic, MicOff, Plus, X } from 'lucide-react';
import type { WorkspaceTheme } from '../types/studio';

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

interface VersionCreatePopoverProps {
  theme: WorkspaceTheme;
  busy?: boolean;
  onSubmitVersion: (instruction: string, label?: string) => void;
}

export function VersionCreatePopover({
  theme,
  busy = false,
  onSubmitVersion,
}: VersionCreatePopoverProps) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [instruction, setInstruction] = useState('');
  const [listening, setListening] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const isLight = theme === 'light';

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
          .webkitSpeechRecognition
    );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.setTimeout(() => textareaRef.current?.focus(), 40);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const toggleVoice = () => {
    if (!speechSupported) return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor })
        .webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = 'fr-FR';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInstruction((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = instruction.trim();
    if (!cleaned || busy) return;
    onSubmitVersion(cleaned, label.trim() || undefined);
    setInstruction('');
    setLabel('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
        title="Créer une nouvelle version avec l’assistant"
        aria-label="Créer une nouvelle version"
        className={`w-7 h-7 rounded-md flex items-center justify-center transition-all shrink-0 ${
          open
            ? isLight
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-cyan-400/20 text-cyan-200 border border-cyan-300/40'
            : isLight
              ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/80'
              : 'text-zinc-300 hover:text-white hover:bg-white/[0.10]'
        }`}
      >
        {busy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
        ) : (
          <Plus className="w-3.5 h-3.5" />
        )}
      </button>

      {open && (
        <form
          onSubmit={handleSubmit}
          className={`absolute right-0 top-9 z-50 w-[320px] sm:w-[348px] rounded-2xl p-3.5 space-y-3 border ${
            isLight
              ? 'bg-white border-slate-200 text-slate-900 shadow-[0_20px_50px_rgba(15,23,42,0.18)]'
              : 'bg-gradient-to-b from-[#1A202D] to-[#121620] border-white/[0.12] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_22px_54px_rgba(0,0,0,0.75)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Feather className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-300'}`} />
              <span className="text-xs font-semibold tracking-tight">
                Créer une nouvelle version
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fermer"
              className={`p-1 rounded-lg transition-colors ${
                isLight
                  ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                  : 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Nom court (optionnel, ex. Version condensée, Jury…)"
            maxLength={32}
            className={`w-full px-3 py-2 rounded-xl text-xs border focus:outline-none transition-colors ${
              isLight
                ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white'
                : 'bg-[#0D1119] border-white/[0.10] text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50'
            }`}
          />

          <textarea
            ref={textareaRef}
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Décrivez ou dictez ce que vous voulez dans cette nouvelle version (ex. résumer en 10 pages pour le jury, traduire en anglais, ajouter un devis…)"
            className={`w-full px-3 py-2 rounded-xl text-xs border resize-none focus:outline-none leading-relaxed transition-colors ${
              isLight
                ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white'
                : 'bg-[#0D1119] border-white/[0.10] text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50'
            }`}
          />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {speechSupported && (
                <button
                  type="button"
                  onClick={toggleVoice}
                  title={listening ? 'Arrêter la dictée vocale' : 'Dicter vos modifications au micro'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                    listening
                      ? 'bg-red-500/20 border-red-400/50 text-red-400'
                      : isLight
                        ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        : 'bg-white/[0.06] border-white/[0.10] text-zinc-300 hover:text-white hover:bg-white/[0.12]'
                  }`}
                >
                  {listening ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                  <span>{listening ? 'Écoute…' : 'Vocal'}</span>
                </button>
              )}
              <span className={`text-[10.5px] ${isLight ? 'text-slate-400' : 'text-zinc-500'}`}>
                Envoyé à l’assistant
              </span>
            </div>

            <button
              type="submit"
              disabled={!instruction.trim() || busy}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all disabled:opacity-40 ${
                isLight
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-white text-[#0B0E14] hover:bg-zinc-100 shadow-[0_4px_14px_rgba(255,255,255,0.16)]'
              }`}
            >
              <span>Créer</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
