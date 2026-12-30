import type { CoverDesignStyle } from '../types/studio';

export interface ArtworkProps {
  styleId: CoverDesignStyle;
  accentColor: string;
  secondaryColor?: string;
  header: string;
  title: string;
  subtitle: string;
  leftLogo?: string;
  rightLogo?: string;
  badgeText?: string;
}

/* Reusable crisp vector ornaments for publication-grade covers */
function CrestEmblem({ color, gold = '#B8923A', size = 18 }: { color: string; gold?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M16 3L26 7V15C26 22 21.5 26.8 16 29C10.5 26.8 6 22 6 15V7L16 3Z" fill={color} fillOpacity="0.12" stroke={color} strokeWidth="1.8" />
      <path d="M16 7L22 9.5V15C22 19.6 19.2 22.8 16 24.4C12.8 22.8 10 19.6 10 15V9.5L16 7Z" stroke={gold} strokeWidth="1.2" />
      <circle cx="16" cy="14.5" r="2.6" fill={gold} />
      <path d="M12.5 19.5H19.5" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

function LaurelSeal({ color, gold = '#C59B38', size = 20 }: { color: string; gold?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <circle cx="18" cy="16" r="10" fill={gold} fillOpacity="0.18" stroke={gold} strokeWidth="1.6" />
      <circle cx="18" cy="16" r="6.8" stroke={color} strokeWidth="1.1" strokeDasharray="2 1.5" />
      <path d="M18 11.2L19.4 14.2L22.6 14.6L20.2 16.8L20.9 20L18 18.4L15.1 20L15.8 16.8L13.4 14.6L16.6 14.2L18 11.2Z" fill={gold} />
      <path d="M13 24.5L11 32L15.5 29.5L17.5 32.5L17.5 25.5" fill={color} fillOpacity="0.85" />
      <path d="M23 24.5L25 32L20.5 29.5L18.5 32.5L18.5 25.5" fill={color} fillOpacity="0.65" />
    </svg>
  );
}

function TheaterMasks({ color, gold = '#D4AF37', size = 24 }: { color: string; gold?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 30" fill="none" aria-hidden="true">
      <path d="M5 7C5 5.5 9.5 4 14 4C18.5 4 21 5.5 21 7V15C21 20.5 17 24.5 13 25.5C9 24.5 5 20.5 5 15V7Z" fill={color} fillOpacity="0.16" stroke={gold} strokeWidth="1.5" />
      <circle cx="10.5" cy="12" r="1.2" fill={gold} />
      <circle cx="15.5" cy="12" r="1.2" fill={gold} />
      <path d="M10 17.5C11.5 19.5 14.5 19.5 16 17.5" stroke={gold} strokeWidth="1.4" strokeLinecap="round" />
      <path d="M19 9C19 7.5 23.5 6 28 6C32.5 6 35 7.5 35 9V17C35 22.5 31 26.5 27 27.5C23 26.5 19 22.5 19 17V9Z" fill="#FFFDF8" fillOpacity="0.92" stroke={color} strokeWidth="1.5" />
      <circle cx="24.5" cy="14" r="1.2" fill={color} />
      <circle cx="29.5" cy="14" r="1.2" fill={color} />
      <path d="M24 21C25.5 19.2 28.5 19.2 30 21" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function QrMini({ color }: { color: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="7" height="7" stroke={color} strokeWidth="1.8" />
      <rect x="4.5" y="4.5" width="2" height="2" fill={color} />
      <rect x="15" y="2" width="7" height="7" stroke={color} strokeWidth="1.8" />
      <rect x="17.5" y="4.5" width="2" height="2" fill={color} />
      <rect x="2" y="15" width="7" height="7" stroke={color} strokeWidth="1.8" />
      <rect x="4.5" y="17.5" width="2" height="2" fill={color} />
      <rect x="12" y="12" width="3" height="3" fill={color} />
      <rect x="16" y="12" width="2" height="2" fill={color} />
      <rect x="20" y="12" width="2" height="5" fill={color} />
      <rect x="12" y="17" width="4" height="2" fill={color} />
      <rect x="17" y="19" width="5" height="3" fill={color} />
    </svg>
  );
}

export function TemplateArtworkPreview({
  styleId,
  accentColor,
  secondaryColor = '#C59B38',
  header,
  title,
  subtitle,
  leftLogo = 'ENTREPRISE',
  rightLogo = 'INSTITUT',
  badgeText = '2026',
}: ArtworkProps) {
  const portraitBase =
    'w-[114px] h-[156px] rounded-[3px] shadow-[0_14px_30px_rgba(0,0,0,0.72)] overflow-hidden relative select-none shrink-0';
  const landscapeBase =
    'w-[186px] h-[126px] rounded-[3px] shadow-[0_14px_30px_rgba(0,0,0,0.72)] overflow-hidden relative select-none shrink-0';

  switch (styleId) {
    // =========================================================================
    // 1. RAPPORTS & MÉMOIRES (10 TOTALLY DIFFERENT GRAPHIC COVER DESIGNS)
    // =========================================================================
    case 'rapport-bts-tricolore':
      // Inspired by authentic BTS institutional cover: diagonal tricolor ribbon + crest + dual logos + framed title box
      return (
        <div className={`${portraitBase} bg-white text-slate-900 p-[5px] flex flex-col`}>
          <div className="flex-1 border-[1.3px] border-slate-700 p-[2px] flex flex-col relative overflow-hidden">
            {/* Top-left Diagonal Tricolor Ribbon */}
            <svg className="absolute -top-[1px] -left-[1px] w-11 h-11 pointer-events-none" viewBox="0 0 44 44">
              <polygon points="0,0 44,0 0,44" fill="#15803D" />
              <polygon points="0,0 32,0 0,32" fill="#FFFFFF" />
              <polygon points="0,0 22,0 0,22" fill="#EA580C" />
            </svg>
            <div className="flex-1 border border-slate-400 px-2 py-1.5 flex flex-col justify-between relative z-10">
              <div className="flex flex-col items-center text-center pt-0.5 space-y-0.5">
                <span className="text-[3.8px] font-bold uppercase tracking-[0.12em] text-slate-600">
                  {header}
                </span>
                <CrestEmblem color={accentColor} gold="#EA580C" size={16} />
              </div>

              {/* Dual Side-by-Side Logos */}
              <div className="grid grid-cols-2 gap-1 items-center py-0.5">
                <div className="border border-slate-200 bg-slate-50 rounded-[1.5px] px-1 py-0.5 text-center">
                  <span style={{ color: accentColor }} className="text-[4.2px] font-extrabold tracking-tight block truncate">
                    {leftLogo}
                  </span>
                </div>
                <div className="border border-slate-200 bg-orange-50/70 rounded-[1.5px] px-1 py-0.5 text-center">
                  <span className="text-[4.2px] font-extrabold text-orange-700 tracking-tight block truncate">
                    {rightLogo}
                  </span>
                </div>
              </div>

              {/* Framed Central Theme Box */}
              <div
                style={{ borderColor: accentColor }}
                className="border-[1.2px] bg-slate-50/80 px-1.5 py-1.5 text-center space-y-0.5"
              >
                <p style={{ color: accentColor }} className="text-[5.5px] font-extrabold leading-[1.18] line-clamp-2 uppercase">
                  {title}
                </p>
                <p className="text-[4px] text-slate-600 line-clamp-2 leading-tight">{subtitle}</p>
              </div>

              {/* Bottom Candidate & Jury Strip */}
              <div className="border-t border-slate-300 pt-1 flex items-center justify-between text-[3.8px] text-slate-500">
                <span className="font-semibold text-slate-700">Soutenance</span>
                <span className="font-mono">{badgeText}</span>
              </div>
            </div>
          </div>
        </div>
      );

    case 'rapport-memoire-academique':
      // Classic Sorbonne / University vertical symmetry with top seal & horizontal classic rules
      return (
        <div className={`${portraitBase} bg-[#FCFBF7] text-slate-900 p-2 flex flex-col`}>
          <div style={{ borderColor: accentColor }} className="flex-1 border-[1.2px] px-2.5 py-2 flex flex-col items-center justify-between text-center">
            <div className="space-y-1 flex flex-col items-center">
              <span className="text-[4px] font-serif uppercase tracking-[0.18em] text-slate-500">
                {header}
              </span>
              <CrestEmblem color={accentColor} gold={secondaryColor} size={18} />
              <span className="text-[4.2px] font-semibold text-slate-700 uppercase tracking-wider">
                {leftLogo}
              </span>
            </div>

            <div className="w-full py-1.5 border-y border-slate-300 space-y-1">
              <p className="text-[4px] uppercase tracking-[0.16em] text-slate-400">MÉMOIRE DE FIN D’ÉTUDES</p>
              <p style={{ color: accentColor }} className="text-[6.6px] font-serif font-bold leading-[1.18] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.2px] italic text-slate-500 line-clamp-1">{subtitle}</p>
            </div>

            <div className="w-full grid grid-cols-2 gap-1 text-[3.8px] text-slate-500 pt-0.5">
              <div className="text-left">
                <span className="block font-bold text-slate-700">Présenté par</span>
                <span>Candidat Master</span>
              </div>
              <div className="text-right">
                <span className="block font-bold text-slate-700">Directeur</span>
                <span>Pr. Encadrant</span>
              </div>
            </div>
          </div>
        </div>
      );

    case 'rapport-split-vertical':
      // Bold asymmetric 36% colored left sidebar with giant vertical year & engineering dots
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex`}>
          <div
            style={{ backgroundColor: accentColor }}
            className="w-[40px] h-full p-1.5 flex flex-col justify-between text-white relative overflow-hidden shrink-0"
          >
            <svg className="absolute inset-0 w-full h-full opacity-15" viewBox="0 0 40 156">
              <pattern id="gridSplit" width="8" height="8" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="0.8" fill="white" />
              </pattern>
              <rect width="40" height="156" fill="url(#gridSplit)" />
            </svg>
            <div className="relative z-10 w-5 h-5 rounded-sm bg-white/15 border border-white/40 flex items-center justify-center text-[5px] font-bold">
              ING
            </div>
            <div className="relative z-10 -rotate-90 origin-center whitespace-nowrap text-[10px] font-black tracking-[0.2em] text-white/30">
              {badgeText}
            </div>
            <div style={{ backgroundColor: secondaryColor }} className="relative z-10 h-1 w-full rounded-full" />
          </div>

          <div className="flex-1 p-2.5 flex flex-col justify-between">
            <div className="space-y-1">
              <span style={{ color: accentColor }} className="text-[4.2px] font-bold uppercase tracking-[0.14em] block truncate">
                {header}
              </span>
              <div style={{ backgroundColor: accentColor }} className="w-6 h-[1.5px]" />
            </div>

            <div className="space-y-1.5">
              <p className="text-[7px] font-extrabold text-slate-900 leading-[1.15] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.4px] text-slate-500 leading-tight line-clamp-3">{subtitle}</p>
            </div>

            <div className="space-y-1 pt-2 border-t border-slate-200">
              <div className="flex items-center gap-1">
                <span style={{ backgroundColor: secondaryColor }} className="w-1.5 h-1.5 rounded-full" />
                <span className="text-[4px] font-semibold text-slate-700 truncate">{leftLogo}</span>
              </div>
              <span className="text-[3.8px] font-mono text-slate-400 block">ÉDITION TECHNIQUE</span>
            </div>
          </div>
        </div>
      );

    case 'rapport-geometrique-diagonale':
      // Bold diagonal clipped polygon top header with layered translucent triangles
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col`}>
          <div className="h-[68px] relative shrink-0 overflow-hidden">
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 114 68" preserveAspectRatio="none">
              <polygon points="0,0 114,0 114,46 0,66" fill={accentColor} />
              <polygon points="62,0 114,0 114,46 84,52" fill={secondaryColor} fillOpacity="0.88" />
              <polygon points="0,52 114,34 114,48 0,66" fill="#FFFFFF" fillOpacity="0.14" />
            </svg>
            <div className="relative z-10 p-2.5 flex items-start justify-between">
              <span className="px-1.5 py-0.5 rounded-[2px] bg-white/15 border border-white/25 text-[4.2px] font-bold uppercase tracking-wider text-white">
                {badgeText}
              </span>
              <div className="w-5 h-5 rounded-full bg-white/20 border border-white/50 flex items-center justify-center">
                <div className="w-2 h-2 rounded-full bg-white" />
              </div>
            </div>
          </div>

          <div className="flex-1 px-2.5 pb-2.5 flex flex-col justify-between -mt-1">
            <div className="space-y-1">
              <span className="text-[4.2px] font-bold uppercase tracking-wider text-slate-400 block truncate">
                {header}
              </span>
              <p style={{ color: accentColor }} className="text-[7px] font-extrabold leading-[1.15] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.4px] text-slate-500 leading-tight line-clamp-2">{subtitle}</p>
            </div>

            <div className="grid grid-cols-3 gap-1 pt-1">
              <div className="rounded-[2px] bg-slate-100 p-1 text-center">
                <div style={{ backgroundColor: accentColor }} className="h-[2px] w-4 mx-auto mb-0.5" />
                <span className="text-[3.6px] font-bold text-slate-600">AUDIT</span>
              </div>
              <div className="rounded-[2px] bg-slate-100 p-1 text-center">
                <div style={{ backgroundColor: secondaryColor }} className="h-[2px] w-4 mx-auto mb-0.5" />
                <span className="text-[3.6px] font-bold text-slate-600">RISQUES</span>
              </div>
              <div className="rounded-[2px] bg-slate-100 p-1 text-center">
                <div className="h-[2px] w-4 mx-auto mb-0.5 bg-emerald-600" />
                <span className="text-[3.6px] font-bold text-slate-600">PLAN</span>
              </div>
            </div>
          </div>
        </div>
      );

    case 'rapport-dark-executif':
      // Full dark prestige boardroom cover with fine gold border & radial architectural arcs
      return (
        <div
          style={{ background: `linear-gradient(155deg, ${accentColor} 0%, #090D16 100%)` }}
          className={`${portraitBase} text-white p-2 flex flex-col`}
        >
          <svg className="absolute -top-6 -right-6 w-24 h-24 opacity-20 pointer-events-none" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="44" stroke={secondaryColor} strokeWidth="1" fill="none" />
            <circle cx="50" cy="50" r="32" stroke={secondaryColor} strokeWidth="1" fill="none" />
            <circle cx="50" cy="50" r="20" stroke={secondaryColor} strokeWidth="1" fill="none" />
          </svg>
          <div style={{ borderColor: `${secondaryColor}99` }} className="flex-1 border px-2.5 py-2.5 flex flex-col justify-between relative z-10">
            <div className="flex items-center justify-between">
              <span style={{ color: secondaryColor }} className="text-[4.2px] font-bold uppercase tracking-[0.16em]">
                {leftLogo}
              </span>
              <span className="text-[4.5px] font-mono text-white/60">{badgeText}</span>
            </div>

            <div className="space-y-1.5">
              <span className="text-[4px] uppercase tracking-[0.15em] text-white/55 block">{header}</span>
              <p className="text-[7.4px] font-serif font-bold leading-[1.15] text-white line-clamp-3">
                {title}
              </p>
              <div style={{ backgroundColor: secondaryColor }} className="w-8 h-[1.5px]" />
              <p className="text-[4.3px] text-white/70 line-clamp-2 leading-tight">{subtitle}</p>
            </div>

            <div className="grid grid-cols-3 gap-1 pt-1.5 border-t border-white/15">
              {['+24%', '98%', 'A+'].map((kpi) => (
                <div key={kpi} className="bg-white/8 rounded-[2px] py-1 text-center">
                  <span style={{ color: secondaryColor }} className="text-[5.2px] font-bold block">
                    {kpi}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );

    case 'rapport-vague-institutionnelle':
      // Organic curved multi-layer wave header & bottom wave for ONG / Mission / Health reports
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col justify-between`}>
          <svg className="w-full h-[46px] shrink-0" viewBox="0 0 114 46" preserveAspectRatio="none">
            <path d="M0,0 L114,0 L114,28 C82,46 34,14 0,36 Z" fill={accentColor} />
            <path d="M0,0 L114,0 L114,20 C76,36 40,8 0,26 Z" fill={secondaryColor} fillOpacity="0.45" />
          </svg>

          <div className="px-2.5 -mt-4 flex-1 flex flex-col justify-between pb-2 relative z-10">
            <div className="w-7 h-7 rounded-full bg-white shadow-md border border-slate-200 flex items-center justify-center">
              <CrestEmblem color={accentColor} gold={secondaryColor} size={14} />
            </div>

            <div className="space-y-1 my-auto py-1">
              <span style={{ color: accentColor }} className="text-[4.2px] font-bold uppercase tracking-wider block truncate">
                {header}
              </span>
              <p className="text-[6.8px] font-bold text-slate-900 leading-[1.18] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.3px] text-slate-500 line-clamp-2 leading-tight">{subtitle}</p>
            </div>

            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
              <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-[3.8px] font-bold text-slate-700 truncate max-w-[54px]">
                {leftLogo}
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-[3.8px] font-bold text-slate-700 truncate max-w-[44px]">
                {rightLogo}
              </span>
            </div>
          </div>

          <svg className="w-full h-[14px] shrink-0" viewBox="0 0 114 14" preserveAspectRatio="none">
            <path d="M0,14 L114,14 L114,2 C74,12 40,-2 0,8 Z" fill={accentColor} />
          </svg>
        </div>
      );

    case 'rapport-suisse-grille':
      // Swiss International Typographic Grid with giant year block & crisp architectural crosshairs
      return (
        <div className={`${portraitBase} bg-[#F8FAFC] text-slate-900 p-2 flex flex-col`}>
          <div className="flex-1 border border-slate-300 grid grid-rows-6">
            <div className="row-span-2 grid grid-cols-3 border-b border-slate-300">
              <div style={{ backgroundColor: accentColor }} className="col-span-2 p-2 flex flex-col justify-between text-white">
                <span className="text-[4px] font-bold uppercase tracking-widest opacity-80">{header}</span>
                <span className="text-[12px] font-black leading-none tracking-tighter">{badgeText}</span>
              </div>
              <div style={{ backgroundColor: secondaryColor }} className="p-1.5 flex items-end justify-end">
                <div className="w-3.5 h-3.5 rounded-full border-2 border-white" />
              </div>
            </div>

            <div className="row-span-3 p-2 flex flex-col justify-center space-y-1 border-b border-slate-300 bg-white">
              <p className="text-[7px] font-extrabold text-slate-950 leading-[1.15] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.3px] text-slate-500 line-clamp-2 leading-tight">{subtitle}</p>
            </div>

            <div className="row-span-1 grid grid-cols-2 text-[3.8px] font-mono text-slate-600 bg-slate-50">
              <div className="p-1 border-r border-slate-300 truncate flex items-center">{leftLogo}</div>
              <div className="p-1 truncate flex items-center justify-end font-bold text-slate-800">
                CONFIDENTIEL
              </div>
            </div>
          </div>
        </div>
      );

    case 'rapport-cadre-chevron':
      // Industrial Engineering / BTP blueprint corner brackets & hazard chevron strip on left edge
      return (
        <div className={`${portraitBase} bg-[#F4F6F8] text-slate-900 flex`}>
          <div
            className="w-[10px] h-full shrink-0"
            style={{
              backgroundImage: `repeating-linear-gradient(-45deg, ${accentColor}, ${accentColor} 5px, ${secondaryColor} 5px, ${secondaryColor} 10px)`,
            }}
          />
          <div className="flex-1 p-2 flex flex-col justify-between relative">
            {/* Blueprint Corner Ticks */}
            <div className="flex items-center justify-between border-b border-slate-300 pb-1">
              <span className="text-[4.2px] font-mono font-bold text-slate-700 truncate">{leftLogo}</span>
              <span style={{ backgroundColor: accentColor }} className="px-1 py-[1px] text-[3.8px] font-bold text-white rounded-[1px]">
                {badgeText}
              </span>
            </div>

            <div className="bg-white border-l-[2.5px] p-2 shadow-xs space-y-1" style={{ borderLeftColor: accentColor }}>
              <span className="text-[3.8px] font-mono uppercase tracking-wider text-slate-400 block">
                {header}
              </span>
              <p className="text-[6.5px] font-extrabold text-slate-900 leading-[1.18] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.2px] text-slate-500 line-clamp-2 leading-tight">{subtitle}</p>
            </div>

            <div className="grid grid-cols-2 gap-1 text-[3.8px]">
              <div className="bg-white border border-slate-200 p-1">
                <span className="text-slate-400 block">MAÎTRE D’ŒUVRE</span>
                <span className="font-bold text-slate-800 truncate block">{leftLogo}</span>
              </div>
              <div className="bg-white border border-slate-200 p-1">
                <span className="text-slate-400 block">CHANTIER</span>
                <span className="font-bold text-slate-800 truncate block">{rightLogo}</span>
              </div>
            </div>
          </div>
        </div>
      );

    case 'rapport-bandeau-central':
      // Stark white cover sliced right across the middle by a full-width deep horizontal title ribbon
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col justify-between`}>
          <div className="p-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1">
              <div style={{ backgroundColor: accentColor }} className="w-3 h-3 rounded-[2px]" />
              <span className="text-[4.4px] font-bold uppercase tracking-wider text-slate-700 truncate max-w-[60px]">
                {leftLogo}
              </span>
            </div>
            <span className="text-[4.2px] font-mono text-slate-400">{badgeText}</span>
          </div>

          <div style={{ backgroundColor: accentColor }} className="px-2.5 py-3.5 text-white space-y-1 relative">
            <div style={{ backgroundColor: secondaryColor }} className="absolute left-0 top-0 bottom-0 w-1.5" />
            <span className="text-[3.8px] uppercase tracking-[0.16em] text-white/75 block pl-1">
              {header}
            </span>
            <p className="text-[7px] font-bold leading-[1.16] line-clamp-3 pl-1">{title}</p>
            <p className="text-[4.2px] text-white/80 line-clamp-2 leading-tight pl-1">{subtitle}</p>
          </div>

          <div className="p-2.5 flex items-end justify-between">
            <div className="space-y-0.5">
              <div className="h-[2px] w-10 bg-slate-300" />
              <div className="h-[2px] w-7 bg-slate-200" />
            </div>
            <span className="text-[4px] font-semibold uppercase text-slate-500">{rightLogo}</span>
          </div>
        </div>
      );

    case 'rapport-scientifique-double':
      // Prestigious Academic Journal / PhD Thesis with top rule, boxed abstract & dual columns
      return (
        <div className={`${portraitBase} bg-white text-slate-900 p-2.5 flex flex-col justify-between`}>
          <div className="space-y-1">
            <div className="flex items-center justify-between border-b-[1.5px] pb-1" style={{ borderColor: accentColor }}>
              <span style={{ color: accentColor }} className="text-[4.2px] font-bold uppercase tracking-wider truncate">
                {header}
              </span>
              <span className="text-[4px] font-mono text-slate-400">{badgeText}</span>
            </div>
            <p className="text-[6.8px] font-serif font-bold text-slate-950 leading-[1.18] pt-1 line-clamp-3">
              {title}
            </p>
            <p className="text-[4.2px] italic text-slate-500 line-clamp-2">{subtitle}</p>
          </div>

          {/* Boxed Abstract Preview */}
          <div className="bg-slate-50 border border-slate-200 p-1.5 space-y-1">
            <span style={{ color: accentColor }} className="text-[3.8px] font-bold uppercase tracking-wider block">
              RÉSUMÉ / ABSTRACT
            </span>
            <div className="space-y-0.5">
              <div className="h-[2px] w-full bg-slate-300 rounded-full" />
              <div className="h-[2px] w-11/12 bg-slate-300 rounded-full" />
              <div className="h-[2px] w-5/6 bg-slate-300 rounded-full" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200 text-[3.8px] text-slate-600">
            <div className="truncate font-semibold">{leftLogo}</div>
            <div className="truncate text-right text-slate-400">{rightLogo}</div>
          </div>
        </div>
      );

    // =========================================================================
    // 2. E-BOOKS & GUIDES PDF À VENDRE (10 TOTALLY DIFFERENT BOOK COVERS)
    // =========================================================================
    case 'ebook-luxe-or':
      // Full-bleed midnight obsidian & fine Art Deco gold corner filigree
      return (
        <div className={`${portraitBase} bg-[#0D111A] text-white p-2 flex flex-col`}>
          <div style={{ borderColor: secondaryColor }} className="flex-1 border px-2 py-2.5 flex flex-col items-center justify-between text-center relative">
            {/* Art Deco Corner Squares */}
            <span style={{ backgroundColor: secondaryColor }} className="w-1.5 h-1.5 absolute -top-[1px] -left-[1px]" />
            <span style={{ backgroundColor: secondaryColor }} className="w-1.5 h-1.5 absolute -top-[1px] -right-[1px]" />
            <span style={{ backgroundColor: secondaryColor }} className="w-1.5 h-1.5 absolute -bottom-[1px] -left-[1px]" />
            <span style={{ backgroundColor: secondaryColor }} className="w-1.5 h-1.5 absolute -bottom-[1px] -right-[1px]" />

            <span style={{ color: secondaryColor }} className="text-[4px] font-bold uppercase tracking-[0.2em]">
              {badgeText}
            </span>

            <div className="space-y-1.5 flex flex-col items-center">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <polygon points="12,2 22,12 12,22 2,12" stroke={secondaryColor} strokeWidth="1.5" fill={`${secondaryColor}22`} />
                <polygon points="12,6 18,12 12,18 6,12" fill={secondaryColor} />
              </svg>
              <p className="text-[7.2px] font-serif font-bold leading-[1.16] text-white line-clamp-3">
                {title}
              </p>
              <p className="text-[4.2px] text-zinc-400 line-clamp-2 leading-tight">{subtitle}</p>
            </div>

            <div className="w-full pt-1.5 border-t border-white/15">
              <span style={{ color: secondaryColor }} className="text-[4px] font-semibold uppercase tracking-[0.14em]">
                {leftLogo}
              </span>
            </div>
          </div>
        </div>
      );

    case 'ebook-magazine-editorial':
      // Bold high-fashion / business magazine masthead + giant issue number overlapping color block
      return (
        <div className={`${portraitBase} bg-[#FAF9F6] text-slate-900 p-2 flex flex-col justify-between`}>
          <div className="border-b-[2px] border-slate-900 pb-1 flex items-baseline justify-between">
            <span className="text-[8px] font-serif font-black tracking-tight uppercase leading-none">
              {header.slice(0, 10)}
            </span>
            <span className="text-[4.2px] font-mono font-bold text-slate-500">{badgeText}</span>
          </div>

          <div className="relative my-1.5 flex-1 flex flex-col justify-center">
            <div
              style={{ backgroundColor: accentColor }}
              className="h-[58px] w-full rounded-[2px] p-2 flex flex-col justify-end relative overflow-hidden"
            >
              <span className="absolute -right-1 -top-2 text-[34px] font-black text-white/20 leading-none">
                01
              </span>
              <p className="relative z-10 text-[6.6px] font-bold text-white leading-[1.14] line-clamp-2">
                {title}
              </p>
            </div>
            <p className="text-[4.3px] text-slate-600 mt-1.5 line-clamp-2 leading-tight">
              {subtitle}
            </p>
          </div>

          <div className="pt-1 border-t border-slate-300 flex items-center justify-between text-[3.8px] font-bold uppercase text-slate-500">
            <span>GUIDE COMPLET</span>
            <span style={{ color: accentColor }}>PDF PRO</span>
          </div>
        </div>
      );

    case 'ebook-diagonale-impact':
      // High-energy 50/50 diagonal color split with floating circular badge
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col justify-between`}>
          <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 114 156" preserveAspectRatio="none">
            <polygon points="0,0 114,0 114,72 0,104" fill={accentColor} />
            <polygon points="0,104 114,72 114,82 0,114" fill={secondaryColor} />
          </svg>

          <div className="relative z-10 p-2.5 space-y-1 text-white">
            <span className="text-[4px] font-bold uppercase tracking-[0.16em] text-white/80 block">
              {header}
            </span>
            <p className="text-[7.5px] font-black leading-[1.12] line-clamp-3 uppercase">
              {title}
            </p>
          </div>

          {/* Floating Circular Badge */}
          <div
            style={{ backgroundColor: secondaryColor }}
            className="relative z-10 self-end mr-2.5 -mt-2 w-10 h-10 rounded-full border-2 border-white shadow-md flex items-center justify-center text-center p-1"
          >
            <span className="text-[4.2px] font-black text-slate-950 leading-none uppercase">
              {badgeText}
            </span>
          </div>

          <div className="relative z-10 px-2.5 pb-2.5 space-y-1">
            <p className="text-[4.4px] text-slate-600 line-clamp-2 leading-tight">{subtitle}</p>
            <span className="text-[4px] font-bold uppercase tracking-wider text-slate-400 block">
              {leftLogo}
            </span>
          </div>
        </div>
      );

    case 'ebook-botanique-cuisine':
      // Warm cream cookbook / lifestyle cover with graceful arched window & botanical leaf SVG
      return (
        <div className={`${portraitBase} bg-[#FBF4E9] text-slate-900 p-2 flex flex-col`}>
          <div className="flex-1 flex flex-col items-center justify-between text-center">
            <span style={{ color: accentColor }} className="text-[4px] font-bold uppercase tracking-[0.16em]">
              {header}
            </span>

            {/* Arched Botanical Frame */}
            <div
              style={{ borderColor: accentColor, backgroundColor: `${accentColor}12` }}
              className="w-[82px] h-[76px] rounded-t-full border-[1.3px] flex flex-col items-center justify-center p-2 space-y-1"
            >
              <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
                <path d="M16 27V8" stroke={accentColor} strokeWidth="1.4" strokeLinecap="round" />
                <path d="M16 20C10 19 7 14 9 9C14 10 16 14 16 20Z" fill={secondaryColor} fillOpacity="0.65" stroke={accentColor} strokeWidth="1" />
                <path d="M16 16C22 15 25 10 23 5C18 6 16 10 16 16Z" fill={accentColor} fillOpacity="0.35" stroke={accentColor} strokeWidth="1" />
              </svg>
              <p style={{ color: accentColor }} className="text-[6.2px] font-serif font-bold leading-[1.14] line-clamp-2">
                {title}
              </p>
            </div>

            <div className="space-y-0.5 px-1">
              <p className="text-[4.2px] italic text-slate-600 line-clamp-2 leading-tight">{subtitle}</p>
              <span className="text-[3.8px] font-semibold uppercase tracking-widest text-slate-400 block">
                {leftLogo}
              </span>
            </div>
          </div>
        </div>
      );

    case 'ebook-bauhaus-geometrique':
      // Iconic Bauhaus / Swiss geometric poster book cover
      return (
        <div className={`${portraitBase} bg-[#F5EFE2] text-slate-900 p-2.5 flex flex-col justify-between`}>
          <div className="space-y-0.5">
            <span className="text-[4px] font-bold uppercase tracking-[0.16em] text-slate-500">
              {header}
            </span>
            <p className="text-[7.2px] font-black text-slate-950 leading-[1.12] line-clamp-2 uppercase">
              {title}
            </p>
          </div>

          {/* Bold Bauhaus Geometric Art Composition */}
          <svg className="w-full h-[64px] my-1" viewBox="0 0 94 64" fill="none">
            <circle cx="28" cy="34" r="22" fill={accentColor} />
            <rect x="44" y="8" width="42" height="24" fill={secondaryColor} />
            <path d="M44 32 H86 A21 21 0 0 1 44 32 Z" fill="#111827" />
            <circle cx="65" cy="20" r="6" fill="#F5EFE2" />
            <line x1="6" y1="58" x2="88" y2="58" stroke="#111827" strokeWidth="2" />
          </svg>

          <div className="flex items-center justify-between text-[4px] font-bold uppercase">
            <span className="text-slate-600 truncate max-w-[60px]">{leftLogo}</span>
            <span style={{ color: accentColor }}>{badgeText}</span>
          </div>
        </div>
      );

    case 'ebook-colonne-dos':
      // Classic Hardcover Bound Book with textured vertical left spine & central medallion
      return (
        <div className={`${portraitBase} bg-[#FDFCF8] text-slate-900 flex`}>
          <div
            style={{ backgroundColor: accentColor }}
            className="w-[18px] h-full border-r-2 border-amber-300/70 flex flex-col items-center justify-between py-2 shrink-0"
          >
            <div className="w-2 h-[1px] bg-amber-300/80" />
            <div className="w-2 h-2 rounded-full border border-amber-300/80" />
            <div className="w-2 h-[1px] bg-amber-300/80" />
          </div>
          <div className="flex-1 p-2.5 flex flex-col items-center justify-between text-center">
            <span className="text-[4px] font-bold uppercase tracking-[0.16em] text-slate-400">
              {header}
            </span>

            <div className="space-y-1.5 flex flex-col items-center">
              <div
                style={{ borderColor: accentColor }}
                className="w-10 h-10 rounded-full border-[1.5px] flex items-center justify-center bg-emerald-50/40"
              >
                <span style={{ color: accentColor }} className="text-[7px] font-serif font-bold">
                  €/$
                </span>
              </div>
              <p style={{ color: accentColor }} className="text-[6.8px] font-serif font-bold leading-[1.16] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.2px] text-slate-500 line-clamp-2 leading-tight">{subtitle}</p>
            </div>

            <span className="text-[4px] font-semibold uppercase tracking-wider text-slate-500">
              {leftLogo}
            </span>
          </div>
        </div>
      );

    case 'ebook-tech-futur':
      // Deep slate-indigo tech playbook with glowing dot matrix & neon cyan vertical bar
      return (
        <div
          style={{ background: `linear-gradient(160deg, #0B1224 0%, ${accentColor} 100%)` }}
          className={`${portraitBase} text-white p-2.5 flex flex-col justify-between`}
        >
          <svg className="absolute inset-0 w-full h-full opacity-20 pointer-events-none" viewBox="0 0 114 156">
            <pattern id="techDots" width="10" height="10" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="0.7" fill="#38BDF8" />
            </pattern>
            <rect width="114" height="156" fill="url(#techDots)" />
            <path d="M74 20 H100 V56 H86" stroke="#38BDF8" strokeWidth="1" fill="none" />
            <circle cx="74" cy="20" r="2" fill="#38BDF8" />
          </svg>

          <div className="relative z-10 flex items-center justify-between">
            <span className="px-1.5 py-0.5 rounded-[2px] bg-cyan-400/20 border border-cyan-300/40 text-[4px] font-mono font-bold text-cyan-200">
              {badgeText}
            </span>
          </div>

          <div className="relative z-10 border-l-2 border-cyan-300 pl-2 space-y-1">
            <span className="text-[4px] font-mono uppercase tracking-wider text-cyan-300/80 block">
              {header}
            </span>
            <p className="text-[7.2px] font-bold leading-[1.16] text-white line-clamp-3">
              {title}
            </p>
            <p className="text-[4.2px] text-slate-300 line-clamp-2 leading-tight">{subtitle}</p>
          </div>

          <div className="relative z-10 flex items-center justify-between text-[4px] font-mono text-cyan-200/70">
            <span>{leftLogo}</span>
            <span>v2.0</span>
          </div>
        </div>
      );

    case 'ebook-cahier-workbook':
      // Interactive Training Workbook with spiral binder holes & checklist preview
      return (
        <div className={`${portraitBase} bg-[#FFFFFF] text-slate-900 flex`}>
          {/* Spiral Binding Strip */}
          <div className="w-[14px] h-full bg-slate-100 border-r border-slate-300 flex flex-col items-center justify-evenly py-2 shrink-0">
            {[0, 1, 2, 3, 4, 5, 6].map((n) => (
              <span key={n} className="w-2 h-2 rounded-full bg-slate-800 ring-1 ring-slate-400" />
            ))}
          </div>

          <div
            className="flex-1 p-2 flex flex-col justify-between"
            style={{
              backgroundImage: 'radial-gradient(#CBD5E1 0.6px, transparent 0.6px)',
              backgroundSize: '7px 7px',
            }}
          >
            <span style={{ backgroundColor: secondaryColor }} className="self-start px-1.5 py-0.5 rounded-[2px] text-[4px] font-black uppercase text-slate-950">
              {badgeText}
            </span>

            <div style={{ backgroundColor: accentColor }} className="rounded-[3px] p-2 text-white shadow-sm space-y-0.5">
              <span className="text-[3.8px] uppercase tracking-wider text-white/75 block">{header}</span>
              <p className="text-[6.5px] font-extrabold leading-[1.15] line-clamp-2">{title}</p>
            </div>

            <div className="bg-white border border-slate-200 rounded-[2px] p-1.5 space-y-1">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-1">
                  <span style={{ borderColor: accentColor }} className="w-2 h-2 rounded-[1px] border flex items-center justify-center text-[4px] font-bold">
                    ✓
                  </span>
                  <div className="h-[2px] flex-1 bg-slate-300 rounded-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
      );

    case 'ebook-catalogue-minimal':
      // Architectural Whitepaper Monograph with bold upper type & vector bar-chart lower right
      return (
        <div className={`${portraitBase} bg-white text-slate-900 p-2.5 flex flex-col justify-between`}>
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <span style={{ backgroundColor: accentColor }} className="w-2 h-2 rounded-full" />
              <span className="text-[4px] font-bold uppercase tracking-[0.14em] text-slate-500 truncate">
                {header}
              </span>
            </div>
            <p className="text-[7.5px] font-black text-slate-950 leading-[1.12] line-clamp-3">
              {title}
            </p>
            <div style={{ backgroundColor: accentColor }} className="w-full h-[1.5px]" />
            <p className="text-[4.3px] text-slate-500 line-clamp-2 leading-tight">{subtitle}</p>
          </div>

          <div className="flex items-end justify-between pt-2">
            <span className="text-[4px] font-semibold uppercase text-slate-400">{leftLogo}</span>
            <svg width="38" height="28" viewBox="0 0 38 28" fill="none">
              <rect x="2" y="16" width="6" height="12" fill="#CBD5E1" />
              <rect x="11" y="11" width="6" height="17" fill="#94A3B8" />
              <rect x="20" y="6" width="6" height="22" fill={secondaryColor} />
              <rect x="29" y="1" width="6" height="27" fill={accentColor} />
            </svg>
          </div>
        </div>
      );

    case 'ebook-bandeau-photo':
      // Framed panoramic landscape horizon illustration across center third
      return (
        <div className={`${portraitBase} bg-[#FAF8F5] text-slate-900 flex flex-col justify-between`}>
          <div className="p-2.5 text-center space-y-0.5">
            <span className="text-[3.8px] uppercase tracking-[0.2em] text-slate-400">{header}</span>
            <p style={{ color: accentColor }} className="text-[7px] font-serif font-bold leading-[1.15] line-clamp-2">
              {title}
            </p>
          </div>

          {/* Stylized Panoramic Horizon Artwork */}
          <svg className="w-full h-[58px] shrink-0" viewBox="0 0 114 58" preserveAspectRatio="none">
            <defs>
              <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accentColor} />
                <stop offset="100%" stopColor={secondaryColor} />
              </linearGradient>
            </defs>
            <rect width="114" height="58" fill="url(#skyGrad)" />
            <circle cx="82" cy="18" r="9" fill="#FEF3C7" fillOpacity="0.9" />
            <path d="M0,58 L0,36 L26,22 L54,40 L84,26 L114,42 L114,58 Z" fill="#1E293B" fillOpacity="0.55" />
            <path d="M0,58 L0,44 L36,34 L72,48 L114,36 L114,58 Z" fill="#0F172A" fillOpacity="0.82" />
          </svg>

          <div className="p-2 text-center space-y-0.5">
            <p className="text-[4.2px] text-slate-600 line-clamp-1">{subtitle}</p>
            <span className="text-[3.8px] font-bold uppercase tracking-widest text-slate-400">
              {leftLogo}
            </span>
          </div>
        </div>
      );

    // =========================================================================
    // 3. CV & CERTIFICATS / DIPLÔMES (5 DISTINCT CVs + 5 DISTINCT CERTIFICATS)
    // =========================================================================
    case 'cv-sidebar-sombre':
      // Classic 35% dark left column with avatar, skills bars & right experience timeline
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex`}>
          <div style={{ backgroundColor: accentColor }} className="w-[38px] p-1.5 flex flex-col justify-between text-white shrink-0">
            <div className="flex flex-col items-center gap-1 pt-0.5">
              <div className="w-6 h-6 rounded-full bg-white/20 border-[1.5px] border-white/70 flex items-center justify-center text-[5px] font-bold">
                CV
              </div>
              <div className="w-6 h-[1px] bg-white/30" />
            </div>
            <div className="space-y-1">
              {[88, 76, 92, 65].map((pct, i) => (
                <div key={i} className="space-y-0.5">
                  <div className="h-[1.8px] w-4 bg-white/60 rounded-full" />
                  <div className="h-[2px] w-full bg-white/20 rounded-full overflow-hidden">
                    <div style={{ width: `${pct}%`, backgroundColor: secondaryColor }} className="h-full" />
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-0.5 border-t border-white/20 pt-1">
              <div className="h-[1.5px] w-full bg-white/40" />
              <div className="h-[1.5px] w-3/4 bg-white/30" />
            </div>
          </div>

          <div className="flex-1 p-2 flex flex-col justify-between">
            <div className="border-b border-slate-200 pb-1">
              <p className="text-[6.8px] font-extrabold text-slate-900 leading-tight truncate">{title}</p>
              <p style={{ color: accentColor }} className="text-[4.4px] font-bold truncate">{subtitle}</p>
            </div>
            <div className="space-y-1.5 py-1 flex-1">
              {[0, 1, 2].map((r) => (
                <div key={r} className="space-y-0.5">
                  <div className="flex justify-between items-center">
                    <div style={{ backgroundColor: accentColor }} className="h-[2.4px] w-9 rounded-xs" />
                    <div className="h-[1.8px] w-4 bg-slate-300" />
                  </div>
                  <div className="h-[1.8px] w-full bg-slate-200" />
                  <div className="h-[1.8px] w-5/6 bg-slate-200" />
                </div>
              ))}
            </div>
            <div className="flex gap-1">
              <span className="px-1 py-[1px] bg-slate-100 text-[3.6px] font-bold text-slate-600 rounded-xs">EXPÉRIENCE</span>
              <span className="px-1 py-[1px] bg-slate-100 text-[3.6px] font-bold text-slate-600 rounded-xs">DIPLÔMES</span>
            </div>
          </div>
        </div>
      );

    case 'cv-banniere-geometrique':
      // Full-width top colored banner + avatar + 2-column structured body with timeline
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col`}>
          <div style={{ backgroundColor: accentColor }} className="px-2.5 py-2 flex items-center gap-2 text-white shrink-0">
            <div className="w-7 h-7 rounded-full bg-white/20 border border-white/70 shrink-0 flex items-center justify-center text-[5px] font-bold">
              PRO
            </div>
            <div className="min-w-0">
              <p className="text-[6.4px] font-extrabold leading-tight truncate">{title}</p>
              <p className="text-[4.2px] text-white/80 truncate">{subtitle}</p>
            </div>
          </div>
          <div style={{ backgroundColor: secondaryColor }} className="h-[2.5px] w-full shrink-0" />

          <div className="flex-1 grid grid-cols-5 p-2 gap-1.5">
            <div className="col-span-3 border-l-[1.5px] pl-1.5 space-y-2" style={{ borderColor: accentColor }}>
              {[0, 1, 2].map((r) => (
                <div key={r} className="space-y-0.5">
                  <div className="h-[2.4px] w-10 bg-slate-800 rounded-xs" />
                  <div className="h-[1.8px] w-full bg-slate-200" />
                  <div className="h-[1.8px] w-4/5 bg-slate-200" />
                </div>
              ))}
            </div>
            <div className="col-span-2 bg-slate-50 rounded-[2px] p-1 space-y-1.5">
              <div style={{ backgroundColor: accentColor }} className="h-[2.2px] w-7" />
              <div className="flex flex-wrap gap-0.5">
                {[0, 1, 2, 3].map((t) => (
                  <span key={t} className="px-1 py-[1px] bg-white border border-slate-200 rounded-[1px] h-2 w-6" />
                ))}
              </div>
              <div className="space-y-0.5 pt-1">
                <div className="h-[1.8px] w-full bg-slate-300" />
                <div className="h-[1.8px] w-3/4 bg-slate-200" />
              </div>
            </div>
          </div>
        </div>
      );

    case 'cv-colonne-droite':
      // Inverted layout! Crisp wide white main column LEFT + sleek tinted accent panel RIGHT
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex`}>
          <div className="flex-1 p-2 flex flex-col justify-between">
            <div className="space-y-0.5">
              <span style={{ color: accentColor }} className="text-[4px] font-bold uppercase tracking-wider">
                {header}
              </span>
              <p className="text-[7px] font-black text-slate-950 leading-tight line-clamp-2">{title}</p>
              <p className="text-[4.2px] text-slate-500 truncate">{subtitle}</p>
            </div>

            <div className="bg-slate-50 border-l-2 p-1 text-[3.8px] text-slate-500" style={{ borderColor: accentColor }}>
              <div className="h-[1.8px] w-full bg-slate-300 mb-0.5" />
              <div className="h-[1.8px] w-4/5 bg-slate-300" />
            </div>

            <div className="space-y-1.5">
              {[0, 1].map((r) => (
                <div key={r} className="space-y-0.5">
                  <div className="h-[2.2px] w-9 bg-slate-800" />
                  <div className="h-[1.8px] w-full bg-slate-200" />
                  <div className="h-[1.8px] w-11/12 bg-slate-200" />
                </div>
              ))}
            </div>
          </div>

          <div
            style={{ backgroundColor: `${accentColor}16`, borderLeftColor: accentColor }}
            className="w-[36px] border-l-[1.5px] p-1.5 flex flex-col justify-between items-center shrink-0"
          >
            <div style={{ borderColor: accentColor }} className="w-6 h-6 rounded-md border-[1.5px] bg-white" />
            <div className="w-full space-y-1">
              <div style={{ backgroundColor: accentColor }} className="h-[2px] w-full rounded-full" />
              <div className="h-[2px] w-4/5 bg-slate-400 rounded-full" />
              <div className="h-[2px] w-full bg-slate-300 rounded-full" />
            </div>
            <div style={{ backgroundColor: accentColor }} className="w-full py-1 rounded-[2px] text-center text-[4px] font-bold text-white">
              +140%
            </div>
          </div>
        </div>
      );

    case 'cv-suisse-minimal':
      // Ultra-clean Swiss Executive CV: razor-thin top rule, centered serif header, 2-col date/role grid
      return (
        <div className={`${portraitBase} bg-[#FFFFFF] text-slate-900 p-2.5 flex flex-col justify-between`}>
          <div className="text-center space-y-1 border-b border-slate-900 pb-2">
            <div style={{ backgroundColor: accentColor }} className="w-10 h-[2px] mx-auto" />
            <p className="text-[7.2px] font-serif font-bold text-slate-950 tracking-tight truncate">
              {title}
            </p>
            <p className="text-[4.2px] uppercase tracking-[0.14em] text-slate-500 truncate">
              {subtitle}
            </p>
          </div>

          <div className="flex-1 py-2 space-y-2">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="grid grid-cols-4 gap-1.5 items-start">
                <div className="col-span-1 text-[3.8px] font-mono text-slate-400">202{5 - row}</div>
                <div className="col-span-3 space-y-0.5 border-l border-slate-200 pl-1.5">
                  <div className="h-[2.2px] w-10 bg-slate-800" />
                  <div className="h-[1.6px] w-full bg-slate-300" />
                  <div className="h-[1.6px] w-4/5 bg-slate-200" />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-1 border-t border-slate-200 flex justify-between text-[3.8px] text-slate-400 font-mono">
            <span>FINANCE</span>
            <span>DIRECTION</span>
          </div>
        </div>
      );

    case 'cv-creatif-portfolio':
      // Creative Portfolio CV with angled color swoosh & circular SVG skill rings
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col justify-between`}>
          <svg className="absolute top-0 left-0 w-full h-[54px] pointer-events-none" viewBox="0 0 114 54" preserveAspectRatio="none">
            <path d="M0,0 L114,0 L114,24 Q58,54 0,34 Z" fill={accentColor} />
          </svg>
          <div className="relative z-10 px-2.5 pt-2 flex items-center justify-between text-white">
            <div className="min-w-0 pr-1">
              <p className="text-[6.8px] font-black leading-tight truncate">{title}</p>
              <p className="text-[4px] text-white/85 truncate">{subtitle}</p>
            </div>
            <div style={{ borderColor: secondaryColor }} className="w-7 h-7 rounded-full bg-white border-2 shrink-0" />
          </div>

          {/* Circular Skill Gauges */}
          <div className="px-2.5 pt-2 flex items-center justify-around">
            {[85, 92, 78].map((v, i) => (
              <div key={i} className="flex flex-col items-center gap-0.5">
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" stroke="#E2E8F0" strokeWidth="2.5" fill="none" />
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    stroke={i === 1 ? secondaryColor : accentColor}
                    strokeWidth="2.5"
                    fill="none"
                    strokeDasharray="56"
                    strokeDashoffset={56 - (56 * v) / 100}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="text-[3.5px] font-bold text-slate-500">{v}%</span>
              </div>
            ))}
          </div>

          <div className="px-2.5 pb-2 space-y-1">
            <div className="grid grid-cols-2 gap-1">
              <div className="h-6 rounded-[2px] bg-slate-100 border border-slate-200 p-1">
                <div style={{ backgroundColor: accentColor }} className="h-[2px] w-5 mb-0.5" />
                <div className="h-[1.6px] w-full bg-slate-300" />
              </div>
              <div className="h-6 rounded-[2px] bg-slate-100 border border-slate-200 p-1">
                <div style={{ backgroundColor: secondaryColor }} className="h-[2px] w-5 mb-0.5" />
                <div className="h-[1.6px] w-full bg-slate-300" />
              </div>
            </div>
          </div>
        </div>
      );

    case 'cert-royal-or':
      // Classic Cream Royal Double-Border Certificate with Ornamental Corner Flourishes & Gold Rosette
      return (
        <div className={`${landscapeBase} bg-[#FFFDF7] text-slate-900 p-[5px] flex flex-col`}>
          <div style={{ borderColor: accentColor }} className="flex-1 border-[2px] p-[2px] flex flex-col">
            <div className="flex-1 border border-[#C59B38] px-3 py-2 flex flex-col items-center justify-between text-center relative">
              {/* Ornamental Gold Corner Brackets */}
              <div className="w-2.5 h-2.5 border-t-2 border-l-2 border-[#C59B38] absolute top-1 left-1" />
              <div className="w-2.5 h-2.5 border-t-2 border-r-2 border-[#C59B38] absolute top-1 right-1" />
              <div className="w-2.5 h-2.5 border-b-2 border-l-2 border-[#C59B38] absolute bottom-1 left-1" />
              <div className="w-2.5 h-2.5 border-b-2 border-r-2 border-[#C59B38] absolute bottom-1 right-1" />

              <div className="space-y-0.5">
                <p className="text-[4.5px] font-bold uppercase tracking-[0.2em] text-slate-500">{header}</p>
                <p style={{ color: accentColor }} className="text-[8.5px] font-serif font-bold tracking-tight">
                  {title}
                </p>
                <div className="w-12 h-[1.5px] bg-[#C59B38] mx-auto" />
              </div>

              <div className="space-y-0.5">
                <p className="text-[5px] italic text-slate-600">{subtitle}</p>
                <p className="text-[6.8px] font-serif font-bold text-slate-900 border-b border-slate-300 px-3">
                  Nom du Lauréat
                </p>
              </div>

              <div className="w-full flex items-end justify-between px-2">
                <div className="w-10 border-t border-slate-400 text-[3.8px] text-slate-500 pt-0.5">Direction</div>
                <LaurelSeal color={accentColor} gold="#C59B38" size={22} />
                <div className="w-10 border-t border-slate-400 text-[3.8px] text-slate-500 pt-0.5">Président</div>
              </div>
            </div>
          </div>
        </div>
      );

    case 'cert-ruban-coin':
      // Official Diploma with Bold Diagonal Corner Ribbons (Top-Left & Bottom-Right) & Academic Shield
      return (
        <div className={`${landscapeBase} bg-white text-slate-900 flex flex-col justify-between p-3`}>
          <svg className="absolute top-0 left-0 w-16 h-16 pointer-events-none" viewBox="0 0 64 64">
            <polygon points="0,0 64,0 0,64" fill={accentColor} />
            <polygon points="0,0 44,0 0,44" fill={secondaryColor} fillOpacity="0.9" />
            <polygon points="0,0 32,0 0,32" fill={accentColor} />
          </svg>
          <svg className="absolute bottom-0 right-0 w-16 h-16 pointer-events-none" viewBox="0 0 64 64">
            <polygon points="64,64 0,64 64,0" fill={accentColor} />
            <polygon points="64,64 20,64 64,20" fill={secondaryColor} fillOpacity="0.9" />
          </svg>

          <div className="relative z-10 flex flex-col items-center text-center space-y-0.5">
            <CrestEmblem color={accentColor} gold={secondaryColor} size={17} />
            <p className="text-[4.2px] font-bold uppercase tracking-[0.18em] text-slate-500">{header}</p>
            <p style={{ color: accentColor }} className="text-[8px] font-extrabold tracking-tight uppercase">
              {title}
            </p>
          </div>

          <div className="relative z-10 text-center space-y-0.5 px-6">
            <p className="text-[5px] text-slate-600 line-clamp-1">{subtitle}</p>
            <div className="mx-auto w-28 h-[1px] bg-slate-300" />
          </div>

          <div className="relative z-10 flex items-center justify-between px-8 text-[4px] text-slate-500">
            <span className="border-t border-slate-400 pt-0.5 px-2">Le Directeur</span>
            <span className="font-mono font-bold text-slate-700">N° {badgeText}</span>
            <span className="border-t border-slate-400 pt-0.5 px-2">Le Formateur</span>
          </div>
        </div>
      );

    case 'cert-gala-noir-or':
      // Prestige Dark Obsidian & Metallic Gold Gala Trophy Certificate
      return (
        <div className={`${landscapeBase} bg-[#0D111A] text-white p-[5px] flex flex-col`}>
          <div style={{ borderColor: secondaryColor }} className="flex-1 border-[1.5px] p-[2px] flex flex-col">
            <div style={{ borderColor: `${secondaryColor}70` }} className="flex-1 border px-3 py-2 flex flex-col items-center justify-between text-center">
              <div className="space-y-0.5">
                <p style={{ color: secondaryColor }} className="text-[4.4px] font-bold uppercase tracking-[0.22em]">
                  {header}
                </p>
                <p className="text-[8.2px] font-serif font-bold text-white tracking-wide">
                  {title}
                </p>
              </div>

              <div className="space-y-0.5">
                <p className="text-[4.8px] text-zinc-300 italic">{subtitle}</p>
                <p style={{ color: secondaryColor }} className="text-[6.5px] font-serif font-semibold tracking-wider">
                  ★ PRIX D’EXCELLENCE ★
                </p>
              </div>

              <div className="w-full flex items-end justify-between px-4">
                <div className="w-10 border-t border-white/30 text-[3.8px] text-zinc-400 pt-0.5">Comité</div>
                <LaurelSeal color="#1E293B" gold={secondaryColor} size={20} />
                <div className="w-10 border-t border-white/30 text-[3.8px] text-zinc-400 pt-0.5">Présidence</div>
              </div>
            </div>
          </div>
        </div>
      );

    case 'cert-bande-gauche':
      // Asymmetric Formal Certificate: Wide Left Vertical Ribbon Column with Prominent Seal
      return (
        <div className={`${landscapeBase} bg-white text-slate-900 flex`}>
          <div
            style={{ backgroundColor: accentColor }}
            className="w-[46px] h-full flex flex-col items-center justify-between py-2.5 px-1.5 text-white shrink-0 relative"
          >
            <div style={{ backgroundColor: secondaryColor }} className="w-full h-[2px]" />
            <LaurelSeal color="#FFFFFF" gold={secondaryColor} size={28} />
            <span className="text-[4.2px] font-mono font-bold tracking-wider text-white/80">{badgeText}</span>
          </div>

          <div className="flex-1 p-3 flex flex-col justify-between text-left border-y-[3px] border-r-[3px] border-slate-100">
            <div className="space-y-0.5">
              <span className="text-[4.2px] font-bold uppercase tracking-[0.16em] text-slate-400">
                {header}
              </span>
              <p style={{ color: accentColor }} className="text-[8px] font-serif font-bold leading-tight">
                {title}
              </p>
              <div style={{ backgroundColor: secondaryColor }} className="w-10 h-[1.5px]" />
            </div>

            <div className="space-y-0.5">
              <p className="text-[4.8px] text-slate-600 line-clamp-2">{subtitle}</p>
              <p className="text-[6px] font-bold text-slate-900">Bénéficiaire Certifié</p>
            </div>

            <div className="flex items-center justify-between text-[4px] text-slate-500 pt-1 border-t border-slate-200">
              <span>{leftLogo}</span>
              <span>Cachet & Signature</span>
            </div>
          </div>
        </div>
      );

    case 'cert-moderne-qr':
      // Contemporary Tech / Corporate Verified Certificate with Geometric Wave & Verification QR
      return (
        <div className={`${landscapeBase} bg-[#F8FAFC] text-slate-900 p-3 flex flex-col justify-between`}>
          <svg className="absolute top-0 right-0 w-24 h-20 opacity-20 pointer-events-none" viewBox="0 0 100 80">
            <circle cx="85" cy="15" r="45" fill={accentColor} />
            <circle cx="65" cy="5" r="24" fill={secondaryColor} />
          </svg>

          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span style={{ backgroundColor: accentColor }} className="w-3.5 h-3.5 rounded-sm inline-block" />
              <span className="text-[4.6px] font-extrabold uppercase tracking-wider text-slate-700">
                {leftLogo}
              </span>
            </div>
            <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[4px] font-bold">
              ✓ VÉRIFIÉ
            </span>
          </div>

          <div className="relative z-10 space-y-1">
            <span style={{ color: accentColor }} className="text-[4.2px] font-bold uppercase tracking-[0.14em]">
              {header}
            </span>
            <p className="text-[8px] font-black text-slate-950 tracking-tight leading-tight">{title}</p>
            <p className="text-[4.6px] text-slate-600 line-clamp-1">{subtitle}</p>
          </div>

          <div className="relative z-10 flex items-end justify-between pt-1.5 border-t border-slate-200">
            <div className="space-y-0.5">
              <span className="text-[4px] text-slate-400 block">ID : PLUME-{badgeText}</span>
              <span className="text-[4.4px] font-bold text-slate-800 block">Certification Officielle</span>
            </div>
            <div className="bg-white p-0.5 rounded-[2px] border border-slate-200">
              <QrMini color={accentColor} />
            </div>
          </div>
        </div>
      );

    // =========================================================================
    // 4. ROMANS, CONTES & THÉÂTRE (10 TOTALLY DIFFERENT LITERARY COVERS)
    // =========================================================================
    case 'fiction-classique-gal':
      // Iconic French Literary Collection (Cream stock, double red/black hairline border, centered publisher mark)
      return (
        <div className={`${portraitBase} bg-[#FAF5EB] text-slate-900 p-2 flex flex-col`}>
          <div className="flex-1 border-[1.2px] border-slate-800 p-[2px] flex flex-col">
            <div style={{ borderColor: accentColor }} className="flex-1 border px-2 py-2.5 flex flex-col items-center justify-between text-center">
              <span className="text-[4.4px] font-serif uppercase tracking-[0.18em] text-slate-700">
                {leftLogo}
              </span>

              <div className="space-y-1.5">
                <p style={{ color: accentColor }} className="text-[7.5px] font-serif font-bold leading-[1.16] line-clamp-3">
                  {title}
                </p>
                <p className="text-[4.3px] font-serif italic text-slate-500">{header}</p>
              </div>

              <div className="space-y-1 flex flex-col items-center">
                <div style={{ borderColor: accentColor }} className="w-5 h-5 rounded-full border flex items-center justify-center text-[5px] font-serif font-bold" >
                  PS
                </div>
                <span className="text-[3.8px] font-serif uppercase tracking-[0.16em] text-slate-500">
                  ÉDITIONS
                </span>
              </div>
            </div>
          </div>
        </div>
      );

    case 'fiction-thriller-noir':
      // Dramatic Pitch-Black Thriller with Diagonal Crimson Slash & City Silhouette
      return (
        <div className={`${portraitBase} bg-[#090A0E] text-white flex flex-col justify-between p-2.5`}>
          <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 114 156" preserveAspectRatio="none">
            <polygon points="0,78 114,48 114,62 0,92" fill={accentColor} />
            <rect x="8" y="114" width="12" height="42" fill="#181B24" />
            <rect x="24" y="102" width="16" height="54" fill="#1E222E" />
            <rect x="44" y="118" width="14" height="38" fill="#161922" />
            <rect x="64" y="96" width="18" height="60" fill="#202533" />
            <rect x="86" y="110" width="20" height="46" fill="#151821" />
          </svg>

          <div className="relative z-10 space-y-0.5">
            <span style={{ color: accentColor }} className="text-[4.2px] font-black uppercase tracking-[0.2em]">
              {header}
            </span>
            <p className="text-[8px] font-black uppercase leading-[1.08] tracking-tight line-clamp-3">
              {title}
            </p>
          </div>

          <div className="relative z-10 text-right space-y-0.5">
            <p className="text-[4.2px] italic text-zinc-300 line-clamp-2">{subtitle}</p>
            <span className="text-[4px] font-bold uppercase tracking-widest text-zinc-400">
              {leftLogo}
            </span>
          </div>
        </div>
      );

    case 'fiction-theatre-classique':
      // Deep Burgundy & Gold Playbill with Theatrical Arch & Comedy/Tragedy Masks SVG
      return (
        <div style={{ backgroundColor: accentColor }} className={`${portraitBase} text-white p-2 flex flex-col`}>
          <div style={{ borderColor: secondaryColor }} className="flex-1 border-[1.2px] rounded-t-[28px] px-2 py-2.5 flex flex-col items-center justify-between text-center">
            <TheaterMasks color={accentColor} gold={secondaryColor} size={26} />

            <div className="space-y-1">
              <span style={{ color: secondaryColor }} className="text-[4px] font-bold uppercase tracking-[0.18em] block">
                {header}
              </span>
              <p className="text-[7.2px] font-serif font-bold leading-[1.16] line-clamp-3">
                {title}
              </p>
              <div style={{ backgroundColor: secondaryColor }} className="w-8 h-[1px] mx-auto" />
              <p className="text-[4.2px] italic text-white/75 line-clamp-2">{subtitle}</p>
            </div>

            <span style={{ color: secondaryColor }} className="text-[4px] font-serif uppercase tracking-widest">
              ACTE I · SCÈNE 1
            </span>
          </div>
        </div>
      );

    case 'fiction-conte-africain':
      // Warm Ochre Storybook with Geometric Woven Triangular Friezes & Rising Sun Baobab Medallion
      return (
        <div className={`${portraitBase} bg-[#FDF3E0] text-slate-900 flex flex-col justify-between`}>
          {/* Top Woven Geometric Frieze */}
          <svg className="w-full h-[14px] shrink-0" viewBox="0 0 114 14" preserveAspectRatio="none">
            <rect width="114" height="14" fill={accentColor} />
            <polygon points="0,14 9.5,2 19,14 28.5,2 38,14 47.5,2 57,14 66.5,2 76,14 85.5,2 95,14 104.5,2 114,14" fill={secondaryColor} />
          </svg>

          <div className="px-2.5 py-1.5 flex-1 flex flex-col items-center justify-between text-center">
            <span style={{ color: accentColor }} className="text-[4px] font-bold uppercase tracking-[0.16em]">
              {header}
            </span>

            {/* Rising Sun & Stylized Tree Medallion */}
            <svg width="36" height="36" viewBox="0 0 40 40" fill="none">
              <circle cx="20" cy="20" r="17" fill={secondaryColor} fillOpacity="0.25" stroke={accentColor} strokeWidth="1.4" />
              <circle cx="20" cy="18" r="9" fill={secondaryColor} />
              <path d="M17 32 L18.5 21 H21.5 L23 32 Z" fill={accentColor} />
              <ellipse cx="20" cy="19" rx="10" ry="4.5" fill={accentColor} />
            </svg>

            <div className="space-y-0.5">
              <p style={{ color: accentColor }} className="text-[6.8px] font-serif font-bold leading-[1.16] line-clamp-2">
                {title}
              </p>
              <p className="text-[4.1px] text-slate-600 line-clamp-2 leading-tight">{subtitle}</p>
            </div>
          </div>

          {/* Bottom Woven Geometric Frieze */}
          <svg className="w-full h-[14px] shrink-0" viewBox="0 0 114 14" preserveAspectRatio="none">
            <rect width="114" height="14" fill={accentColor} />
            <polygon points="0,0 9.5,12 19,0 28.5,12 38,0 47.5,12 57,0 66.5,12 76,0 85.5,12 95,0 104.5,12 114,0" fill={secondaryColor} />
          </svg>
        </div>
      );

    case 'fiction-poesie-epuree':
      // Alabaster Paper Minimalist Poetry with Delicate Quill / Feather Line Art
      return (
        <div className={`${portraitBase} bg-[#FCFCFA] text-slate-900 p-3 flex flex-col items-center justify-between text-center`}>
          <span className="text-[3.8px] uppercase tracking-[0.22em] text-slate-400">{header}</span>

          <div className="space-y-2 flex flex-col items-center">
            <svg width="26" height="32" viewBox="0 0 28 36" fill="none">
              <path d="M22 4C12 8 7 18 6 32" stroke={accentColor} strokeWidth="1.2" strokeLinecap="round" />
              <path d="M22 4C22 14 16 21 8 24" stroke={accentColor} strokeWidth="1" strokeOpacity="0.65" />
              <path d="M18 10C12 12 9 16 7 21" stroke={secondaryColor} strokeWidth="0.9" />
            </svg>
            <p style={{ color: accentColor }} className="text-[7px] font-serif italic font-semibold leading-[1.18] line-clamp-3">
              {title}
            </p>
            <div className="w-6 h-[1px] bg-slate-300" />
          </div>

          <span className="text-[4px] font-serif text-slate-500">{leftLogo}</span>
        </div>
      );

    case 'fiction-chronique-parchemin':
      // Antique Warm Parchment Chronicle with Vintage Compass & Crimson Wax Seal
      return (
        <div className={`${portraitBase} bg-[#F3E6CE] text-slate-900 p-2 flex flex-col`}>
          <div className="flex-1 border border-[#927042] p-2 flex flex-col justify-between relative">
            <div className="text-center space-y-1">
              <span className="text-[4px] font-serif uppercase tracking-[0.16em] text-[#785930]">
                {header}
              </span>
              <p className="text-[7px] font-serif font-bold text-[#3D2812] leading-[1.16] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.2px] italic text-[#6E522B] line-clamp-2">{subtitle}</p>
            </div>

            <div className="flex items-end justify-between">
              <span className="text-[4px] font-serif font-semibold text-[#5C4321]">{leftLogo}</span>
              {/* Crimson Wax Seal SVG */}
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9.5" fill={accentColor} />
                <circle cx="12" cy="12" r="6.8" stroke="#FCD34D" strokeWidth="0.9" strokeDasharray="2 1" />
                <circle cx="12" cy="12" r="3" fill="#7F1D1D" />
              </svg>
            </div>
          </div>
        </div>
      );

    case 'fiction-scifi-horizon':
      // Deep Cosmic Indigo Sci-Fi / Fantasy with Luminous Planetary Rings & Starfield
      return (
        <div className={`${portraitBase} bg-[#090B1A] text-white p-2.5 flex flex-col justify-between`}>
          <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 114 156">
            <circle cx="20" cy="22" r="0.8" fill="white" opacity="0.7" />
            <circle cx="88" cy="18" r="1" fill="white" opacity="0.8" />
            <circle cx="96" cy="48" r="0.7" fill="#38BDF8" opacity="0.7" />
            <circle cx="16" cy="64" r="0.7" fill="white" opacity="0.5" />
            <circle cx="57" cy="94" r="24" fill={accentColor} fillOpacity="0.85" />
            <ellipse cx="57" cy="94" rx="46" ry="11" stroke={secondaryColor} strokeWidth="1.4" fill="none" transform="rotate(-14 57 94)" />
            <circle cx="57" cy="94" r="24" stroke="#FFFFFF" strokeWidth="0.5" strokeOpacity="0.3" fill="none" />
          </svg>

          <div className="relative z-10 text-center space-y-1">
            <span style={{ color: secondaryColor }} className="text-[4px] font-mono uppercase tracking-[0.22em]">
              {header}
            </span>
            <p className="text-[7.2px] font-bold tracking-[0.06em] uppercase leading-[1.16] line-clamp-2">
              {title}
            </p>
          </div>

          <div className="relative z-10 text-center">
            <span className="text-[4px] uppercase tracking-[0.2em] text-white/70">{leftLogo}</span>
          </div>
        </div>
      );

    case 'fiction-romance-medaillon':
      // Soft Dusty-Rose / Pastel Framed Oval Medallion Romance or Biography Cover
      return (
        <div className={`${portraitBase} bg-[#FAF0F2] text-slate-900 p-2.5 flex flex-col items-center justify-between text-center`}>
          <span style={{ color: accentColor }} className="text-[4px] uppercase tracking-[0.18em] font-semibold">
            {header}
          </span>

          <div
            style={{ borderColor: accentColor }}
            className="w-[82px] h-[94px] rounded-full border-[1.3px] bg-white px-2.5 py-3 flex flex-col items-center justify-center space-y-1.5 shadow-xs"
          >
            <div style={{ backgroundColor: secondaryColor }} className="w-4 h-[1px]" />
            <p style={{ color: accentColor }} className="text-[6.8px] font-serif font-bold leading-[1.15] line-clamp-3">
              {title}
            </p>
            <p className="text-[4.1px] italic text-slate-500 line-clamp-2 leading-tight">{subtitle}</p>
            <div style={{ backgroundColor: secondaryColor }} className="w-4 h-[1px]" />
          </div>

          <span className="text-[4.2px] font-serif font-semibold text-slate-600">{leftLogo}</span>
        </div>
      );

    case 'fiction-polar-dossier':
      // Kraft Manila Confidential Detective Dossier with Angled Red Stamp & Monospace Header
      return (
        <div className={`${portraitBase} bg-[#E8DCC4] text-slate-900 p-2.5 flex flex-col justify-between`}>
          <div className="flex items-center justify-between border-b border-slate-700/40 pb-1">
            <span className="text-[4px] font-mono font-bold text-slate-700">DOSSIER #{badgeText}</span>
            <span className="w-2 h-2 rounded-full bg-slate-800/30" />
          </div>

          <div className="space-y-1.5 relative">
            <div className="bg-slate-900 text-white px-2 py-1.5">
              <p className="text-[6.6px] font-mono font-bold leading-[1.15] line-clamp-2 uppercase">
                {title}
              </p>
            </div>
            <p className="text-[4.2px] font-mono text-slate-700 line-clamp-2 leading-tight">{subtitle}</p>
            {/* Angled Rubber Stamp */}
            <div
              style={{ borderColor: accentColor, color: accentColor }}
              className="inline-block -rotate-6 border-[1.4px] px-1.5 py-0.5 text-[4.5px] font-black uppercase tracking-widest mt-1"
            >
              CONFIDENTIEL
            </div>
          </div>

          <div className="pt-1 border-t border-slate-700/30 flex justify-between text-[3.8px] font-mono text-slate-600">
            <span>{leftLogo}</span>
            <span>ARCHIVES</span>
          </div>
        </div>
      );

    case 'fiction-poche-bicolore':
      // Modern Dual-Block Paperback Edition (Top Cream Typography + Bottom Vivid Graphic Block)
      return (
        <div className={`${portraitBase} bg-[#FFFDF8] text-slate-900 flex flex-col`}>
          <div className="h-[66px] p-2.5 flex flex-col justify-between">
            <span className="text-[4px] font-bold uppercase tracking-[0.14em] text-slate-400">
              {leftLogo}
            </span>
            <p className="text-[7.2px] font-serif font-bold text-slate-950 leading-[1.12] line-clamp-3">
              {title}
            </p>
          </div>

          <div style={{ backgroundColor: accentColor }} className="flex-1 p-2.5 flex flex-col justify-between text-white relative overflow-hidden">
            <svg className="absolute -bottom-3 -right-3 w-20 h-20 opacity-25" viewBox="0 0 80 80">
              <circle cx="50" cy="50" r="36" fill={secondaryColor} />
              <circle cx="24" cy="24" r="16" stroke="white" strokeWidth="3" fill="none" />
            </svg>
            <p className="relative z-10 text-[4.3px] text-white/85 line-clamp-3 leading-tight">
              {subtitle}
            </p>
            <span className="relative z-10 self-start px-1.5 py-0.5 rounded-xs bg-white/15 text-[3.8px] font-bold uppercase tracking-wider">
              {header}
            </span>
          </div>
        </div>
      );

    // =========================================================================
    // 5. DEVIS & DOSSIERS COMMERCIAUX (10 TOTALLY DIFFERENT BUSINESS LAYOUTS)
    // =========================================================================
    case 'devis-technique-tableau':
      // Structured Industrial Quote: Header Bar + Dual Provider/Client Boxes + 4-Col Pricing Table + TTC Box
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col`}>
          <div style={{ backgroundColor: accentColor }} className="px-2 py-1.5 flex items-center justify-between text-white">
            <span className="text-[4.6px] font-extrabold uppercase tracking-wider truncate">{leftLogo}</span>
            <span className="px-1 py-[1px] bg-white/20 rounded-[1.5px] text-[4px] font-mono font-bold">
              {badgeText}
            </span>
          </div>
          <div className="flex-1 p-2 flex flex-col justify-between">
            <div className="grid grid-cols-2 gap-1">
              <div className="bg-slate-50 border border-slate-200 p-1 rounded-[1.5px]">
                <span className="text-[3.5px] font-bold text-slate-400 block">PRESTATAIRE</span>
                <div className="h-[1.8px] w-8 bg-slate-700 mt-0.5" />
                <div className="h-[1.5px] w-6 bg-slate-300 mt-0.5" />
              </div>
              <div className="bg-slate-50 border border-slate-200 p-1 rounded-[1.5px]">
                <span className="text-[3.5px] font-bold text-slate-400 block">CLIENT</span>
                <div className="h-[1.8px] w-8 bg-slate-700 mt-0.5" />
                <div className="h-[1.5px] w-6 bg-slate-300 mt-0.5" />
              </div>
            </div>

            <p className="text-[5.5px] font-bold text-slate-900 leading-tight line-clamp-2">{title}</p>

            <div className="border border-slate-200 rounded-[2px] overflow-hidden">
              <div style={{ backgroundColor: accentColor }} className="grid grid-cols-4 gap-0.5 px-1 py-0.5">
                <div className="col-span-2 h-[1.8px] bg-white/90" />
                <div className="h-[1.8px] bg-white/70" />
                <div className="h-[1.8px] bg-white/90" />
              </div>
              {[0, 1, 2, 3].map((r) => (
                <div key={r} className={`grid grid-cols-4 gap-0.5 px-1 py-[2.5px] border-t border-slate-100 ${r % 2 ? 'bg-slate-50' : ''}`}>
                  <div className="col-span-2 h-[1.8px] bg-slate-300" />
                  <div className="h-[1.8px] bg-slate-200" />
                  <div className="h-[1.8px] bg-slate-500" />
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <div style={{ backgroundColor: accentColor }} className="px-2 py-0.5 rounded-[2px] text-[4.5px] font-bold text-white">
                TOTAL TTC · FCFA
              </div>
            </div>
          </div>
        </div>
      );

    case 'devis-agence-bande':
      // Modern Creative Agency Proposal: Bold Vertical Left Color Bar + Client Pill + 3-Step Roadmap
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex`}>
          <div style={{ backgroundColor: accentColor }} className="w-[16px] h-full shrink-0 flex flex-col items-center justify-between py-2">
            <div className="w-2.5 h-2.5 rounded-full bg-white" />
            <div style={{ backgroundColor: secondaryColor }} className="w-1.5 h-10 rounded-full" />
          </div>
          <div className="flex-1 p-2.5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[4.2px] font-black uppercase tracking-wider text-slate-800">{leftLogo}</span>
              <span className="text-[3.8px] font-mono text-slate-400">{badgeText}</span>
            </div>

            <div className="space-y-1">
              <span style={{ color: accentColor }} className="text-[4px] font-bold uppercase tracking-wider">
                {header}
              </span>
              <p className="text-[7px] font-extrabold text-slate-950 leading-[1.14] line-clamp-3">
                {title}
              </p>
              <p className="text-[4.2px] text-slate-500 line-clamp-2">{subtitle}</p>
            </div>

            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
              {['01', '02', '03'].map((step) => (
                <div key={step} className="flex items-center gap-0.5">
                  <span style={{ backgroundColor: accentColor }} className="w-3 h-3 rounded-full text-[3.8px] font-bold text-white flex items-center justify-center">
                    {step}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );

    case 'devis-businessplan-sombre':
      // Investor Business Plan: Dark Top Half with Financial Growth Line Chart + 3 Forecast Tiles Below
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col`}>
          <div style={{ backgroundColor: accentColor }} className="h-[82px] p-2.5 text-white flex flex-col justify-between relative overflow-hidden">
            <svg className="absolute bottom-0 right-0 w-full h-12 opacity-30 pointer-events-none" viewBox="0 0 114 48" preserveAspectRatio="none">
              <polyline points="0,44 28,34 54,38 82,18 114,6" stroke={secondaryColor} strokeWidth="2.5" fill="none" />
              <polygon points="0,48 0,44 28,34 54,38 82,18 114,6 114,48" fill={secondaryColor} fillOpacity="0.35" />
            </svg>
            <span style={{ color: secondaryColor }} className="text-[4px] font-bold uppercase tracking-[0.16em] relative z-10">
              {header}
            </span>
            <p className="text-[7px] font-extrabold leading-[1.15] line-clamp-3 relative z-10">
              {title}
            </p>
          </div>

          <div className="flex-1 p-2 flex flex-col justify-between">
            <p className="text-[4.2px] text-slate-500 line-clamp-2 leading-tight">{subtitle}</p>
            <div className="grid grid-cols-3 gap-1">
              {['AN 1', 'AN 2', 'AN 3'].map((yr, i) => (
                <div key={yr} className="rounded-[2px] border border-slate-200 bg-slate-50 p-1 text-center">
                  <span className="text-[3.5px] text-slate-400 block">{yr}</span>
                  <span style={{ color: accentColor }} className="text-[4.8px] font-extrabold">
                    +{i === 0 ? '28' : i === 1 ? '64' : '125'}%
                  </span>
                </div>
              ))}
            </div>
            <span className="text-[3.8px] font-mono text-slate-400 uppercase">{leftLogo} · {badgeText}</span>
          </div>
        </div>
      );

    case 'devis-btp-chantier':
      // Construction / BTP Quote: Amber-Slate Top Split + Itemized Lots + "Bon pour accord" Signature Box
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col`}>
          <div className="h-[26px] flex shrink-0">
            <div style={{ backgroundColor: accentColor }} className="flex-1 px-2 flex items-center text-white text-[4.6px] font-black uppercase">
              {leftLogo}
            </div>
            <div style={{ backgroundColor: secondaryColor }} className="w-[34px] flex items-center justify-center text-slate-950 text-[4.2px] font-black">
              BTP
            </div>
          </div>

          <div className="flex-1 p-2 flex flex-col justify-between">
            <div className="space-y-0.5">
              <span className="text-[3.8px] font-mono font-bold text-slate-400 uppercase">{header}</span>
              <p className="text-[6.2px] font-extrabold text-slate-900 leading-tight line-clamp-2">{title}</p>
            </div>

            <div className="space-y-1">
              {['Lot 1 · Gros œuvre', 'Lot 2 · Électricité', 'Lot 3 · Finitions'].map((lot) => (
                <div key={lot} className="flex items-center justify-between bg-slate-50 border border-slate-200 px-1.5 py-0.5 text-[3.8px]">
                  <span className="font-semibold text-slate-700 truncate">{lot}</span>
                  <span style={{ color: accentColor }} className="font-mono font-bold">FCFA</span>
                </div>
              ))}
            </div>

            <div className="border border-dashed border-slate-400 rounded-[2px] p-1 flex items-center justify-between text-[3.6px] text-slate-500">
              <span>Bon pour accord</span>
              <span className="font-bold text-slate-700">Signature</span>
            </div>
          </div>
        </div>
      );

    case 'devis-sponsoring-packs':
      // Event Sponsorship Deck with Bold Diagonal Banner & 3 Visual Comparison Tier Cards (Bronze/Argent/Or)
      return (
        <div className={`${portraitBase} bg-[#0F172A] text-white flex flex-col justify-between p-2`}>
          <div className="space-y-0.5 text-center pt-0.5">
            <span style={{ color: secondaryColor }} className="text-[4px] font-bold uppercase tracking-[0.16em]">
              {header}
            </span>
            <p className="text-[6.6px] font-extrabold leading-[1.15] line-clamp-2">{title}</p>
          </div>

          {/* 3-Tier Visual Pack Cards */}
          <div className="grid grid-cols-3 gap-1 my-1">
            {[
              { name: 'BRONZE', bg: '#78350F', hi: false },
              { name: 'OR ★', bg: secondaryColor, hi: true },
              { name: 'ARGENT', bg: '#475569', hi: false },
            ].map((tier) => (
              <div
                key={tier.name}
                className={`rounded-[2px] p-1 text-center flex flex-col justify-between ${
                  tier.hi ? 'bg-white text-slate-900 scale-105 shadow-md' : 'bg-white/10 text-white'
                }`}
              >
                <span style={{ backgroundColor: tier.bg }} className="px-0.5 py-[1px] rounded-[1px] text-[3.4px] font-black text-white block">
                  {tier.name}
                </span>
                <div className="space-y-0.5 my-1.5">
                  <div className={`h-[1.5px] w-full ${tier.hi ? 'bg-slate-300' : 'bg-white/30'}`} />
                  <div className={`h-[1.5px] w-4/5 mx-auto ${tier.hi ? 'bg-slate-300' : 'bg-white/25'}`} />
                </div>
                <span className="text-[3.8px] font-bold">PACK</span>
              </div>
            ))}
          </div>

          <div className="text-center border-t border-white/15 pt-1 text-[3.8px] text-zinc-400">
            500+ PARTICIPANTS · {badgeText}
          </div>
        </div>
      );

    case 'devis-appel-offres':
      // Formal Public Tender Bid: Top-Right Corner Ribbon + Dual Framed Institutional Boxes + Double Border
      return (
        <div className={`${portraitBase} bg-white text-slate-900 p-[5px] flex flex-col`}>
          <div style={{ borderColor: accentColor }} className="flex-1 border-[1.4px] p-2 flex flex-col justify-between relative overflow-hidden">
            <svg className="absolute top-0 right-0 w-10 h-10 pointer-events-none" viewBox="0 0 40 40">
              <polygon points="0,0 40,0 40,40" fill={accentColor} />
            </svg>
            <div className="space-y-0.5 pr-4">
              <span className="text-[3.8px] font-mono font-bold text-slate-500">AO N° {badgeText}</span>
              <p style={{ color: accentColor }} className="text-[6.5px] font-extrabold leading-[1.16] line-clamp-3 uppercase">
                {title}
              </p>
            </div>

            <div className="space-y-1">
              <div className="border border-slate-300 p-1 bg-slate-50">
                <span className="text-[3.5px] font-bold text-slate-400 block">MAÎTRE D’OUVRAGE</span>
                <span className="text-[4.2px] font-bold text-slate-800 truncate block">{rightLogo}</span>
              </div>
              <div className="border border-slate-300 p-1">
                <span className="text-[3.5px] font-bold text-slate-400 block">SOUMISSIONNAIRE</span>
                <span className="text-[4.2px] font-bold text-slate-800 truncate block">{leftLogo}</span>
              </div>
            </div>

            <div className="text-[3.8px] font-semibold uppercase tracking-wider text-slate-500 text-center">
              MÉMOIRE TECHNIQUE & FINANCIER
            </div>
          </div>
        </div>
      );

    case 'devis-saas-digital':
      // Sleek Digital / Web Product Offer with Wireframe Browser Card & 2x2 Feature Grid
      return (
        <div className={`${portraitBase} bg-[#F8FAFC] text-slate-900 p-2 flex flex-col justify-between`}>
          <div
            style={{ background: `linear-gradient(135deg, ${accentColor} 0%, ${secondaryColor} 100%)` }}
            className="rounded-[3px] p-2 text-white space-y-1"
          >
            <div className="flex gap-0.5">
              <span className="w-1 h-1 rounded-full bg-white/70" />
              <span className="w-1 h-1 rounded-full bg-white/50" />
              <span className="w-1 h-1 rounded-full bg-white/40" />
            </div>
            <p className="text-[6.4px] font-extrabold leading-tight line-clamp-2">{title}</p>
          </div>

          <div className="grid grid-cols-2 gap-1 my-1">
            {['UI/UX', 'DEV WEB', 'SEO', 'SUPPORT'].map((mod) => (
              <div key={mod} className="bg-white border border-slate-200 rounded-[2px] p-1">
                <span style={{ color: accentColor }} className="text-[3.8px] font-extrabold block">
                  {mod}
                </span>
                <div className="h-[1.5px] w-full bg-slate-200 mt-0.5" />
              </div>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-[2px] px-1.5 py-1 flex items-center justify-between">
            <span className="text-[3.8px] font-bold text-slate-500">FORFAIT</span>
            <span style={{ color: accentColor }} className="text-[4.4px] font-black">SUR MESURE</span>
          </div>
        </div>
      );

    case 'devis-architecte-minimal':
      // Gallery-Grade Architectural Minimalist Estimate with Studio Monogram & Hairline Table
      return (
        <div className={`${portraitBase} bg-white text-slate-900 p-2.5 flex flex-col justify-between`}>
          <div className="flex items-start justify-between">
            <div className="w-6 h-6 border-[1.5px] border-slate-950 flex items-center justify-center text-[5.5px] font-serif font-bold">
              AR
            </div>
            <span className="text-[3.8px] font-mono text-slate-400">EST. {badgeText}</span>
          </div>

          <div className="space-y-1">
            <p className="text-[6.8px] font-serif font-bold text-slate-950 leading-[1.16] line-clamp-2">
              {title}
            </p>
            <div className="w-full h-[0.8px] bg-slate-900" />
            <p className="text-[4px] text-slate-500 line-clamp-1">{subtitle}</p>
          </div>

          <div className="space-y-1 py-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex justify-between border-b border-slate-200 pb-0.5">
                <div className="h-[1.6px] w-12 bg-slate-400" />
                <div className="h-[1.6px] w-5 bg-slate-800" />
              </div>
            ))}
          </div>

          <span className="text-[3.8px] uppercase tracking-[0.2em] text-slate-400">{leftLogo}</span>
        </div>
      );

    case 'devis-consulting-suisse':
      // Executive Strategy Consulting Cover (Upper Navy Masthead + 3-Pillar Strategy Diagram)
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col justify-between`}>
          <div style={{ backgroundColor: accentColor }} className="p-2.5 text-white space-y-1">
            <span className="text-[3.8px] uppercase tracking-[0.16em] text-white/70">{header}</span>
            <p className="text-[6.8px] font-bold leading-[1.15] line-clamp-2">{title}</p>
          </div>

          {/* 3-Pillar Strategy Visual */}
          <div className="px-2.5 py-2 flex-1 flex flex-col justify-center space-y-1.5">
            <div style={{ backgroundColor: secondaryColor }} className="h-2.5 w-full rounded-[1.5px] flex items-center justify-center text-[3.6px] font-bold text-white">
              OBJECTIF STRATÉGIQUE
            </div>
            <div className="grid grid-cols-3 gap-1">
              {['DIAGNOSTIC', 'FEUILLE', 'IMPACT'].map((p) => (
                <div key={p} className="border border-slate-200 bg-slate-50 py-2 px-0.5 text-center rounded-[1.5px]">
                  <span style={{ color: accentColor }} className="text-[3.2px] font-extrabold block">
                    {p}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="px-2.5 py-1.5 border-t border-slate-200 flex justify-between text-[3.8px] text-slate-500">
            <span className="font-bold">{leftLogo}</span>
            <span>{badgeText}</span>
          </div>
        </div>
      );

    case 'devis-startup-pitch':
      // High-Impact Startup Pitch Deck Dossier with Asymmetric Dark/Light Split & Bar Chart
      return (
        <div className={`${portraitBase} bg-white text-slate-900 flex flex-col justify-between`}>
          <div className="p-2.5 space-y-1">
            <span style={{ backgroundColor: `${accentColor}18`, color: accentColor }} className="inline-block px-1.5 py-0.5 rounded-full text-[3.8px] font-extrabold uppercase">
              {header}
            </span>
            <p className="text-[7px] font-black text-slate-950 leading-[1.14] line-clamp-2">
              {title}
            </p>
          </div>

          <div style={{ backgroundColor: accentColor }} className="mx-2 mb-2 rounded-[4px] p-2 text-white flex items-end justify-between gap-1">
            <div>
              <span style={{ color: secondaryColor }} className="text-[9px] font-black leading-none block">
                3×
              </span>
              <span className="text-[3.6px] text-white/75 uppercase block mt-0.5">Croissance</span>
            </div>
            <svg width="42" height="26" viewBox="0 0 42 26" fill="none">
              <rect x="2" y="16" width="7" height="10" rx="1" fill="white" fillOpacity="0.3" />
              <rect x="12" y="11" width="7" height="15" rx="1" fill="white" fillOpacity="0.55" />
              <rect x="22" y="6" width="7" height="20" rx="1" fill="white" fillOpacity="0.8" />
              <rect x="32" y="1" width="7" height="25" rx="1" fill={secondaryColor} />
            </svg>
          </div>

          <div className="px-2.5 pb-2 flex items-center justify-between text-[3.8px] font-semibold text-slate-500">
            <span>{leftLogo}</span>
            <span className="font-mono">{badgeText}</span>
          </div>
        </div>
      );
  }
}
