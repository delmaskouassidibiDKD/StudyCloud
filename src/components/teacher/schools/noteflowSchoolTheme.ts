/**
 * StudyCloud — Système de thème & utilitaires visuels NoteFlow (Style MaintPro)
 * Mode Sombre activé par défaut (#0B1120 / #111827 / lignes nettes #334155)
 * et Mode Clair pur à lignes bien visibles (#EEF2F6 / #FFFFFF / bordures nettes #CBD5E1 & #94A3B8),
 * synchronisé entre tous les écrans, modales et portails NoteFlow.
 */

import { useCallback, useEffect, useState } from 'react';

const THEME_STORAGE_KEY = 'studycloud_noteflow_school_theme_v2';
const THEME_SYNC_EVENT = 'studycloud:noteflow-school-theme-change';

export function readStoredBlackMode(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === '1' || saved === 'true') return true;
    if (saved === '0' || saved === 'false') return false;
    return true; // Mode sombre activé par défaut
  } catch {
    return true;
  }
}

export function writeStoredBlackMode(enabled: boolean): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent(THEME_SYNC_EVENT, { detail: { isBlack: enabled } }));
  } catch {}
}

export function useNoteFlowSchoolTheme(): {
  isBlack: boolean;
  setBlack: (next: boolean) => void;
  toggleBlack: () => void;
} {
  const [isBlack, setIsBlack] = useState<boolean>(() => readStoredBlackMode());

  useEffect(() => {
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ isBlack?: boolean }>).detail;
      if (typeof detail?.isBlack === 'boolean') {
        setIsBlack(detail.isBlack);
      } else {
        setIsBlack(readStoredBlackMode());
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === THEME_STORAGE_KEY) {
        setIsBlack(readStoredBlackMode());
      }
    };
    window.addEventListener(THEME_SYNC_EVENT, onSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(THEME_SYNC_EVENT, onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setBlack = useCallback((next: boolean) => {
    setIsBlack(next);
    writeStoredBlackMode(next);
  }, []);

  const toggleBlack = useCallback(() => {
    setIsBlack((prev) => {
      const next = !prev;
      writeStoredBlackMode(next);
      return next;
    });
  }, []);

  return { isBlack, setBlack, toggleBlack };
}

export const SCHOOL_BRAND_COLORS: Array<{
  hex: string;
  darkHex: string;
  label: string;
}> = [
  { hex: '#0051c3', darkHex: '#003685', label: 'Bleu Académique' },
  { hex: '#0f172a', darkHex: '#020617', label: 'Obsidienne' },
  { hex: '#0f766e', darkHex: '#0b4f4a', label: 'Émeraude' },
  { hex: '#1d4ed8', darkHex: '#1e3a8a', label: 'Cobalt' },
  { hex: '#b45309', darkHex: '#78350f', label: 'Ambre' },
  { hex: '#9f1239', darkHex: '#6b0b26', label: 'Bordeaux' },
  { hex: '#4338ca', darkHex: '#2e258f', label: 'Indigo' },
  { hex: '#334155', darkHex: '#1e293b', label: 'Ardoise' },
];

const ACCENT_RING = [
  '#0051c3',
  '#0f766e',
  '#b45309',
  '#4338ca',
  '#be123c',
  '#0369a1',
  '#15803d',
  '#6d28d9',
];

export function getDeterministicAccent(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return ACCENT_RING[Math.abs(hash) % ACCENT_RING.length];
}

export function getBrandDarkBorder(hex: string | undefined | null): string {
  const found = SCHOOL_BRAND_COLORS.find((c) => c.hex.toLowerCase() === String(hex || '').toLowerCase());
  return found ? found.darkHex : '#020617';
}

export function formatRoleLabelFr(role?: string | null): string {
  if (role === 'director') return 'Directeur';
  if (role === 'censor') return 'Censeur';
  if (role === 'secretary') return 'Secrétaire';
  return 'Membre';
}

export function formatShortDateFr(ts?: number | null): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

export function formatDateTimeFr(ts?: number | null): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function formatBytesCompact(bytes?: number | null): string {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return '0 Ko';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
  return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
}

export const formatBytesFr = formatBytesCompact;

/**
 * Jetons de classes utilitaires unifiés (Design System MaintPro Sombre par défaut + Clair pur à lignes nettes)
 */
export function getNfTokens(isBlack: boolean) {
  return {
    // Conteneurs principaux
    canvas: isBlack ? 'bg-[#0b1120] text-slate-100' : 'bg-[#eef2f6] text-slate-900',
    page: isBlack ? 'bg-[#0b1120] text-slate-100' : 'bg-[#eef2f6] text-slate-900',
    sidebar: isBlack
      ? 'bg-[#0f172a] border-slate-700/90 text-slate-100'
      : 'bg-white border-slate-300 text-slate-900',
    topbar: isBlack
      ? 'bg-[#0f172a] border-slate-700/90 text-white'
      : 'bg-white border-slate-300 text-slate-900',
    subheader: isBlack
      ? 'bg-[#111827] border-slate-700/90 text-white'
      : 'bg-white border-slate-300 text-slate-900',

    // Cartes & panneaux (lignes pures et bien lisibles en mode clair comme en mode sombre)
    card: isBlack
      ? 'bg-[#111827] border-slate-700/90 text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.35)]'
      : 'bg-white border-slate-300 text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]',
    cardMuted: isBlack
      ? 'bg-[#0d1424] border-slate-700/90 text-slate-200'
      : 'bg-[#f4f7fa] border-slate-300 text-slate-800',
    card3d: isBlack
      ? 'bg-[#111827] border border-slate-700 hover:border-blue-500 shadow-sm transition-colors'
      : 'bg-white border border-slate-300 hover:border-[#0051c3] shadow-[0_1px_3px_rgba(15,23,42,0.08)] transition-colors',

    // Séparateurs & lignes de tableaux (purs, jamais délavés en mode clair)
    border: isBlack ? 'border-slate-700/90' : 'border-slate-300',
    borderStrong: isBlack ? 'border-slate-600' : 'border-slate-400',
    divide: isBlack ? 'divide-slate-700/80' : 'divide-slate-300',

    // Typographie
    heading: isBlack ? 'text-white' : 'text-slate-950',
    text: isBlack ? 'text-slate-200' : 'text-slate-800',
    muted: isBlack ? 'text-slate-400' : 'text-slate-600',
    subtle: isBlack ? 'text-slate-500' : 'text-slate-500',

    // Champs de formulaire
    input: isBlack
      ? 'bg-[#0b1120] border border-slate-600 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/25 text-white placeholder:text-slate-500 outline-none transition'
      : 'bg-white border border-slate-400 focus:border-[#0051c3] focus:ring-2 focus:ring-[#0051c3]/20 text-slate-950 placeholder:text-slate-500 outline-none transition',

    // Boutons
    btnPrimary: isBlack
      ? 'bg-blue-600 hover:bg-blue-500 text-white border border-blue-500 font-semibold shadow-xs transition cursor-pointer active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed'
      : 'bg-[#0051c3] hover:bg-[#003f99] text-white border border-[#003f99] font-semibold shadow-xs transition cursor-pointer active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed',
    btnAccent: isBlack
      ? 'bg-blue-600 hover:bg-blue-500 text-white border border-blue-500 font-semibold shadow-xs transition cursor-pointer active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed'
      : 'bg-[#0051c3] hover:bg-[#003f99] text-white border border-[#003f99] font-semibold shadow-xs transition cursor-pointer active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed',
    btnSecondary: isBlack
      ? 'bg-[#1e293b] hover:bg-slate-700 text-slate-100 border border-slate-600 font-medium transition cursor-pointer active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed'
      : 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-400 hover:border-slate-500 font-medium transition cursor-pointer active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed',
    btnDanger: isBlack
      ? 'bg-rose-950/70 hover:bg-rose-900/80 text-rose-200 border border-rose-700 font-medium transition cursor-pointer active:scale-[0.99] disabled:opacity-45'
      : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-medium transition cursor-pointer active:scale-[0.99] disabled:opacity-45',

    // En-tête de tableau & lignes
    tableHead: isBlack
      ? 'bg-[#0f172a] text-slate-200 border-b border-slate-700'
      : 'bg-slate-100 text-slate-800 border-b border-slate-300',
    tableRowHover: isBlack ? 'hover:bg-slate-800/70' : 'hover:bg-blue-50/70',

    // Modale
    modalPanel: isBlack
      ? 'bg-[#111827] border border-slate-600 text-white shadow-2xl'
      : 'bg-white border border-slate-400 text-slate-950 shadow-2xl',
    modalHeader: isBlack
      ? 'bg-[#0f172a] border-b border-slate-700'
      : 'bg-slate-100 border-b border-slate-300',

    // Badges statut
    badgeBlue: isBlack
      ? 'bg-blue-500/15 text-blue-300 border border-blue-500/40'
      : 'bg-blue-50 text-[#0051c3] border border-blue-300',
    badgeNeutral: isBlack
      ? 'bg-slate-800 text-slate-200 border border-slate-600'
      : 'bg-slate-100 text-slate-800 border border-slate-300',
    badgeGreen: isBlack
      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
      : 'bg-emerald-50 text-emerald-800 border border-emerald-300',
    badgeAmber: isBlack
      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
      : 'bg-amber-50 text-amber-900 border border-amber-300',
  };
}
