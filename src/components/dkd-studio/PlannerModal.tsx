import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bold,
  ChevronDown,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Send,
  Underline,
  Undo2,
} from 'lucide-react';
import { sanitizeHtml } from '../../utils/sanitizeHtml';

interface PlannerModalProps {
  initialHtml: string;
  onSaveHtml: (html: string) => void;
  onSubmitPlanToAgent: (plainTextPlan: string, htmlPlan: string) => void;
  onClose: () => void;
}

const COLORS = [
  { label: 'Surlignage Rose', value: '#ffcccc', type: 'backColor' },
  { label: 'Surlignage Jaune', value: '#fff3a3', type: 'backColor' },
  { label: 'Surlignage Vert', value: '#d4edda', type: 'backColor' },
  { label: 'Surlignage Bleu', value: '#cce5ff', type: 'backColor' },
  { label: 'Texte Rouge', value: '#dc3545', type: 'foreColor' },
  { label: 'Texte Bleu', value: '#007bff', type: 'foreColor' },
  { label: 'Texte Vert', value: '#28a745', type: 'foreColor' },
];

export const PlannerModal: React.FC<PlannerModalProps> = ({
  initialHtml,
  onSaveHtml,
  onSubmitPlanToAgent,
  onClose,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const colorMenuRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const [showColorPicker, setShowColorPicker] = useState(false);

  // Initialiser le contenu UNE SEULE FOIS au montage (nettoyé anti-XSS) pour ne jamais renvoyer le curseur à l'index 0 pendant la frappe
  useEffect(() => {
    if (editorRef.current && !initializedRef.current) {
      editorRef.current.innerHTML = sanitizeHtml(initialHtml || '');
      initializedRef.current = true;
    }
  }, [initialHtml]);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) {
        setShowColorPicker(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showColorPicker) setShowColorPicker(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showColorPicker]);

  const syncHtml = () => {
    if (editorRef.current) {
      onSaveHtml(sanitizeHtml(editorRef.current.innerHTML));
    }
  };

  const execCmd = (cmd: string, value: string = '') => {
    editorRef.current?.focus();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {}
    document.execCommand(cmd, false, value);
    syncHtml();
  };

  const handleSubmit = () => {
    const html = sanitizeHtml(editorRef.current?.innerHTML || '');
    const text = (editorRef.current?.innerText || '').trim();
    onSaveHtml(html);
    if (!text) return;
    onSubmitPlanToAgent(text, html);
    onClose();
  };

  const modalNode = (
    <div className="fixed inset-0 z-[100010] bg-white text-neutral-900 flex flex-col overflow-hidden">
      {/* En-tête */}
      <div className="border-b border-neutral-200 bg-[#f8f9fa] px-4 py-3 flex items-center justify-between shrink-0 gap-3">
        <button
          type="button"
          onClick={() => {
            syncHtml();
            onClose();
          }}
          className="px-3 py-2 bg-neutral-200 hover:bg-neutral-300 text-neutral-800 rounded-xl transition-colors cursor-pointer flex items-center gap-2 text-xs font-semibold"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour à l'IDE
        </button>

        <div className="text-xs font-semibold text-neutral-500 hidden sm:block">
          Studio de Plan &amp; Architecture — DKD Studio
        </div>

        <button
          type="button"
          onClick={handleSubmit}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md transition-colors cursor-pointer flex items-center gap-2 text-xs font-semibold"
        >
          <Send className="h-3.5 w-3.5" />
          Soumettre à l'Agent
        </button>
      </div>

      {/* Barre de mise en forme */}
      <div className="border-b border-neutral-200 bg-white px-4 py-2 flex items-center gap-1 overflow-x-auto shrink-0 relative z-10">
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('undo')} className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer" title="Annuler">
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('redo')} className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer" title="Rétablir">
          <Redo2 className="h-4 w-4" />
        </button>
        <div className="h-5 w-px bg-neutral-200 mx-1" />
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('bold')} className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer" title="Gras">
          <Bold className="h-4 w-4" />
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('italic')} className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer" title="Italique">
          <Italic className="h-4 w-4" />
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('underline')} className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer" title="Souligné">
          <Underline className="h-4 w-4" />
        </button>
        <div className="h-5 w-px bg-neutral-200 mx-1" />
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('insertUnorderedList')} className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer" title="Liste à puces">
          <List className="h-4 w-4" />
        </button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('insertOrderedList')} className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer" title="Liste numérotée">
          <ListOrdered className="h-4 w-4" />
        </button>
        <div className="relative" ref={colorMenuRef}>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowColorPicker((v) => !v)}
            className="p-2 hover:bg-neutral-100 rounded text-neutral-700 cursor-pointer flex items-center gap-1"
            title="Couleurs"
          >
            <Highlighter className="h-4 w-4 text-pink-500" />
            <ChevronDown className="h-3 w-3 text-neutral-400" />
          </button>
          {showColorPicker && (
            <div className="absolute top-full left-0 mt-1 bg-white border border-neutral-200 shadow-xl rounded-xl py-1.5 w-48 z-50">
              {COLORS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    execCmd(c.type, c.value);
                    setShowColorPicker(false);
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs hover:bg-neutral-100 flex items-center gap-2 cursor-pointer"
                >
                  <span className="w-3 h-3 rounded-full border border-neutral-300" style={{ backgroundColor: c.value }} />
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Feuille de rédaction */}
      <div className="flex-1 overflow-y-auto bg-neutral-50 p-4 sm:p-8">
        <div className="max-w-3xl mx-auto bg-white border border-neutral-200 rounded-2xl shadow-sm p-6 sm:p-10 min-h-[70vh]">
          <p className="text-xs text-neutral-400 mb-4">
            Décrivez librement vos pages, fonctionnalités, couleurs et règles métier. Cliquez ensuite sur <strong>Soumettre à l'Agent</strong> pour qu'Agent Delmas génère tout le projet.
          </p>
          <div
            ref={editorRef}
            contentEditable
            onInput={syncHtml}
            className="min-h-[55vh] outline-none text-sm sm:text-base leading-relaxed text-neutral-800"
          />
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
