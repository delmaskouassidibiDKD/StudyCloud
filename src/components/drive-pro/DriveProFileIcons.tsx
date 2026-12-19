import React, { useId } from 'react';
import {
  Briefcase,
  FileText,
  Folder,
  Image as ImageIcon,
  Layers,
  Palette,
} from 'lucide-react';

/**
 * Icône de dossier épurée style StudyCloud (Lucide Icon dans un écrin verre/ambre subtil)
 */
export const DriveProFolderIcon: React.FC<{
  size?: number;
  color?: string;
  className?: string;
}> = ({ size = 48, color = '#F97316', className = '' }) => {
  const isLegacyGold = color.toUpperCase() === '#F4B94F';
  const accent = isLegacyGold ? '#F97316' : color;
  const compact = size <= 24;

  if (compact) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-lg shrink-0 ${className}`}
        style={{
          width: size + 4,
          height: size + 4,
          backgroundColor: `${accent}1A`,
          border: `1px solid ${accent}38`,
          color: accent,
        }}
        aria-hidden="true"
      >
        <Folder style={{ width: Math.max(12, Math.round(size * 0.72)), height: Math.max(12, Math.round(size * 0.72)) }} strokeWidth={1.9} />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center rounded-2xl shrink-0 relative ${className}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(145deg, ${accent}24 0%, ${accent}0D 100%)`,
        border: `1px solid ${accent}40`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.12), 0 8px 18px -6px ${accent}35`,
        color: accent,
      }}
      aria-hidden="true"
    >
      <Folder
        style={{ width: Math.round(size * 0.52), height: Math.round(size * 0.52) }}
        strokeWidth={1.75}
        fill={`${accent}26`}
      />
    </span>
  );
};

/**
 * Mini-icône épurée Lucide pour les catégories de la barre latérale
 * (compatible avec l'appel existant `color` + option `categoryId` pour icône dédiée)
 */
export const DriveProMiniFolderIcon: React.FC<{
  color: string;
  size?: number;
  categoryId?: string;
}> = ({ color, size = 15, categoryId }) => {
  const style = { width: size, height: size, color };
  switch (categoryId) {
    case 'images':
      return <ImageIcon style={style} strokeWidth={1.9} aria-hidden="true" />;
    case 'documents':
      return <FileText style={style} strokeWidth={1.9} aria-hidden="true" />;
    case 'projects':
      return <Briefcase style={style} strokeWidth={1.9} aria-hidden="true" />;
    case 'design':
      return <Palette style={style} strokeWidth={1.9} aria-hidden="true" />;
    case 'other':
      return <Layers style={style} strokeWidth={1.9} aria-hidden="true" />;
    default:
      return <Folder style={style} strokeWidth={1.9} aria-hidden="true" />;
  }
};

export interface FileTypeVisualSpec {
  label: string;
  bodyColor: string;
  topColor: string;
  bottomColor: string;
  edgeColor: string;
  foldColor: string;
  pillColor: string;
  badgeText: string;
}

export function getFileTypeVisual(extension?: string, mimeType?: string): FileTypeVisualSpec {
  const ext = String(extension || '').toLowerCase().replace(/^\./, '');
  const mime = String(mimeType || '').toLowerCase();

  if (ext === 'pdf' || mime === 'application/pdf') {
    return {
      label: 'PDF',
      bodyColor: '#F43F5E',
      topColor: '#FB7185',
      bottomColor: '#E11D48',
      edgeColor: '#9F1239',
      foldColor: '#FDA4AF',
      pillColor: '#881337',
      badgeText: 'PDF',
    };
  }
  if (ext === 'doc' || ext === 'docx' || ext === 'odt' || ext === 'rtf' || mime.includes('word')) {
    return {
      label: 'DOC',
      bodyColor: '#0EA5E9',
      topColor: '#38BDF8',
      bottomColor: '#0284C7',
      edgeColor: '#075985',
      foldColor: '#7DD3FC',
      pillColor: '#0C4A6E',
      badgeText: 'DOC',
    };
  }
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv' || ext === 'ods' || mime.includes('excel') || mime.includes('spreadsheet')) {
    return {
      label: 'XLS',
      bodyColor: '#10B981',
      topColor: '#34D399',
      bottomColor: '#059669',
      edgeColor: '#065F46',
      foldColor: '#6EE7B7',
      pillColor: '#064E3B',
      badgeText: ext === 'csv' ? 'CSV' : 'XLS',
    };
  }
  if (ext === 'ppt' || ext === 'pptx' || ext === 'odp' || mime.includes('presentation') || mime.includes('powerpoint')) {
    return {
      label: 'PPT',
      bodyColor: '#F97316',
      topColor: '#FB923C',
      bottomColor: '#EA580C',
      edgeColor: '#9A3412',
      foldColor: '#FDBA74',
      pillColor: '#7C2D12',
      badgeText: 'PPT',
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'avif', 'bmp', 'heic'].includes(ext) || mime.startsWith('image/')) {
    return {
      label: 'IMG',
      bodyColor: '#EC4899',
      topColor: '#F472B6',
      bottomColor: '#DB2777',
      edgeColor: '#9D174D',
      foldColor: '#F9A8D4',
      pillColor: '#831843',
      badgeText: (ext || 'IMG').toUpperCase().slice(0, 4),
    };
  }
  if (['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v'].includes(ext) || mime.startsWith('video/')) {
    return {
      label: 'VID',
      bodyColor: '#6366F1',
      topColor: '#818CF8',
      bottomColor: '#4F46E5',
      edgeColor: '#3730A3',
      foldColor: '#A5B4FC',
      pillColor: '#312E81',
      badgeText: (ext || 'VID').toUpperCase().slice(0, 4),
    };
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) || mime.startsWith('audio/')) {
    return {
      label: 'AUD',
      bodyColor: '#14B8A6',
      topColor: '#2DD4BF',
      bottomColor: '#0D9488',
      edgeColor: '#115E59',
      foldColor: '#5EEAD4',
      pillColor: '#134E4A',
      badgeText: (ext || 'AUD').toUpperCase().slice(0, 4),
    };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext) || mime.includes('zip')) {
    return {
      label: 'ZIP',
      bodyColor: '#8B5CF6',
      topColor: '#A78BFA',
      bottomColor: '#7C3AED',
      edgeColor: '#5B21B6',
      foldColor: '#C4B5FD',
      pillColor: '#4C1D95',
      badgeText: (ext || 'ZIP').toUpperCase().slice(0, 4),
    };
  }
  if (['txt', 'md', 'json', 'ts', 'tsx', 'js', 'jsx', 'py', 'html', 'css', 'sql', 'xml', 'yml', 'yaml'].includes(ext) || mime.startsWith('text/')) {
    return {
      label: 'TXT',
      bodyColor: '#F59E0B',
      topColor: '#FBBF24',
      bottomColor: '#D97706',
      edgeColor: '#92400E',
      foldColor: '#FDE68A',
      pillColor: '#78350F',
      badgeText: (ext || 'TXT').toUpperCase().slice(0, 4),
    };
  }
  if (['fig', 'sketch', 'psd', 'ai', 'eps', 'xd'].includes(ext)) {
    return {
      label: 'DES',
      bodyColor: '#FB7185',
      topColor: '#FDA4AF',
      bottomColor: '#F97316',
      edgeColor: '#9A3412',
      foldColor: '#FED7AA',
      pillColor: '#7C2D12',
      badgeText: ext.toUpperCase().slice(0, 4),
    };
  }

  return {
    label: 'FILE',
    bodyColor: '#64748B',
    topColor: '#94A3B8',
    bottomColor: '#475569',
    edgeColor: '#1E293B',
    foldColor: '#CBD5E1',
    pillColor: '#0F172A',
    badgeText: (ext || 'FILE').toUpperCase().slice(0, 4),
  };
}

/**
 * Icône de fichier 3D glossy StudyCloud :
 * Relief extrudé (tranche 3D), ombre au sol, reflet vitré supérieur, coin plié 3D et pilule couleur brillante.
 */
export const DriveProFileIcon: React.FC<{
  extension?: string;
  mimeType?: string;
  size?: number;
  className?: string;
}> = ({ extension, mimeType, size = 48, className = '' }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const spec = getFileTypeVisual(extension, mimeType);
  const w = Math.round(size * 0.88);
  const bodyGradId = `dp3d-body-${uid}`;
  const glossGradId = `dp3d-gloss-${uid}`;
  const foldGradId = `dp3d-fold-${uid}`;

  return (
    <svg
      width={w}
      height={size}
      viewBox="0 0 48 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bodyGradId} x1="6" y1="3" x2="42" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={spec.topColor} />
          <stop offset="55%" stopColor={spec.bodyColor} />
          <stop offset="100%" stopColor={spec.bottomColor} />
        </linearGradient>
        <linearGradient id={glossGradId} x1="8" y1="3" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={foldGradId} x1="30" y1="3" x2="43" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.85" />
          <stop offset="100%" stopColor={spec.foldColor} />
        </linearGradient>
      </defs>

      {/* Ombre portée 3D au sol */}
      <ellipse cx="24" cy="52.5" rx="16.5" ry="2.6" fill="#000000" fillOpacity="0.38" />

      {/* Tranche / épaisseur 3D inférieure & droite */}
      <path
        d="M9 6.5H31.5L44 19V47.5C44 49.9853 41.9853 52 39.5 52H9.5C7.01472 52 5 49.9853 5 47.5V10.5C5 8.29086 6.79086 6.5 9 6.5Z"
        fill={spec.edgeColor}
      />

      {/* Face avant 3D bombée */}
      <path
        d="M8.5 3H30L42.5 15.5V44.5C42.5 46.9853 40.4853 49 38 49H8.5C6.01472 49 4 46.9853 4 44.5V7.5C4 5.01472 6.01472 3 8.5 3Z"
        fill={`url(#${bodyGradId})`}
      />

      {/* Reflet spéculaire vitré 3D en haut à gauche */}
      <path
        d="M8.5 3.6H29.5L41.8 15.8V21C31 17 17 19 4.6 25V7.5C4.6 5.34609 6.34609 3.6 8.5 3.6Z"
        fill={`url(#${glossGradId})`}
      />

      {/* Liséré lumineux supérieur */}
      <path
        d="M8.5 3.5H29.6"
        stroke="#FFFFFF"
        strokeOpacity="0.55"
        strokeWidth="1"
        strokeLinecap="round"
      />

      {/* Ombre projetée sous le coin plié */}
      <path d="M30 15.5L42.5 15.5L42.5 21L30 15.5Z" fill="#000000" fillOpacity="0.22" />

      {/* Coin plié en relief 3D */}
      <path
        d="M30 3L42.5 15.5H33.5C31.567 15.5 30 13.933 30 12V3Z"
        fill={`url(#${foldGradId})`}
      />

      {/* Mini lignes décoratives subtiles en haut du document */}
      <rect x="9.5" y="13.5" width="13" height="2" rx="1" fill="#FFFFFF" fillOpacity="0.38" />
      <rect x="9.5" y="18" width="17" height="2" rx="1" fill="#FFFFFF" fillOpacity="0.24" />

      {/* Pilule 3D contrastée portant l'extension (DOC / XLS / PDF / ...) */}
      <rect
        x="7.5"
        y="26.5"
        width="31.5"
        height="15.5"
        rx="5"
        fill={spec.pillColor}
        fillOpacity="0.62"
        stroke="#FFFFFF"
        strokeOpacity="0.22"
        strokeWidth="0.8"
      />
      <text
        x="23.25"
        y="37.4"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="Inter, system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize={spec.badgeText.length >= 4 ? '8.8' : '10.6'}
        letterSpacing="0.04em"
      >
        {spec.badgeText}
      </text>
    </svg>
  );
};
