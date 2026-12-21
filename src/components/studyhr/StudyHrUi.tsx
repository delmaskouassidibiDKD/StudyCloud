import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  X,
  XCircle,
} from 'lucide-react';

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral' | 'violet';

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: 'bg-[#27C58A]/12 text-[#27C58A] border-[#27C58A]/35',
  warning: 'bg-[#F3B64B]/12 text-[#F3B64B] border-[#F3B64B]/35',
  error: 'bg-[#F16B78]/12 text-[#F16B78] border-[#F16B78]/35',
  info: 'bg-[#435BFF]/15 text-[#8DA0FF] border-[#435BFF]/40',
  violet: 'bg-[#755BFF]/15 text-[#B4A5FF] border-[#755BFF]/40',
  neutral: 'bg-[#151E38] text-[#A3AEC7] border-[#293451]',
};

const TONE_ICONS: Record<BadgeTone, React.ReactNode> = {
  success: <CheckCircle2 className="w-3 h-3 shrink-0" />,
  warning: <Clock className="w-3 h-3 shrink-0" />,
  error: <XCircle className="w-3 h-3 shrink-0" />,
  info: <Info className="w-3 h-3 shrink-0" />,
  violet: <Info className="w-3 h-3 shrink-0" />,
  neutral: <AlertCircle className="w-3 h-3 shrink-0" />,
};

/**
 * Badge d'état accessible : associe TOUJOURS icône + texte + bordure (jamais couleur seule).
 */
export const StatusBadge: React.FC<{ label: string; tone?: BadgeTone; className?: string }> = ({
  label,
  tone = 'neutral',
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium border whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
  >
    {TONE_ICONS[tone]}
    <span>{label}</span>
  </span>
);

const AVATAR_GRADIENTS = [
  'from-[#435BFF] to-[#755BFF]',
  'from-[#0EA5E9] to-[#435BFF]',
  'from-[#27C58A] to-[#0D9488]',
  'from-[#755BFF] to-[#EC4899]',
  'from-[#F59E0B] to-[#EA580C]',
];

export const EmployeeAvatar: React.FC<{
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ name, size = 'md', className = '' }) => {
  const parts = (name || 'RH').trim().split(/\s+/);
  const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'RH';
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_GRADIENTS.length;
  const grad = AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
  const dims =
    size === 'xs'
      ? 'w-6 h-6 text-[10px]'
      : size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
      ? 'w-12 h-12 text-base'
      : 'w-9 h-9 text-xs';

  return (
    <div
      className={`rounded-full bg-gradient-to-br ${grad} text-white font-semibold flex items-center justify-center shrink-0 ring-1 ring-[#293451] ${dims} ${className}`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
};

export const KpiCard: React.FC<{
  value: string | number;
  label: string;
  sublabel?: string;
  definition?: string;
  icon: React.ReactNode;
  accent?: string;
  onClick?: () => void;
}> = ({ value, label, sublabel, definition, icon, accent = '#435BFF', onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={!onClick}
    title={definition || label}
    className={`text-left w-full rounded-xl bg-[#090E22] border border-[#293451] p-4 flex items-center justify-between gap-3 transition-colors ${
      onClick ? 'hover:border-[#435BFF]/70 hover:bg-[#10172D] cursor-pointer' : 'cursor-default'
    }`}
  >
    <div className="min-w-0">
      <div className="text-2xl sm:text-[26px] font-semibold tracking-tight text-[#F4F6FF] tabular-nums leading-tight">
        {value}
      </div>
      <div className="text-xs font-medium text-[#A3AEC7] mt-1 truncate">{label}</div>
      {sublabel && <div className="text-[11px] text-[#6E7CA0] mt-0.5 truncate">{sublabel}</div>}
    </div>
    <div
      className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border border-[#293451] bg-[#10172D]"
      style={{ color: accent }}
    >
      {icon}
    </div>
  </button>
);

export const SectionHeader: React.FC<{
  breadcrumb: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ breadcrumb, title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-wider text-[#6E7CA0] mb-0.5">{breadcrumb}</div>
      <h1 className="text-xl sm:text-2xl font-semibold text-[#F4F6FF] tracking-tight truncate">{title}</h1>
      {subtitle && <p className="text-xs sm:text-sm text-[#A3AEC7] mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export const ChartPanel: React.FC<{
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, right, children, className = '' }) => (
  <div className={`rounded-xl bg-[#090E22] border border-[#293451] p-4 sm:p-5 ${className}`}>
    <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
      <div>
        <h2 className="text-sm sm:text-[15px] font-semibold text-[#F4F6FF]">{title}</h2>
        {subtitle && <p className="text-[11px] text-[#6E7CA0] mt-0.5">{subtitle}</p>}
      </div>
      {right}
    </div>
    {children}
  </div>
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="rounded-xl bg-[#090E22] border border-dashed border-[#293451] p-8 text-center flex flex-col items-center justify-center">
    <div className="w-12 h-12 rounded-xl bg-[#10172D] border border-[#293451] flex items-center justify-center text-[#8DA0FF] mb-3">
      {icon}
    </div>
    <h3 className="text-sm font-semibold text-[#F4F6FF]">{title}</h3>
    <p className="text-xs text-[#A3AEC7] mt-1 max-w-md">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const HrModal: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}> = ({ open, title, subtitle, onClose, children, maxWidth = 'max-w-xl' }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} max-h-full flex flex-col rounded-xl bg-[#090E22] border border-[#293451] shadow-2xl overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#293451] bg-[#10172D]">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#F4F6FF] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[#A3AEC7] mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg border border-[#293451] bg-[#151E38] text-[#A3AEC7] hover:text-white flex items-center justify-center shrink-0"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto studyhr-scroll">{children}</div>
      </div>
    </div>
  );
};

export const Field: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, required, hint, children }) => (
  <label className="block space-y-1">
    <span className="text-xs font-medium text-[#A3AEC7] flex items-center gap-1">
      {label}
      {required && <span className="text-[#F16B78]">*</span>}
    </span>
    {children}
    {hint && <span className="block text-[11px] text-[#6E7CA0]">{hint}</span>}
  </label>
);

export const hrInputClass =
  'w-full h-9 px-3 rounded-lg bg-[#050817] border border-[#293451] text-sm text-[#F4F6FF] placeholder-[#6E7CA0] focus:outline-none focus:border-[#435BFF] transition-colors';

export const hrTextareaClass =
  'w-full p-3 rounded-lg bg-[#050817] border border-[#293451] text-sm text-[#F4F6FF] placeholder-[#6E7CA0] focus:outline-none focus:border-[#435BFF] transition-colors resize-y';

export const hrBtnPrimary =
  'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-[#435BFF] hover:bg-[#5268FF] text-white text-xs sm:text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer';

export const hrBtnSecondary =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#151E38] hover:bg-[#1D284A] border border-[#293451] text-[#F4F6FF] text-xs sm:text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer';

export const hrBtnDanger =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#F16B78]/15 hover:bg-[#F16B78]/25 border border-[#F16B78]/40 text-[#F16B78] text-xs sm:text-sm font-medium transition-colors disabled:opacity-50 cursor-pointer';

export function formatMoney(val: number | null | undefined, currency = 'XOF'): string {
  if (val === null || val === undefined) return 'Confidentiel';
  return `${Math.round(val).toLocaleString('fr-FR')} ${currency}`;
}

export function formatDateFr(iso: string | number | null | undefined): string {
  if (!iso) return '—';
  const d = typeof iso === 'number' ? new Date(iso) : new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function approvalTone(status: string): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'approved':
      return { label: 'Approuvé', tone: 'success' };
    case 'manager_approved':
      return { label: 'Validé N1', tone: 'info' };
    case 'rejected':
      return { label: 'Refusé', tone: 'error' };
    case 'cancelled':
      return { label: 'Annulé', tone: 'neutral' };
    case 'needs_info':
      return { label: 'Complément requis', tone: 'warning' };
    default:
      return { label: 'En attente', tone: 'warning' };
  }
}

/**
 * Neutralise les formules tableur (CSV/XLSX) commençant par =, +, -, @, tabulation ou retour chariot.
 */
export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export function sanitizeSpreadsheetRows<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.map((row) => {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      clean[k] = sanitizeSpreadsheetCell(v);
    }
    return clean as T;
  });
}

/**
 * Vérifie qu'une URL de téléchargement utilise uniquement un schéma sûr (https, http ou chemin relatif).
 */
export function isSafeDownloadUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const s = url.trim();
  if (s.startsWith('/api/studyhr/')) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
