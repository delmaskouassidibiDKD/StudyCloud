/**
 * StudyCloud — NoteFlow : Composants d'actions réutilisables (Style MaintPro)
 * - NoteFlowRowActionMenu : Bouton trois traits (≡) ouvrant un menu Modifier / Supprimer (+ actions optionnelles)
 * - NoteFlowConfirmModal  : Boîte de confirmation élégante « OK » avant toute suppression
 * - NoteFlowCompactFileCard : Carte fichier compacte (style Espace Cloud Pro réduit de moitié) avec vrais logos PDF/Word/Excel/CSV
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Download, Loader2, Menu, Pencil, Trash2, X } from 'lucide-react';
import { DriveProFileIcon } from '../../drive-pro/DriveProFileIcons';
import { formatBytesCompact, getNfTokens, useNoteFlowSchoolTheme } from './noteflowSchoolTheme';

export interface RowActionExtraItem {
  label: string;
  icon?: React.ReactNode | React.ComponentType<{ className?: string }>;
  onClick: () => void;
  danger?: boolean;
}

interface NoteFlowRowActionMenuProps {
  label?: string;
  onEdit?: () => void;
  onDelete?: () => void;
  editLabel?: string;
  deleteLabel?: string;
  extraItems?: RowActionExtraItem[];
  disabled?: boolean;
  align?: 'left' | 'right';
}

export const NoteFlowRowActionMenu: React.FC<NoteFlowRowActionMenuProps> = ({
  label,
  onEdit,
  onDelete,
  editLabel = 'Modifier',
  deleteLabel = 'Supprimer',
  extraItems = [],
  disabled = false,
  align = 'right',
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuW = 180;
      const left =
        align === 'right'
          ? Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.right - menuW))
          : Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left));
      const spaceBelow = window.innerHeight - rect.bottom;
      const top = spaceBelow < 180 ? Math.max(8, rect.top - 150) : rect.bottom + 4;
      setCoords({ top, left });
    };
    updatePosition();

    const handleClickOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, align]);

  if (!onEdit && !onDelete && extraItems.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`w-7 h-7 rounded-lg border flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-40 ${
          isBlack
            ? 'bg-[#1e293b] hover:bg-slate-700 border-slate-600 text-slate-200'
            : 'bg-white hover:bg-slate-100 border-slate-400 text-slate-800'
        }`}
        title={label ? `Options — ${label}` : 'Options (Modifier / Supprimer)'}
        aria-label={label ? `Options ${label}` : 'Options'}
      >
        <Menu className="w-3.5 h-3.5" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{ position: 'fixed', top: coords.top, left: coords.left, width: 184 }}
            className={`z-[100080] rounded-xl border p-1.5 shadow-2xl space-y-0.5 ${
              isBlack
                ? 'bg-[#0f172a] border-slate-600 text-slate-100'
                : 'bg-white border-slate-400 text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onEdit();
                }}
                className={`w-full px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 text-left transition cursor-pointer ${
                  isBlack ? 'hover:bg-slate-800 text-slate-100' : 'hover:bg-slate-100 text-slate-900'
                }`}
              >
                <Pencil className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span className="truncate">{editLabel}</span>
              </button>
            )}

            {extraItems.map((item, idx) => {
              const renderIcon = () => {
                if (!item.icon) return null;
                if (React.isValidElement(item.icon)) {
                  return <span className="shrink-0 opacity-85 flex items-center">{item.icon}</span>;
                }
                if (typeof item.icon === 'function' || typeof item.icon === 'object') {
                  const IconComp = item.icon as React.ComponentType<{ className?: string }>;
                  return <IconComp className="w-3.5 h-3.5 shrink-0 opacity-85" />;
                }
                return null;
              };
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 text-left transition cursor-pointer ${
                    item.danger
                      ? isBlack
                        ? 'text-rose-300 hover:bg-rose-950/70'
                        : 'text-rose-700 hover:bg-rose-50'
                      : isBlack
                      ? 'hover:bg-slate-800 text-slate-100'
                      : 'hover:bg-slate-100 text-slate-900'
                  }`}
                >
                  {renderIcon()}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}

            {onDelete && (
              <>
                {(onEdit || extraItems.length > 0) && (
                  <div
                    className={`my-1 border-t ${
                      isBlack ? 'border-slate-700' : 'border-slate-300'
                    }`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onDelete();
                  }}
                  className={`w-full px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 text-left transition cursor-pointer ${
                    isBlack
                      ? 'text-rose-300 hover:bg-rose-950/70'
                      : 'text-rose-700 hover:bg-rose-50'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{deleteLabel}</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
};

interface NoteFlowConfirmModalProps {
  open: boolean;
  title: string;
  description?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const NoteFlowConfirmModal: React.FC<NoteFlowConfirmModalProps> = ({
  open,
  title,
  description,
  message,
  confirmLabel = 'OK, supprimer',
  cancelLabel = 'Annuler',
  busy = false,
  onCancel,
  onConfirm,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const tk = getNfTokens(isBlack);
  const bodyText = description || message || '';

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100090] bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => !busy && onCancel()}
    >
      <div
        className={`w-full max-w-md rounded-2xl overflow-hidden ${tk.modalPanel}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`px-5 py-3.5 flex items-center justify-between gap-3 ${tk.modalHeader}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-rose-500/15 text-rose-500 border border-rose-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <h3 className={`text-sm font-extrabold truncate ${tk.heading}`}>{title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`p-1 rounded-lg ${tk.muted} hover:opacity-100 cursor-pointer`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <p className={`text-xs leading-relaxed ${tk.text}`}>{bodyText}</p>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className={`h-9 px-4 rounded-lg text-xs ${tk.btnSecondary}`}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="h-9 px-4 rounded-lg text-xs font-extrabold bg-rose-600 hover:bg-rose-700 text-white border border-rose-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>{confirmLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface NoteFlowCompactFileCardProps {
  extension: 'pdf' | 'docx' | 'xlsx' | 'csv' | string;
  label?: string;
  title?: string;
  meta?: string;
  fileName?: string;
  sizeBytes?: number;
  href: string;
  download?: boolean;
}

/**
 * Carte fichier compacte inspirée d'Espace Cloud Pro (format réduit et propre, jamais encombrant)
 * affichant le vrai logo 3D coloré (PDF rouge, Word bleu, Excel vert, CSV vert).
 */
export const NoteFlowCompactFileCard: React.FC<NoteFlowCompactFileCardProps> = ({
  extension,
  label,
  title,
  meta,
  fileName,
  sizeBytes,
  href,
  download = true,
}) => {
  const { isBlack } = useNoteFlowSchoolTheme();
  const displayLabel = label || title || fileName || extension.toUpperCase();
  const displayMeta =
    meta || (sizeBytes && sizeBytes > 0 ? formatBytesCompact(sizeBytes) : extension.toUpperCase());
  const effectiveFileName = fileName || (title && title.includes('.') ? title : undefined);

  const finalHref = (() => {
    if (!href || /^(javascript|data|vbscript):/i.test(href.trim())) return '#';
    if (!download) return href;
    try {
      const u = new URL(
        href,
        typeof window !== 'undefined' ? window.location.origin : 'https://studycloud.dkd-technologies.com'
      );
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '#';
      if (u.pathname.includes('/api/noteflow/media')) {
        u.searchParams.set('dl', '1');
        if (effectiveFileName) {
          u.searchParams.set('name', effectiveFileName);
        }
        return u.toString();
      }
      return u.toString();
    } catch {}
    return '#';
  })();

  return (
    <a
      href={finalHref}
      target="_blank"
      rel="noopener noreferrer"
      download={download ? effectiveFileName || true : undefined}
      className={`group inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition min-w-[145px] max-w-[260px] ${
        isBlack
          ? 'bg-[#0f172a] border-slate-700 hover:border-blue-500 text-slate-100'
          : 'bg-white border-slate-300 hover:border-[#0051c3] text-slate-900 shadow-2xs'
      }`}
    >
      <div className="shrink-0">
        <DriveProFileIcon extension={extension} size={22} />
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="text-[11px] font-bold truncate" title={displayLabel}>
          {displayLabel}
        </div>
        <div className={`text-[10px] truncate tabular-nums ${isBlack ? 'text-slate-400' : 'text-slate-600'}`}>
          {displayMeta}
        </div>
      </div>
      <Download
        className={`w-3.5 h-3.5 shrink-0 transition ${
          isBlack ? 'text-slate-400 group-hover:text-blue-400' : 'text-slate-500 group-hover:text-[#0051c3]'
        }`}
      />
    </a>
  );
};
