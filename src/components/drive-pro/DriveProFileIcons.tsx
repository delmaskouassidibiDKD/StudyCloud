import React, { useId } from 'react';

function shadeHex(hex: string, amount: number): string {
  try {
    let clean = hex.replace('#', '').trim();
    if (clean.length === 3) clean = clean.split('').map((c) => c + c).join('');
    if (clean.length !== 6) return hex;
    const r = Math.min(255, Math.max(0, parseInt(clean.slice(0, 2), 16) + amount));
    const g = Math.min(255, Math.max(0, parseInt(clean.slice(2, 4), 16) + amount));
    const b = Math.min(255, Math.max(0, parseInt(clean.slice(4, 6), 16) + amount));
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  } catch {
    return hex;
  }
}

/**
 * Vrai dossier 3D satiné dans le style Espace Cloud :
 * Dos avec onglet, feuille papier discrète à l'intérieur, rabat avant en relief 3D,
 * biseau lumineux supérieur, ombre de tranche inférieure et drop-shadow réaliste.
 */
export const DriveProFolderIcon: React.FC<{
  size?: number;
  color?: string;
  className?: string;
}> = ({ size = 48, color = '#F4B94F', className = '' }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const isDefaultGold = color.toUpperCase() === '#F4B94F';
  const backTop = isDefaultGold ? '#DC9F34' : shadeHex(color, -18);
  const backBottom = isDefaultGold ? '#B87D1C' : shadeHex(color, -42);
  const frontTop = isDefaultGold ? '#FAD075' : shadeHex(color, 18);
  const frontMid = color;
  const frontBottom = isDefaultGold ? '#DA9B2E' : shadeHex(color, -26);
  const edgeBottom = isDefaultGold ? '#A97217' : shadeHex(color, -52);
  const showPaper = size >= 30;

  return (
    <svg
      width={size}
      height={Math.round(size * 0.86)}
      viewBox="0 0 60 52"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{
        filter: size >= 30 ? 'drop-shadow(0 6px 10px rgba(0,0,0,0.34))' : 'drop-shadow(0 2px 3px rgba(0,0,0,0.28))',
      }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`fback-${uid}`} x1="4" y1="4" x2="56" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={backTop} />
          <stop offset="100%" stopColor={backBottom} />
        </linearGradient>
        <linearGradient id={`ffront-${uid}`} x1="30" y1="13" x2="30" y2="47" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={frontTop} />
          <stop offset="48%" stopColor={frontMid} />
          <stop offset="100%" stopColor={frontBottom} />
        </linearGradient>
        <linearGradient id={`fsheen-${uid}`} x1="4" y1="13" x2="52" y2="47" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.14" />
        </linearGradient>
      </defs>

      {/* Dos du dossier avec onglet supérieur gauche */}
      <path
        d="M4 9.5C4 6.73858 6.23858 4.5 9 4.5H21.2C22.65 4.5 24.02 5.14 24.95 6.25L27.8 9.65C28.4 10.37 29.29 10.78 30.22 10.78H51C53.7614 10.78 56 13.0186 56 15.78V42.5C56 45.2614 53.7614 47.5 51 47.5H9C6.23858 47.5 4 45.2614 4 42.5V9.5Z"
        fill={`url(#fback-${uid})`}
      />
      {/* Biseau fin sur l'onglet arrière */}
      <path
        d="M8.5 5.2H21.1C22.3 5.2 23.4 5.75 24.2 6.65L27.1 10.1"
        stroke="#FFFFFF"
        strokeOpacity="0.35"
        strokeWidth="1"
        strokeLinecap="round"
      />

      {/* Feuille de papier blanche qui dépasse légèrement entre le dos et le rabat */}
      {showPaper && (
        <g>
          <rect x="9.5" y="10.2" width="41" height="14" rx="2.2" fill="#F8FAFC" />
          <rect x="9.5" y="10.2" width="41" height="14" rx="2.2" stroke="#CBD5E1" strokeOpacity="0.55" strokeWidth="0.6" />
          <rect x="14" y="13" width="18" height="1.5" rx="0.75" fill="#94A3B8" fillOpacity="0.55" />
        </g>
      )}

      {/* Tranche / épaisseur 3D inférieure */}
      <path
        d="M4 20C4 17.2386 6.23858 15 9 15H51C53.7614 15 56 17.2386 56 20V43.5C56 46.2614 53.7614 48.5 51 48.5H9C6.23858 48.5 4 46.2614 4 43.5V20Z"
        fill={edgeBottom}
      />

      {/* Rabat avant 3D bombé */}
      <path
        d="M3.5 18.2C3.5 15.6043 5.60426 13.5 8.2 13.5H51.8C54.3957 13.5 56.5 15.6043 56.5 18.2L55.6 42.6C55.5 45.08 53.46 47 50.98 47H9.02C6.54 47 4.5 45.08 4.4 42.6L3.5 18.2Z"
        fill={`url(#ffront-${uid})`}
      />

      {/* Reflet satiné 3D */}
      <path
        d="M3.5 18.2C3.5 15.6043 5.60426 13.5 8.2 13.5H51.8C54.3957 13.5 56.5 15.6043 56.5 18.2L55.6 42.6C55.5 45.08 53.46 47 50.98 47H9.02C6.54 47 4.5 45.08 4.4 42.6L3.5 18.2Z"
        fill={`url(#fsheen-${uid})`}
      />

      {/* Liseré lumineux de biseau supérieur */}
      <path
        d="M7.5 14.4H52.5"
        stroke="#FFFFFF"
        strokeOpacity="0.6"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* Ombre fine de biseau inférieur */}
      <path
        d="M8.5 46.1H51.5"
        stroke="#000000"
        strokeOpacity="0.22"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  );
};

/**
 * Vrai mini-dossier 3D coloré pour la barre latérale (Fichiers, Images, Documents, Projets, Design, Autres)
 */
export const DriveProMiniFolderIcon: React.FC<{ color: string; size?: number }> = ({
  color,
  size = 16,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const backColor = shadeHex(color, -28);
  const topColor = shadeHex(color, 18);
  const bottomColor = shadeHex(color, -20);

  return (
    <svg
      width={size}
      height={Math.round(size * 0.86)}
      viewBox="0 0 20 17"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.3))' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`mf-${uid}`} x1="10" y1="4.5" x2="10" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={topColor} />
          <stop offset="55%" stopColor={color} />
          <stop offset="100%" stopColor={bottomColor} />
        </linearGradient>
      </defs>
      {/* Dos avec onglet */}
      <path
        d="M1.2 3C1.2 2.00589 2.00589 1.2 3 1.2H7.4C7.9 1.2 8.37 1.42 8.7 1.8L9.75 3C9.97 3.25 10.29 3.4 10.62 3.4H17C17.9941 3.4 18.8 4.20589 18.8 5.2V14C18.8 14.9941 17.9941 15.8 17 15.8H3C2.00589 15.8 1.2 14.9941 1.2 14V3Z"
        fill={backColor}
      />
      {/* Rabat avant 3D */}
      <path
        d="M1.2 6.2C1.2 5.20589 2.00589 4.4 3 4.4H17C17.9941 4.4 18.8 5.20589 18.8 6.2V14C18.8 14.9941 17.9941 15.8 17 15.8H3C2.00589 15.8 1.2 14.9941 1.2 14V6.2Z"
        fill={`url(#mf-${uid})`}
      />
      {/* Biseau lumineux supérieur */}
      <path d="M2.6 5.05H17.4" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="0.75" strokeLinecap="round" />
    </svg>
  );
};

export interface FileTypeVisualSpec {
  label: string;
  bodyColor: string;
  topColor: string;
  bottomColor: string;
  edgeColor: string;
  foldTopColor: string;
  foldColor: string;
  badgeText: string;
}

export function getFileTypeVisual(extension?: string, mimeType?: string): FileTypeVisualSpec {
  const ext = String(extension || '').toLowerCase().replace(/^\./, '');
  const mime = String(mimeType || '').toLowerCase();

  if (ext === 'pdf' || mime === 'application/pdf') {
    return {
      label: 'PDF',
      bodyColor: '#E85E55',
      topColor: '#F4766E',
      bottomColor: '#CE433A',
      edgeColor: '#9E2B24',
      foldTopColor: '#FAB2AD',
      foldColor: '#C9473F',
      badgeText: 'PDF',
    };
  }
  if (ext === 'doc' || ext === 'docx' || ext === 'odt' || ext === 'rtf' || mime.includes('word')) {
    return {
      label: 'DOC',
      bodyColor: '#29B8D7',
      topColor: '#4BCEEB',
      bottomColor: '#1997B5',
      edgeColor: '#106E85',
      foldTopColor: '#9BE4F5',
      foldColor: '#1E9AB6',
      badgeText: 'DOC',
    };
  }
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv' || ext === 'ods' || mime.includes('excel') || mime.includes('spreadsheet')) {
    return {
      label: 'XLS',
      bodyColor: '#18C76A',
      topColor: '#36DF84',
      bottomColor: '#10A253',
      edgeColor: '#0A743B',
      foldTopColor: '#8CEEB8',
      foldColor: '#12A456',
      badgeText: ext === 'csv' ? 'CSV' : 'XLS',
    };
  }
  if (ext === 'ppt' || ext === 'pptx' || ext === 'odp' || mime.includes('presentation') || mime.includes('powerpoint')) {
    return {
      label: 'PPT',
      bodyColor: '#F28C38',
      topColor: '#FCA559',
      bottomColor: '#D46E1D',
      edgeColor: '#9B4B0D',
      foldTopColor: '#FDD0A6',
      foldColor: '#D47221',
      badgeText: 'PPT',
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'avif', 'bmp', 'heic'].includes(ext) || mime.startsWith('image/')) {
    return {
      label: 'IMG',
      bodyColor: '#E14972',
      topColor: '#F1688D',
      bottomColor: '#BE3157',
      edgeColor: '#8D1E3C',
      foldTopColor: '#F9ADC2',
      foldColor: '#BE3459',
      badgeText: (ext || 'IMG').toUpperCase().slice(0, 4),
    };
  }
  if (['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v'].includes(ext) || mime.startsWith('video/')) {
    return {
      label: 'VID',
      bodyColor: '#5B7CFA',
      topColor: '#7B97FF',
      bottomColor: '#3E5FD9',
      edgeColor: '#2A42A3',
      foldTopColor: '#B5C5FF',
      foldColor: '#4161DA',
      badgeText: (ext || 'VID').toUpperCase().slice(0, 4),
    };
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) || mime.startsWith('audio/')) {
    return {
      label: 'AUD',
      bodyColor: '#14B8A6',
      topColor: '#2FD3C1',
      bottomColor: '#0D9485',
      edgeColor: '#08695E',
      foldTopColor: '#8AEBE0',
      foldColor: '#0E9485',
      badgeText: (ext || 'AUD').toUpperCase().slice(0, 4),
    };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext) || mime.includes('zip')) {
    return {
      label: 'ZIP',
      bodyColor: '#8B74E8',
      topColor: '#A693F5',
      bottomColor: '#6B54CC',
      edgeColor: '#4A369B',
      foldTopColor: '#CFC5FA',
      foldColor: '#6F58CC',
      badgeText: (ext || 'ZIP').toUpperCase().slice(0, 4),
    };
  }
  if (['txt', 'md', 'json', 'ts', 'tsx', 'js', 'jsx', 'py', 'html', 'css', 'sql', 'xml', 'yml', 'yaml'].includes(ext) || mime.startsWith('text/')) {
    return {
      label: 'TXT',
      bodyColor: '#3B82F6',
      topColor: '#609BFF',
      bottomColor: '#2563EB',
      edgeColor: '#1A44A8',
      foldTopColor: '#A6C8FF',
      foldColor: '#2563EB',
      badgeText: (ext || 'TXT').toUpperCase().slice(0, 4),
    };
  }
  if (['fig', 'sketch', 'psd', 'ai', 'eps', 'xd'].includes(ext)) {
    return {
      label: 'DES',
      bodyColor: '#E86A4A',
      topColor: '#F58569',
      bottomColor: '#C54E30',
      edgeColor: '#8F331B',
      foldTopColor: '#FABBA9',
      foldColor: '#C85235',
      badgeText: ext.toUpperCase().slice(0, 4),
    };
  }

  return {
    label: 'FILE',
    bodyColor: '#5B7083',
    topColor: '#768B9E',
    bottomColor: '#445768',
    edgeColor: '#2C3A47',
    foldTopColor: '#AEBFCE',
    foldColor: '#465869',
    badgeText: (ext || 'FILE').toUpperCase().slice(0, 4),
  };
}

/**
 * Vraie icône de document 3D satinée aux couleurs authentiques (DOC cyan, XLS vert, PDF rouge-corail...) :
 * Tranche d'épaisseur 3D, dégradé satiné, biseau supérieur lumineux, coin plié 3D avec ombre portée,
 * drop-shadow propre et libellé blanc net.
 */
export const DriveProFileIcon: React.FC<{
  extension?: string;
  mimeType?: string;
  size?: number;
  className?: string;
}> = ({ extension, mimeType, size = 48, className = '' }) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const spec = getFileTypeVisual(extension, mimeType);
  const w = Math.round(size * 0.84);

  return (
    <svg
      width={w}
      height={size}
      viewBox="0 0 46 55"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{
        filter: size >= 30 ? 'drop-shadow(0 6px 10px rgba(0,0,0,0.34))' : 'drop-shadow(0 2px 3px rgba(0,0,0,0.28))',
      }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`doc-body-${uid}`} x1="4" y1="2" x2="41" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={spec.topColor} />
          <stop offset="52%" stopColor={spec.bodyColor} />
          <stop offset="100%" stopColor={spec.bottomColor} />
        </linearGradient>
        <linearGradient id={`doc-sheen-${uid}`} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.03" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.14" />
        </linearGradient>
        <linearGradient id={`doc-fold-${uid}`} x1="29" y1="2" x2="41" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={spec.foldTopColor} />
          <stop offset="100%" stopColor={spec.foldColor} />
        </linearGradient>
      </defs>

      {/* Épaisseur / tranche 3D subtile inférieure & droite */}
      <path
        d="M7 4.5H30.5L43 17V49.2C43 51.0225 41.5225 52.5 39.7 52.5H7.3C5.47746 52.5 4 51.0225 4 49.2V7.8C4 5.97746 5.47746 4.5 7.3 4.5Z"
        fill={spec.edgeColor}
      />

      {/* Face avant 3D du document */}
      <path
        d="M6.3 2H29L41.5 14.5V46.7C41.5 48.5225 40.0225 50 38.2 50H6.3C4.47746 50 3 48.5225 3 46.7V5.3C3 3.47746 4.47746 2 6.3 2Z"
        fill={`url(#doc-body-${uid})`}
      />

      {/* Reflet satiné 3D */}
      <path
        d="M6.3 2H29L41.5 14.5V46.7C41.5 48.5225 40.0225 50 38.2 50H6.3C4.47746 50 3 48.5225 3 46.7V5.3C3 3.47746 4.47746 2 6.3 2Z"
        fill={`url(#doc-sheen-${uid})`}
      />

      {/* Biseau lumineux supérieur */}
      <path
        d="M6.5 2.75H28.6"
        stroke="#FFFFFF"
        strokeOpacity="0.55"
        strokeWidth="1"
        strokeLinecap="round"
      />

      {/* Ombre douce projetée sous le coin plié */}
      <path d="M29 14.5L41.5 14.5L41.5 19.2L29 14.5Z" fill="#000000" fillOpacity="0.2" />

      {/* Coin plié en relief 3D */}
      <path
        d="M29 2L41.5 14.5H32.2C30.4327 14.5 29 13.0673 29 11.3V2Z"
        fill={`url(#doc-fold-${uid})`}
      />

      {/* Libellé blanc centré net et professionnel (DOC / XLS / PDF / ...) */}
      <text
        x="22.2"
        y="35.2"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="Inter, system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize={spec.badgeText.length >= 4 ? '9.8' : '11.8'}
        letterSpacing="0.03em"
        style={{ textShadow: '0 1px 2px rgba(0,0,0,0.25)' }}
      >
        {spec.badgeText}
      </text>
    </svg>
  );
};
