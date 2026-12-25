import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, X } from 'lucide-react';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'error' | 'violet';

export const STATUS_DOT_STYLES: Record<BadgeTone, { dot: string; text: string }> = {
  neutral: {
    dot: 'bg-[#8B95A1] dark:bg-[#6E7F91]',
    text: 'text-[#5A6572] dark:text-[#9AAAB9]',
  },
  info: {
    dot: 'bg-[#2563EB] dark:bg-[#60A5FA]',
    text: 'text-[#1D4ED8] dark:text-[#93C5FD]',
  },
  success: {
    dot: 'bg-[#15803D] dark:bg-[#34D399]',
    text: 'text-[#15803D] dark:text-[#6EE7B7]',
  },
  warning: {
    dot: 'bg-[#B45309] dark:bg-[#F59E0B]',
    text: 'text-[#B45309] dark:text-[#FCD34D]',
  },
  error: {
    dot: 'bg-[#B91C1C] dark:bg-[#F87171]',
    text: 'text-[#B91C1C] dark:text-[#FCA5A5]',
  },
  violet: {
    dot: 'bg-[#6D28D9] dark:bg-[#A78BFA]',
    text: 'text-[#6D28D9] dark:text-[#C4B5FD]',
  },
};

export const StatusBadge: React.FC<{
  label: string;
  tone?: BadgeTone;
  className?: string;
}> = ({ label, tone = 'neutral', className = '' }) => {
  const s = STATUS_DOT_STYLES[tone] || STATUS_DOT_STYLES.neutral;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap ${s.text} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${s.dot}`} />
      <span>{label}</span>
    </span>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
    <div className="min-w-0">
      <h1 className="text-[20px] sm:text-[22px] font-bold tracking-[-0.02em] text-[#14181F] dark:text-[#F2F5F8] truncate">
        {title}
      </h1>
      {subtitle && (
        <p className="text-[13px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 leading-snug">
          {subtitle}
        </p>
      )}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export const KpiCard: React.FC<{
  label: string;
  value: string | number;
  hint?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'error' | 'gold';
  onClick?: () => void;
}> = ({ label, value, hint, icon, tone = 'default', onClick }) => {
  const valueTone =
    tone === 'success'
      ? 'text-[#15803D] dark:text-[#34D399]'
      : tone === 'warning'
        ? 'text-[#B45309] dark:text-[#FBBF24]'
        : tone === 'error'
          ? 'text-[#B91C1C] dark:text-[#F87171]'
          : tone === 'gold'
            ? 'text-[#9A6F2A] dark:text-[#D6A75E]'
            : 'text-[#14181F] dark:text-[#F2F5F8]';

  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full bg-white dark:bg-[#141E28] border border-[#E4E1D8] dark:border-[#223040] rounded-xl px-4 py-3.5 transition-colors ${
        onClick ? 'cursor-pointer hover:border-[#C89B54]/60 dark:hover:border-[#D6A75E]/50' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E7781] dark:text-[#8B9BB0] truncate">
          {label}
        </span>
        {icon && (
          <span className="text-[#8B95A1] dark:text-[#6E7F91] shrink-0">
            {icon}
          </span>
        )}
      </div>
      <div className={`text-[22px] sm:text-[24px] font-bold tracking-[-0.025em] tabular-nums leading-tight ${valueTone}`}>
        {value}
      </div>
      {hint && (
        <div className="text-[12px] text-[#6E7781] dark:text-[#8B9BB0] mt-1.5 truncate">
          {hint}
        </div>
      )}
    </Tag>
  );
};

export const Panel: React.FC<{
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  noPadding?: boolean;
}> = ({ title, subtitle, right, children, className = '', noPadding = false }) => (
  <div
    className={`bg-white dark:bg-[#141E28] border border-[#E4E1D8] dark:border-[#223040] rounded-xl overflow-hidden ${className}`}
  >
    {(title || right) && (
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#EFECE4] dark:border-[#1E2B38] flex items-center justify-between gap-3">
        <div className="min-w-0">
          {title && (
            <h2 className="text-[14px] font-semibold text-[#14181F] dark:text-[#F2F5F8] truncate">
              {title}
            </h2>
          )}
          {subtitle && (
            <p className="text-[12px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 truncate">
              {subtitle}
            </p>
          )}
        </div>
        {right && <div className="flex items-center gap-2 shrink-0">{right}</div>}
      </div>
    )}
    <div className={noPadding ? '' : 'p-4 sm:p-5'}>{children}</div>
  </div>
);

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="py-12 px-6 text-center flex flex-col items-center justify-center">
    {icon && (
      <div className="w-11 h-11 rounded-xl bg-[#F4F3EE] dark:bg-[#192532] border border-[#E4E1D8] dark:border-[#243446] flex items-center justify-center text-[#6E7781] dark:text-[#8B9BB0] mb-3">
        {icon}
      </div>
    )}
    <h3 className="text-[14px] font-semibold text-[#14181F] dark:text-[#F2F5F8]">{title}</h3>
    {description && (
      <p className="text-[12.5px] text-[#6E7781] dark:text-[#8B9BB0] mt-1 max-w-md leading-relaxed">
        {description}
      </p>
    )}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const HrModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}> = ({ open, onClose, title, subtitle, children, size = 'md' }) => {
  if (!open) return null;
  const maxW =
    size === 'sm'
      ? 'max-w-md'
      : size === 'lg'
        ? 'max-w-2xl'
        : size === 'xl'
          ? 'max-w-4xl'
          : 'max-w-xl';

  const modalNode = (
    <div
      className="fixed inset-0 z-[99990] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-6 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxW} bg-white dark:bg-[#141E28] border border-[#E4E1D8] dark:border-[#243446] rounded-t-2xl sm:rounded-xl shadow-2xl max-h-[88dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden`}
      >
        <div className="px-5 py-4 border-b border-[#EFECE4] dark:border-[#1E2B38] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-[#14181F] dark:text-[#F2F5F8] truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[12px] text-[#6E7781] dark:text-[#8B9BB0] mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#6E7781] dark:text-[#8B9BB0] hover:bg-[#F4F3EE] dark:hover:bg-[#1D2B3A] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export const Field: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, required, hint, children }) => (
  <label className="block">
    <span className="block text-[11.5px] font-semibold text-[#4B5563] dark:text-[#9AAAB9] mb-1.5">
      {label}
      {required && <span className="text-[#C89B54] ml-0.5">*</span>}
    </span>
    {children}
    {hint && <span className="block text-[11px] text-[#6E7781] dark:text-[#7B8B9C] mt-1">{hint}</span>}
  </label>
);

export const inputCls =
  'w-full px-3 py-2 rounded-lg bg-[#FAF9F5] dark:bg-[#0F1720] border border-[#DFDCD2] dark:border-[#243446] text-[13px] text-[#14181F] dark:text-[#F2F5F8] placeholder-[#9CA3AF] dark:placeholder-[#5D6E80] focus:outline-none focus:border-[#16242E] dark:focus:border-[#D6A75E] transition-colors';

export const btnPrimary =
  'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16242E] hover:bg-[#223544] dark:bg-[#D6A75E] dark:hover:bg-[#E0B56E] text-white dark:text-[#0B1116] text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-colors disabled:opacity-50';

export const btnSecondary =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#192532] hover:bg-[#F4F3EE] dark:hover:bg-[#223244] border border-[#DFDCD2] dark:border-[#26384B] text-[#14181F] dark:text-[#E5ECF2] text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-50';

export const btnDanger =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#FEF2F2] dark:bg-[#3A1619] hover:bg-[#FEE2E2] dark:hover:bg-[#4D1D22] border border-[#FECACA] dark:border-[#6B262C] text-[#B91C1C] dark:text-[#FCA5A5] text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-50';

const AVATAR_PALETTES = [
  'bg-[#E7EEF5] text-[#16242E] dark:bg-[#1F3142] dark:text-[#D5E4F2]',
  'bg-[#F3ECE0] text-[#7A561E] dark:bg-[#332717] dark:text-[#E8C589]',
  'bg-[#E6F1EB] text-[#17593A] dark:bg-[#183326] dark:text-[#86DFB2]',
  'bg-[#EFEBF6] text-[#4C2A85] dark:bg-[#28203B] dark:text-[#C8B5F5]',
  'bg-[#F5EAE8] text-[#8A2C22] dark:bg-[#381F1D] dark:text-[#F2A79E]',
];

function pickAvatarPalette(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTES[h % AVATAR_PALETTES.length];
}

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeRasterImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const val = url.trim();
  if (!val || val.length > 360000) return false;
  if (SAFE_RASTER_DATA_URL_RE.test(val)) return true;
  if (val.startsWith('/api/studyhr/media?') || val.startsWith('/api/')) {
    return !/[\s"'<>]/.test(val);
  }
  if (val.startsWith('https://') && !/[\s"'<>]/.test(val)) {
    try {
      return new URL(val).protocol === 'https:';
    } catch {
      return false;
    }
  }
  return false;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const CompanyLogo: React.FC<{
  name: string;
  logoUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  darkSurface?: boolean;
}> = ({ name, logoUrl, size = 'md', className = '', darkSurface = false }) => {
  const [imgBroken, setImgBroken] = useState(false);

  useEffect(() => {
    setImgBroken(false);
  }, [logoUrl]);

  const dim =
    size === 'xs'
      ? 'w-7 h-7 rounded-md'
      : size === 'sm'
        ? 'w-8 h-8 rounded-lg'
        : size === 'lg'
          ? 'w-14 h-14 rounded-xl'
          : 'w-10 h-10 rounded-lg';

  const iconDim = size === 'xs' ? 'w-3.5 h-3.5' : size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-4 h-4';

  const hasValidImg = Boolean(logoUrl && !imgBroken && isSafeRasterImageUrl(logoUrl));

  if (hasValidImg && logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={`Logo ${name}`}
        onError={() => setImgBroken(true)}
        className={`${dim} object-cover border shrink-0 bg-white ${
          darkSurface ? 'border-white/15' : 'border-[#E4E1D8] dark:border-[#2A3B4E]'
        } ${className}`}
      />
    );
  }

  return (
    <div
      className={`${dim} flex items-center justify-center shrink-0 border ${
        darkSurface
          ? 'bg-white/10 border-white/15 text-[#D6A75E]'
          : 'bg-[#F4F3EE] dark:bg-[#192532] border-[#E4E1D8] dark:border-[#26384B] text-[#16242E] dark:text-[#D6A75E]'
      } ${className}`}
      aria-label={name}
    >
      <Building2 className={iconDim} />
    </div>
  );
};

export const EmployeeAvatar: React.FC<{
  name: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}> = ({ name, avatarUrl, size = 'md', className = '' }) => {
  const [imgBroken, setImgBroken] = useState(false);

  useEffect(() => {
    setImgBroken(false);
  }, [avatarUrl]);

  const dim =
    size === 'xs'
      ? 'w-7 h-7 text-[10.5px]'
      : size === 'sm'
        ? 'w-8 h-8 text-[11px]'
        : size === 'lg'
          ? 'w-14 h-14 text-[17px]'
          : size === 'xl'
            ? 'w-20 h-20 text-[22px]'
            : 'w-10 h-10 text-[12.5px]';

  const hasValidImg = Boolean(avatarUrl && !imgBroken && isSafeRasterImageUrl(avatarUrl));

  if (hasValidImg && avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgBroken(true)}
        className={`${dim} rounded-full object-cover border border-[#E4E1D8] dark:border-[#2A3B4E] shrink-0 bg-[#F4F3EE] dark:bg-[#192532] ${className}`}
      />
    );
  }

  return (
    <div
      className={`${dim} rounded-full flex items-center justify-center font-bold tracking-tight shrink-0 border border-black/5 dark:border-white/10 ${pickAvatarPalette(name || 'A')} ${className}`}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
};

export function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatCurrency(amount: number | null | undefined, currency = 'XOF'): string {
  if (amount == null || !Number.isFinite(Number(amount))) return '—';
  return `${Math.round(Number(amount)).toLocaleString('fr-FR')} ${currency || 'XOF'}`;
}

export function formatDateFr(iso?: string | null): string {
  if (!iso) return '—';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function isSafeDownloadUrl(url?: string | null): boolean {
  if (!url) return false;
  if (url.startsWith('/api/studyhr/media?') || url.startsWith('/api/')) return true;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function compressImageToDataUrl(file: File, maxDim = 320, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format d’image non pris en charge.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

export function buildPrintHeaderHtml(
  org: { name: string; logoUrl?: string | null },
  heading: string,
  metaLine: string
): string {
  const safeLogo = org.logoUrl && isSafeRasterImageUrl(org.logoUrl) ? escapeHtml(org.logoUrl) : '';
  return `
    <div class="doc-head">
      ${safeLogo ? `<img src="${safeLogo}" alt="" class="doc-logo" />` : ''}
      <div>
        <h1>${escapeHtml(heading)}</h1>
        <div class="meta">${escapeHtml(metaLine)}</div>
      </div>
    </div>
  `;
}

export function openPrintHtml(title: string, bodyHtml: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:;" />
<title>${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #14181F; padding: 28px; margin: 0; font-size: 13px; line-height: 1.5; }
  .doc-head { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; padding-bottom: 12px; border-bottom: 2px solid #16242E; }
  .doc-logo { width: 48px; height: 48px; border-radius: 10px; object-fit: cover; border: 1px solid #E4E1D8; flex-shrink: 0; }
  h1 { font-size: 19px; margin: 0 0 3px; color: #16242E; }
  h2 { font-size: 13.5px; margin: 20px 0 8px; padding-bottom: 5px; border-bottom: 1px solid #E4E1D8; color: #16242E; text-transform: uppercase; letter-spacing: 0.04em; }
  .meta { color: #6E7781; font-size: 12px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; margin-bottom: 12px; }
  .kv { border-bottom: 1px solid #F0EDE5; padding: 5px 0; }
  .kv span { display: block; font-size: 10.5px; color: #6E7781; text-transform: uppercase; letter-spacing: 0.04em; }
  .kv strong { font-size: 13px; color: #14181F; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  th, td { border: 1px solid #E4E1D8; padding: 7px 9px; text-align: left; }
  th { background: #F4F3EE; font-weight: 600; color: #16242E; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .total { font-weight: 700; background: #FAF9F5; }
  .foot { margin-top: 28px; padding-top: 10px; border-top: 1px solid #E4E1D8; font-size: 11px; color: #6E7781; display: flex; justify-content: space-between; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  }, 150);
}
