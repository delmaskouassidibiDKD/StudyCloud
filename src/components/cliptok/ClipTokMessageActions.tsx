import React, { useState, useMemo, useLayoutEffect, useRef } from 'react';
import {
  Reply,
  Pin,
  Share2,
  CheckSquare,
  Trash2,
  X,
  Search,
  Check,
  Users,
  ExternalLink,
  Copy,
  Send,
  Loader2,
} from 'lucide-react';
import type { ClipTokMessage } from '../../services/api';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '💐'];
const EXTRA_REACTIONS = ['🔥', '👏', '🎉', '💯', '👌', '🤝', '✨', '😍', '📦', '🛍️', '💰', '✅'];

export interface ContextMenuState {
  message: ClipTokMessage;
  anchorRect: { top: number; bottom: number; left: number; right: number; width: number; height: number };
  isMine: boolean;
}

interface SmartContextMenuProps {
  menu: ContextMenuState | null;
  isLight?: boolean;
  onClose: () => void;
  onReact: (message: ClipTokMessage, emoji: string) => void;
  onReply: (message: ClipTokMessage) => void;
  onTogglePin: (message: ClipTokMessage) => void;
  onStartMultiSelect: (message: ClipTokMessage) => void;
  onOpenShareChoice: (messages: ClipTokMessage[]) => void;
  onOpenDeleteModal: (messages: ClipTokMessage[]) => void;
  onCopyText?: (message: ClipTokMessage) => void;
}

/**
 * Menu contextuel flottant ultra-intelligent (Image 3 / mobile maintien & desktop bouton ⋮) :
 * - Ne rentre JAMAIS dans l'encoche ou hors écran
 * - Se positionne toujours au bon endroit au-dessus de tous les éléments (z-[100085])
 * - Barre de réactions emojis + options : Répondre, Cocher, Épingler, Partager, Supprimer
 */
export const ClipTokSmartContextMenu: React.FC<SmartContextMenuProps> = ({
  menu,
  isLight = false,
  onClose,
  onReact,
  onReply,
  onTogglePin,
  onStartMultiSelect,
  onOpenShareChoice,
  onOpenDeleteModal,
  onCopyText,
}) => {
  const [showMoreEmojis, setShowMoreEmojis] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; reactionTop: number; reactionLeft: number }>({
    top: 120,
    left: 20,
    reactionTop: 64,
    reactionLeft: 20,
  });

  useLayoutEffect(() => {
    if (!menu || typeof window === 'undefined') return;
    setShowMoreEmojis(false);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const safeTop = 64;
    const safeBottom = 20;
    const margin = 12;

    const menuW = 224;
    const menuH = 268;
    const reactW = Math.min(312, vw - margin * 2);
    const reactH = 52;

    const rect = menu.anchorRect;

    // Position horizontale intelligente : alignée côté bulle sans jamais déborder
    let left = menu.isMine ? rect.right - menuW : rect.left;
    left = Math.max(margin, Math.min(vw - menuW - margin, left));

    let reactionLeft = menu.isMine ? rect.right - reactW : rect.left;
    reactionLeft = Math.max(margin, Math.min(vw - reactW - margin, reactionLeft));

    // Position verticale intelligente : priorité en dessous, sinon au-dessus, sinon centré proprement
    let top = rect.bottom + 8;
    let reactionTop = rect.top - reactH - 8;

    if (top + menuH > vh - safeBottom) {
      // Pas assez de place en bas -> placer au-dessus de la bulle
      top = Math.max(safeTop + reactH + 8, rect.top - menuH - 8);
      reactionTop = Math.max(safeTop, top - reactH - 8);
    } else if (reactionTop < safeTop) {
      // Pas de place au-dessus pour la barre d'emojis -> placer entre la bulle et le menu
      reactionTop = Math.max(safeTop, rect.bottom + 6);
      top = Math.min(vh - menuH - safeBottom, reactionTop + reactH + 6);
    }

    // Dernier filet de sécurité viewport
    top = Math.max(safeTop, Math.min(vh - menuH - safeBottom, top));
    reactionTop = Math.max(safeTop, Math.min(vh - reactH - safeBottom, reactionTop));

    setPos({ top, left, reactionTop, reactionLeft });
  }, [menu]);

  if (!menu) return null;
  const msg = menu.message;
  const isDeleted = Number(msg.deleted_for_all || 0) === 1;
  const isPinned = Number(msg.is_pinned || 0) === 1;

  return (
    <div
      className="fixed inset-0 z-[100085] bg-black/45 backdrop-blur-[2px] animate-fadeIn"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {/* Pilule de réactions rapides (identique Image 3) */}
      {!isDeleted && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ top: pos.reactionTop, left: pos.reactionLeft }}
          className={`fixed z-[100087] rounded-full px-2.5 py-1.5 shadow-2xl border flex items-center gap-1 transition-all ${
            isLight
              ? 'bg-white border-purple-200 text-slate-900'
              : 'bg-[#1D1630]/98 border-[#A855F7]/40 text-white'
          }`}
        >
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onReact(msg, emoji);
                onClose();
              }}
              className="w-9 h-9 rounded-full hover:bg-white/10 active:scale-125 text-[20px] flex items-center justify-center transition cursor-pointer"
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowMoreEmojis((p) => !p)}
            className={`w-8 h-8 rounded-full flex items-center justify-center text-base font-black transition cursor-pointer ${
              isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
            title="Plus d'emojis"
          >
            +
          </button>

          {showMoreEmojis && (
            <div
              className={`absolute top-full left-0 mt-2 p-2 rounded-2xl border shadow-2xl grid grid-cols-6 gap-1 w-[240px] ${
                isLight ? 'bg-white border-purple-200' : 'bg-[#1A142B] border-[#A855F7]/40'
              }`}
            >
              {EXTRA_REACTIONS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    onReact(msg, em);
                    onClose();
                  }}
                  className="h-9 rounded-xl hover:bg-white/10 text-lg flex items-center justify-center cursor-pointer"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Menu d'actions contextuel intelligent */}
      <div
        ref={menuRef}
        onClick={(e) => e.stopPropagation()}
        style={{ top: pos.top, left: pos.left }}
        className={`fixed z-[100086] w-[224px] rounded-2xl border shadow-[0_18px_48px_rgba(0,0,0,0.6)] py-1.5 overflow-hidden ${
          isLight
            ? 'bg-white border-purple-200 text-slate-900'
            : 'bg-[#181229]/98 border-[#A855F7]/35 text-[#F5F3FF]'
        }`}
      >
        {!isDeleted && (
          <>
            <button
              type="button"
              onClick={() => {
                onReply(msg);
                onClose();
              }}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-xs font-bold transition cursor-pointer ${
                isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
              }`}
            >
              <Reply className="w-4 h-4 text-[#C084FC]" />
              <span>Répondre</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onTogglePin(msg);
                onClose();
              }}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-xs font-bold transition cursor-pointer ${
                isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
              }`}
            >
              <Pin className="w-4 h-4 text-amber-400" />
              <span>{isPinned ? 'Désépingler' : 'Épingler'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onOpenShareChoice([msg]);
                onClose();
              }}
              className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-xs font-bold transition cursor-pointer ${
                isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
              }`}
            >
              <Share2 className="w-4 h-4 text-sky-400" />
              <span>Partager / Transférer</span>
            </button>

            {onCopyText && Boolean(msg._decryptedBody || (msg.body && !String(msg.body).startsWith('enc1:'))) && (
              <button
                type="button"
                onClick={() => {
                  onCopyText(msg);
                  onClose();
                }}
                className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-xs font-bold transition cursor-pointer ${
                  isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
                }`}
              >
                <Copy className="w-4 h-4 text-emerald-400" />
                <span>Copier le texte</span>
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => {
            onStartMultiSelect(msg);
            onClose();
          }}
          className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-xs font-bold transition cursor-pointer ${
            isLight ? 'hover:bg-purple-50' : 'hover:bg-white/10'
          }`}
        >
          <CheckSquare className="w-4 h-4 text-[#E879F9]" />
          <span>Cocher / Sélectionner</span>
        </button>

        <div className={`my-1 h-px ${isLight ? 'bg-slate-100' : 'bg-white/10'}`} />

        <button
          type="button"
          onClick={() => {
            onOpenDeleteModal([msg]);
            onClose();
          }}
          className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-xs font-bold text-rose-400 transition cursor-pointer ${
            isLight ? 'hover:bg-rose-50 text-rose-600' : 'hover:bg-rose-500/15'
          }`}
        >
          <Trash2 className="w-4 h-4" />
          <span>Supprimer</span>
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// MODAL CHOIX PARTAGE : CONTACTS STUDYCLOUD (CHECKBOXES) OU AUTRES APPS
// ============================================================================
export interface ForwardContactItem {
  id: string;
  name: string;
  avatar?: string;
  subtitle?: string;
}

interface ShareForwardModalProps {
  messages: ClipTokMessage[];
  contacts: ForwardContactItem[];
  isLight?: boolean;
  onClose: () => void;
  onForwardToStudyCloud: (targetIds: string[]) => Promise<void>;
  onShareExternalApps: () => Promise<void>;
}

function getInitials(name: string): string {
  const clean = (name || 'SC').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export const ClipTokShareForwardModal: React.FC<ShareForwardModalProps> = ({
  messages,
  contacts,
  isLight = false,
  onClose,
  onForwardToStudyCloud,
  onShareExternalApps,
}) => {
  const [step, setStep] = useState<'choice' | 'contacts'>('choice');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.subtitle || '').toLowerCase().includes(q)
    );
  }, [contacts, search]);

  if (messages.length === 0) return null;

  const toggleContact = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmForward = async () => {
    if (selectedIds.length === 0 || isSending) return;
    setIsSending(true);
    try {
      await onForwardToStudyCloud(selectedIds);
      onClose();
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100090] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[82vh] ${
          isLight ? 'bg-white border-purple-200 text-slate-900' : 'bg-[#140F22] border-[#A855F7]/35 text-white'
        }`}
      >
        <div
          className={`px-5 py-4 border-b flex items-center justify-between ${
            isLight ? 'border-purple-100' : 'border-[#A855F7]/20'
          }`}
        >
          <div>
            <h3 className="text-sm font-black">
              {step === 'choice' ? 'Partager / Transférer' : 'Contacts StudyCloud'}
            </h3>
            <p className={`text-[11px] font-medium ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
              {messages.length} élément{messages.length > 1 ? 's' : ''} sélectionné{messages.length > 1 ? 's' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-xl cursor-pointer ${isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-white/10 text-[#A79BC2]'}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 'choice' ? (
          <div className="p-4 space-y-2.5">
            <button
              type="button"
              onClick={() => setStep('contacts')}
              className={`w-full p-4 rounded-2xl border flex items-center gap-3.5 text-left transition cursor-pointer ${
                isLight
                  ? 'bg-purple-50/70 hover:bg-purple-100/80 border-purple-200'
                  : 'bg-[#1E1633] hover:bg-[#271D42] border-[#A855F7]/30'
              }`}
            >
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#A855F7] via-[#C026D3] to-[#EC4899] text-white flex items-center justify-center shrink-0 shadow-md">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold">Contacts StudyCloud</div>
                <div className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-[#B4A7CF]'}`}>
                  Cocher plusieurs contacts et envoyer instantanément sans re-télécharger
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={async () => {
                await onShareExternalApps();
                onClose();
              }}
              className={`w-full p-4 rounded-2xl border flex items-center gap-3.5 text-left transition cursor-pointer ${
                isLight
                  ? 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                  : 'bg-[#19132A] hover:bg-[#221A38] border-white/10'
              }`}
            >
              <div className="w-11 h-11 rounded-2xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
                <ExternalLink className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold">Autres applications</div>
                <div className={`text-[11px] mt-0.5 ${isLight ? 'text-slate-600' : 'text-[#B4A7CF]'}`}>
                  Partager vers WhatsApp, email ou les applications de votre appareil
                </div>
              </div>
            </button>
          </div>
        ) : (
          <>
            <div className={`p-3 border-b ${isLight ? 'border-slate-100' : 'border-white/10'}`}>
              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-2xl border ${
                  isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#1D1631] border-[#A855F7]/25'
                }`}
              >
                <Search className="w-4 h-4 opacity-60 shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un contact StudyCloud..."
                  className="flex-1 bg-transparent text-xs outline-none min-w-0"
                  autoFocus
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {filteredContacts.length === 0 ? (
                <div className="py-8 text-center text-xs opacity-65">Aucun contact trouvé.</div>
              ) : (
                filteredContacts.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleContact(c.id)}
                      className={`w-full p-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition cursor-pointer border ${
                        checked
                          ? isLight
                            ? 'bg-purple-50 border-purple-300'
                            : 'bg-[#281E45] border-[#C084FC]/50'
                          : isLight
                          ? 'hover:bg-slate-50 border-transparent'
                          : 'hover:bg-white/5 border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-[#A855F7] to-[#EC4899] text-white font-black text-xs flex items-center justify-center shrink-0">
                          {c.avatar ? (
                            <img src={c.avatar} alt={c.name} className="w-full h-full object-cover" />
                          ) : (
                            getInitials(c.name)
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold truncate">{c.name}</div>
                          {c.subtitle && <div className="text-[10.5px] opacity-65 truncate">{c.subtitle}</div>}
                        </div>
                      </div>

                      {/* Carré à cocher derrière le contact */}
                      <span
                        className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition ${
                          checked
                            ? 'bg-gradient-to-br from-[#A855F7] to-[#EC4899] border-[#E879F9] text-white'
                            : isLight
                            ? 'border-slate-300 bg-white'
                            : 'border-[#8B7FA8] bg-transparent'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div
              className={`p-3.5 border-t flex items-center justify-between gap-2 ${
                isLight ? 'border-slate-100 bg-slate-50/70' : 'border-white/10 bg-[#110C1D]'
              }`}
            >
              <span className="text-xs font-bold opacity-75">
                {selectedIds.length} contact{selectedIds.length > 1 ? 's' : ''} coché{selectedIds.length > 1 ? 's' : ''}
              </span>
              <button
                type="button"
                disabled={selectedIds.length === 0 || isSending}
                onClick={handleConfirmForward}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#A855F7] via-[#C026D3] to-[#EC4899] disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Envoyer</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// MODAL SUPPRESSION : POUR MOI OU POUR TOUS
// ============================================================================
interface DeleteConfirmModalProps {
  messages: ClipTokMessage[];
  myUserId: string;
  isLight?: boolean;
  onClose: () => void;
  onDelete: (scope: 'me' | 'everyone') => Promise<void>;
}

export const ClipTokDeleteModal: React.FC<DeleteConfirmModalProps> = ({
  messages,
  myUserId,
  isLight = false,
  onClose,
  onDelete,
}) => {
  const [busy, setBusy] = useState(false);
  if (messages.length === 0) return null;

  const canDeleteForEveryone = messages.every(
    (m) => String(m.sender_id) === myUserId && Number(m.deleted_for_all || 0) !== 1
  );

  const run = async (scope: 'me' | 'everyone') => {
    setBusy(true);
    try {
      await onDelete(scope);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100090] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm rounded-3xl border shadow-2xl p-5 space-y-4 ${
          isLight ? 'bg-white border-purple-200 text-slate-900' : 'bg-[#161026] border-[#A855F7]/35 text-white'
        }`}
      >
        <div className="space-y-1">
          <h3 className="text-sm font-black">
            Supprimer {messages.length > 1 ? `${messages.length} messages` : 'ce message'} ?
          </h3>
          <p className={`text-xs leading-relaxed ${isLight ? 'text-slate-500' : 'text-[#B4A7CF]'}`}>
            Choisissez si vous souhaitez supprimer uniquement dans votre compte ou aussi chez votre correspondant.
          </p>
        </div>

        <div className="space-y-2">
          {canDeleteForEveryone && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run('everyone')}
              className="w-full py-2.5 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
            >
              Supprimer pour tous
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => run('me')}
            className={`w-full py-2.5 px-4 rounded-2xl border text-xs font-extrabold transition cursor-pointer disabled:opacity-50 ${
              isLight
                ? 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-700'
                : 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/35 text-rose-300'
            }`}
          >
            Supprimer pour moi
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className={`w-full py-2.5 px-4 rounded-2xl text-xs font-bold transition cursor-pointer ${
              isLight ? 'bg-slate-100 hover:bg-slate-200 text-slate-700' : 'bg-white/10 hover:bg-white/15 text-[#E9D5FF]'
            }`}
          >
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
};
