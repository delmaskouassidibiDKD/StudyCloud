/**
 * StudyCloud — Système de thème & utilitaires visuels NoteFlow Établissements
 * Fournit un mode Clair haute lisibilité (bordures nettes, boutons sombres) et
 * un mode Sombre Noir pur (style Espace Cloud Pro / Obsidian) synchronisé entre
 * tous les onglets, modales et le portail de dépôt rapide.
 */

import { useCallback, useEffect, useState } from 'react';

const THEME_STORAGE_KEY = 'studycloud_noteflow_school_black_mode';
const THEME_SYNC_EVENT = 'studycloud:noteflow-school-theme-change';

export function readStoredBlackMode(): boolean {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === '1' || saved === 'true') return true;
    if (saved === '0' || saved === 'false') return false;
    // Par défaut, suit le thème sombre global si activé, sinon clair haute précision
    return document.documentElement.classList.contains('dark');
  } catch {
    return false;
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

/**
 * Palette de couleurs de marque raffinées pour les établissements & cartes 3D
 */
export const SCHOOL_BRAND_COLORS: Array<{
  hex: string;
  darkHex: string;
  label: string;
}> = [
  { hex: '#0f172a', darkHex: '#020617', label: 'Obsidienne' },
  { hex: '#0051c3', darkHex: '#003685', label: 'Bleu Académique' },
  { hex: '#0f766e', darkHex: '#0b4f4a', label: 'Émeraude' },
  { hex: '#1d4ed8', darkHex: '#1e3a8a', label: 'Cobalt' },
  { hex: '#b45309', darkHex: '#78350f', label: 'Ambre' },
  { hex: '#9f1239', darkHex: '#6b0b26', label: 'Bordeaux' },
  { hex: '#4338ca', darkHex: '#2e258f', label: 'Indigo' },
  { hex: '#334155', darkHex: '#1e293b', label: 'Ardoise' },
];

/**
 * Couleurs d'accent déterministes pour les cartes 3D de classes et matières
 */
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

/**
 * Jetons de classes utilitaires unifiés pour garantir des lignes ultra-visibles
 * et des boutons parfaitement contrastés en mode Clair ET mode Sombre Noir pur.
 */
export function getNfTokens(isBlack: boolean) {
  return {
    // Conteneurs principaux
    canvas: isBlack ? 'bg-[#000000] text-[#f5f7fa]' : 'bg-[#eef2f6] text-slate-900',
    sidebar: isBlack
      ? 'bg-[#090b0f] border-[#2c3342] text-[#f5f7fa]'
      : 'bg-white border-slate-300 text-slate-900',
    topbar: isBlack
      ? 'bg-[#090b0f] border-[#2c3342] text-white'
      : 'bg-white border-slate-300 text-slate-900',
    subheader: isBlack
      ? 'bg-[#0d1016] border-[#2c3342] text-white'
      : 'bg-white border-slate-300 text-slate-900',

    // Cartes & panneaux (lignes bien nettes)
    card: isBlack
      ? 'bg-[#10131a] border-[#2f3747] text-[#f5f7fa]'
      : 'bg-white border-slate-300 text-slate-900',
    cardMuted: isBlack
      ? 'bg-[#0a0c11] border-[#283040] text-[#e2e8f0]'
      : 'bg-slate-50 border-slate-300 text-slate-800',
    card3d: isBlack
      ? 'bg-[#11151d] border-2 border-[#343e52] border-b-[4px] border-b-[#4b5873] hover:border-[#60a5fa] hover:border-b-[#3b82f6] shadow-[0_8px_20px_-6px_rgba(0,0,0,0.85)]'
      : 'bg-white border-2 border-slate-300 border-b-[4px] border-b-slate-400 hover:border-slate-500 hover:border-b-[#0f172a] shadow-[0_6px_16px_-4px_rgba(15,23,42,0.12)]',

    // Séparateurs & lignes de tableaux
    border: isBlack ? 'border-[#2c3342]' : 'border-slate-300',
    borderStrong: isBlack ? 'border-[#3f4a5e]' : 'border-slate-400',
    divide: isBlack ? 'divide-[#262d3b]' : 'divide-slate-300',

    // Typographie
    heading: isBlack ? 'text-white' : 'text-slate-950',
    text: isBlack ? 'text-[#e2e8f0]' : 'text-slate-800',
    muted: isBlack ? 'text-[#94a3b8]' : 'text-slate-600',
    subtle: isBlack ? 'text-[#64748b]' : 'text-slate-500',

    // Champs de formulaire (bordures nettement dessinées)
    input: isBlack
      ? 'bg-[#06070a] border border-[#3a4458] focus:border-[#3b82f6] text-white placeholder:text-[#64748b] outline-none transition'
      : 'bg-white border border-slate-400 focus:border-[#0f172a] text-slate-900 placeholder:text-slate-400 outline-none transition',

    // Boutons (autoritaire, sombre/noir en clair, haute netteté en mode noir)
    btnPrimary: isBlack
      ? 'bg-white hover:bg-neutral-200 text-black border border-white font-bold shadow-xs transition cursor-pointer active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed'
      : 'bg-[#0a0c10] hover:bg-black text-white border border-black font-bold shadow-xs transition cursor-pointer active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed',
    btnAccent: isBlack
      ? 'bg-[#2563eb] hover:bg-[#3b82f6] text-white border border-[#60a5fa]/60 font-bold shadow-xs transition cursor-pointer active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed'
      : 'bg-[#0051c3] hover:bg-[#003f99] text-white border border-[#003f99] font-bold shadow-xs transition cursor-pointer active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed',
    btnSecondary: isBlack
      ? 'bg-[#141821] hover:bg-[#1e2432] text-[#f1f5f9] border border-[#3a4458] hover:border-[#64748b] font-semibold transition cursor-pointer active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed'
      : 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-400 hover:border-slate-600 font-semibold transition cursor-pointer active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed',
    btnDanger: isBlack
      ? 'bg-[#2a1215] hover:bg-[#3f171c] text-[#fda4af] border border-[#7f1d1d] font-semibold transition cursor-pointer active:scale-[0.98] disabled:opacity-45'
      : 'bg-red-50 hover:bg-red-100 text-red-700 border border-red-300 font-semibold transition cursor-pointer active:scale-[0.98] disabled:opacity-45',

    // En-tête de tableau & lignes
    tableHead: isBlack
      ? 'bg-[#0a0c11] text-[#cbd5e1] border-b-2 border-[#343e52]'
      : 'bg-slate-100 text-slate-800 border-b-2 border-slate-300',
    tableRowHover: isBlack ? 'hover:bg-[#161b26]' : 'hover:bg-slate-50',

    // Modale
    modalPanel: isBlack
      ? 'bg-[#0d1017] border-2 border-[#3a4458] text-white shadow-[0_24px_64px_rgba(0,0,0,0.95)]'
      : 'bg-white border-2 border-slate-400 text-slate-900 shadow-2xl',
    modalHeader: isBlack
      ? 'bg-[#080a0f] border-b border-[#2c3342]'
      : 'bg-slate-50 border-b border-slate-300',
  };
}
