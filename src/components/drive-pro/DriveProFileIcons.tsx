import React from 'react';

/**
 * Icône vectorielle fidèle à la capture de référence :
 * Dossier jaune doré #F4B94F avec onglet supérieur net et léger dégradé de profondeur.
 */
export const DriveProFolderIcon: React.FC<{
  size?: number;
  color?: string;
  className?: string;
}> = ({ size = 48, color = '#F4B94F', className = '' }) => {
  const isDefaultGold = color.toUpperCase() === '#F4B94F';
  const backColor = isDefaultGold ? '#D99E37' : color;
  const frontColor = color;

  return (
    <svg
      width={size}
      height={Math.round(size * 0.84)}
      viewBox="0 0 56 46"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Onglet arrière du dossier */}
      <path
        d="M3 8.5C3 6.01472 5.01472 4 7.5 4H19.4C20.72 4 21.97 4.58 22.82 5.59L25.6 8.9C26.15 9.55 26.96 9.93 27.82 9.93H48.5C50.9853 9.93 53 11.9447 53 14.43V38.5C53 40.9853 50.9853 43 48.5 43H7.5C5.01472 43 3 40.9853 3 38.5V8.5Z"
        fill={backColor}
      />
      {/* Feuille / rabat avant du dossier */}
      <path
        d="M3 15.5C3 13.0147 5.01472 11 7.5 11H48.5C50.9853 11 53 13.0147 53 15.5V38.5C53 40.9853 50.9853 43 48.5 43H7.5C5.01472 43 3 40.9853 3 38.5V15.5Z"
        fill={frontColor}
      />
      {/* Ligne subtile de séparation supérieure */}
      <path
        d="M7.5 11.75H48.5C50.5711 11.75 52.25 13.4289 52.25 15.5V16.2H3.75V15.5C3.75 13.4289 5.42893 11.75 7.5 11.75Z"
        fill="#FFFFFF"
        fillOpacity="0.18"
      />
    </svg>
  );
};

/**
 * Mini-icône de dossier colorée pour la barre latérale (catégories Files, Images, Documents, Projects, Design, Other)
 */
export const DriveProMiniFolderIcon: React.FC<{ color: string; size?: number }> = ({
  color,
  size = 15,
}) => (
  <svg
    width={size}
    height={Math.round(size * 0.85)}
    viewBox="0 0 18 15"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M1 2.5C1 1.67 1.67 1 2.5 1H6.6C7.05 1 7.47 1.2 7.76 1.54L8.7 2.65C8.89 2.87 9.17 3 9.46 3H15.5C16.33 3 17 3.67 17 4.5V12.5C17 13.33 16.33 14 15.5 14H2.5C1.67 14 1 13.33 1 12.5V2.5Z"
      fill={color}
    />
  </svg>
);

export interface FileTypeVisualSpec {
  label: string;
  bodyColor: string;
  foldColor: string;
  badgeText: string;
}

export function getFileTypeVisual(extension?: string, mimeType?: string): FileTypeVisualSpec {
  const ext = String(extension || '').toLowerCase().replace(/^\./, '');
  const mime = String(mimeType || '').toLowerCase();

  if (ext === 'pdf' || mime === 'application/pdf') {
    return { label: 'PDF', bodyColor: '#E85E55', foldColor: '#C9473F', badgeText: 'PDF' };
  }
  if (ext === 'doc' || ext === 'docx' || ext === 'odt' || ext === 'rtf' || mime.includes('word')) {
    return { label: 'DOC', bodyColor: '#29B8D7', foldColor: '#1E9AB6', badgeText: 'DOC' };
  }
  if (ext === 'xls' || ext === 'xlsx' || ext === 'csv' || ext === 'ods' || mime.includes('excel') || mime.includes('spreadsheet')) {
    return { label: 'XLS', bodyColor: '#18C76A', foldColor: '#12A456', badgeText: ext === 'csv' ? 'CSV' : 'XLS' };
  }
  if (ext === 'ppt' || ext === 'pptx' || ext === 'odp' || mime.includes('presentation') || mime.includes('powerpoint')) {
    return { label: 'PPT', bodyColor: '#F28C38', foldColor: '#D47221', badgeText: 'PPT' };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'avif', 'bmp', 'heic'].includes(ext) || mime.startsWith('image/')) {
    return { label: 'IMG', bodyColor: '#E14972', foldColor: '#BE3459', badgeText: (ext || 'IMG').toUpperCase().slice(0, 4) };
  }
  if (['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v'].includes(ext) || mime.startsWith('video/')) {
    return { label: 'VID', bodyColor: '#5B7CFA', foldColor: '#4161DA', badgeText: (ext || 'VID').toUpperCase().slice(0, 4) };
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) || mime.startsWith('audio/')) {
    return { label: 'AUD', bodyColor: '#14B8A6', foldColor: '#0E9485', badgeText: (ext || 'AUD').toUpperCase().slice(0, 4) };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext) || mime.includes('zip')) {
    return { label: 'ZIP', bodyColor: '#8B74E8', foldColor: '#6F58CC', badgeText: (ext || 'ZIP').toUpperCase().slice(0, 4) };
  }
  if (['txt', 'md', 'json', 'ts', 'tsx', 'js', 'jsx', 'py', 'html', 'css', 'sql', 'xml', 'yml', 'yaml'].includes(ext) || mime.startsWith('text/')) {
    return { label: 'TXT', bodyColor: '#3B82F6', foldColor: '#2563EB', badgeText: (ext || 'TXT').toUpperCase().slice(0, 4) };
  }
  if (['fig', 'sketch', 'psd', 'ai', 'eps', 'xd'].includes(ext)) {
    return { label: 'DES', bodyColor: '#E86A4A', foldColor: '#C85235', badgeText: ext.toUpperCase().slice(0, 4) };
  }

  return {
    label: 'FILE',
    bodyColor: '#5B7083',
    foldColor: '#465869',
    badgeText: (ext || 'FILE').toUpperCase().slice(0, 4),
  };
}

/**
 * Icône de fichier à coin plié fidèle à la capture :
 * DOC cyan #29B8D7, XLS vert #18C76A, PDF corail/rouge #E85E55, etc.
 */
export const DriveProFileIcon: React.FC<{
  extension?: string;
  mimeType?: string;
  size?: number;
  className?: string;
}> = ({ extension, mimeType, size = 48, className = '' }) => {
  const spec = getFileTypeVisual(extension, mimeType);
  const w = Math.round(size * 0.82);

  return (
    <svg
      width={w}
      height={size}
      viewBox="0 0 42 52"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Corps du document avec coin supérieur droit coupé */}
      <path
        d="M5 2H28L40 14V47C40 48.6569 38.6569 50 37 50H5C3.34315 50 2 48.6569 2 47V5C2 3.34315 3.34315 2 5 2Z"
        fill={spec.bodyColor}
      />
      {/* Coin plié en haut à droite */}
      <path
        d="M28 2L40 14H31C29.3431 14 28 12.6569 28 11V2Z"
        fill={spec.foldColor}
      />
      {/* Ombre douce sous le coin plié */}
      <path d="M28 14L40 14L40 18L28 14Z" fill="#000000" fillOpacity="0.14" />
      {/* Libellé centré gras blanc (DOC / XLS / PDF / ...) */}
      <text
        x="21"
        y="34.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="Inter, system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize={spec.badgeText.length >= 4 ? '9.5' : '11.5'}
        letterSpacing="0.03em"
      >
        {spec.badgeText}
      </text>
    </svg>
  );
};
