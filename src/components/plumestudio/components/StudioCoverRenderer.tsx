import type { ReactNode } from 'react';
import type { CreativeDocument } from '../types/studio';

interface StudioDocumentCoverProps {
  doc: CreativeDocument;
  isSerifHeading: boolean;
  onUpdateMeta: (patch: Partial<CreativeDocument>, coalesceTyping?: boolean) => void;
}

function CrestSvg({ color, gold = '#C59B38', size = 62 }: { color: string; gold?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path
        d="M32 6L52 14V30C52 44 43 53.5 32 58C21 53.5 12 44 12 30V14L32 6Z"
        fill={color}
        fillOpacity="0.10"
        stroke={color}
        strokeWidth="2.4"
      />
      <path
        d="M32 13L45 18.5V30C45 39.5 39 46 32 49.5C25 46 19 39.5 19 30V18.5L32 13Z"
        stroke={gold}
        strokeWidth="1.6"
      />
      <circle cx="32" cy="29" r="5.5" fill={gold} />
      <path d="M24 39H40" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function CoverImageBlock({
  doc,
  dark = false,
  onRemove,
}: {
  doc: CreativeDocument;
  dark?: boolean;
  onRemove: () => void;
}) {
  if (!doc.coverImageUrl) return null;
  return (
    <div className="relative group my-2 flex justify-center">
      <img
        src={doc.coverImageUrl}
        alt="Couverture"
        className={`max-h-[260px] w-auto max-w-full rounded-md object-contain border ${
          dark ? 'border-white/20' : 'border-slate-200'
        }`}
      />
      <button
        type="button"
        onClick={onRemove}
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 px-2 py-1 rounded bg-slate-900/85 text-white text-[11px] transition-opacity"
      >
        Retirer
      </button>
    </div>
  );
}

export function StudioDocumentCover({
  doc,
  isSerifHeading,
  onUpdateMeta,
}: StudioDocumentCoverProps) {
  const accent = doc.accentColor || '#1E3A8A';
  const secondary = doc.secondaryColor || '#C59B38';
  const styleId = doc.coverStyle;
  const removeCoverImg = () => onUpdateMeta({ coverImageUrl: undefined });

  // ---------------------------------------------------------------------------
  // 1. RAPPORT BTS TRICOLORE (Diagonal ribbon + Crest + Dual Logos + Framed Box)
  // ---------------------------------------------------------------------------
  if (styleId === 'rapport-bts-tricolore' || styleId === 'devis-appel-offres') {
    const isTender = styleId === 'devis-appel-offres';
    return (
      <div className="flex-1 p-5 sm:p-6 bg-white text-slate-900 flex flex-col">
        <div
          style={{ borderColor: isTender ? accent : '#334155' }}
          className="flex-1 border-[2px] p-1.5 flex flex-col relative overflow-hidden"
        >
          {!isTender ? (
            <svg className="absolute -top-[1px] -left-[1px] w-32 h-32 pointer-events-none" viewBox="0 0 120 120">
              <polygon points="0,0 120,0 0,120" fill="#15803D" />
              <polygon points="0,0 88,0 0,88" fill="#FFFFFF" />
              <polygon points="0,0 60,0 0,60" fill="#EA580C" />
            </svg>
          ) : (
            <svg className="absolute top-0 right-0 w-28 h-28 pointer-events-none" viewBox="0 0 100 100">
              <polygon points="0,0 100,0 100,100" fill={accent} />
            </svg>
          )}

          <div className="flex-1 border border-slate-400 px-8 sm:px-10 py-8 flex flex-col justify-between gap-6 relative z-10">
            {/* Top Institutional Header + Crest */}
            <div className="flex flex-col items-center text-center space-y-2.5">
              <input
                type="text"
                value={doc.organization}
                onChange={(e) => onUpdateMeta({ organization: e.target.value }, true)}
                className="w-full text-center text-xs font-bold uppercase tracking-[0.18em] text-slate-700 bg-transparent focus:outline-none focus:bg-slate-50 rounded px-2"
              />
              <CrestSvg color={accent} gold={isTender ? secondary : '#EA580C'} size={58} />
              <span className="text-[11px] italic text-slate-500">
                {isTender ? `Référence : ${doc.badgeText || 'AO-2026'}` : 'Union – Discipline – Travail'}
              </span>
            </div>

            {/* Dual Side-by-Side Editable Logos */}
            <div className="grid grid-cols-2 gap-4 items-center">
              <div className="border border-slate-200 bg-slate-50/90 rounded-lg px-4 py-3 text-center">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">
                  {isTender ? 'Soumissionnaire' : 'Structure d’accueil'}
                </span>
                <input
                  type="text"
                  value={doc.leftLogoLabel || 'ENTREPRISE D’ACCUEIL'}
                  onChange={(e) => onUpdateMeta({ leftLogoLabel: e.target.value }, true)}
                  style={{ color: accent }}
                  className="w-full text-center text-sm font-black tracking-tight bg-transparent focus:outline-none"
                />
              </div>
              <div className="border border-slate-200 bg-orange-50/50 rounded-lg px-4 py-3 text-center">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block mb-0.5">
                  {isTender ? 'Maître d’ouvrage' : 'Établissement / École'}
                </span>
                <input
                  type="text"
                  value={doc.rightLogoLabel || 'INSTITUT DE FORMATION'}
                  onChange={(e) => onUpdateMeta({ rightLogoLabel: e.target.value }, true)}
                  className="w-full text-center text-sm font-black text-orange-700 tracking-tight bg-transparent focus:outline-none"
                />
              </div>
            </div>

            {/* Framed Central Title Plaque */}
            <div
              style={{ borderColor: accent }}
              className="border-[2px] bg-slate-50/70 px-6 py-6 text-center space-y-3 rounded-sm"
            >
              <textarea
                rows={2}
                value={doc.title}
                onChange={(e) => onUpdateMeta({ title: e.target.value }, true)}
                style={{ color: accent }}
                className="w-full resize-none text-center text-2xl sm:text-[28px] font-extrabold leading-tight uppercase bg-transparent focus:outline-none"
              />
              <div style={{ backgroundColor: secondary }} className="w-16 h-0.5 mx-auto" />
              <textarea
                rows={2}
                value={doc.subtitle}
                onChange={(e) => onUpdateMeta({ subtitle: e.target.value }, true)}
                className="w-full resize-none text-center text-sm text-slate-600 leading-relaxed bg-transparent focus:outline-none"
              />
            </div>

            <CoverImageBlock doc={doc} onRemove={removeCoverImg} />

            {/* Bottom Candidate / Date Footer */}
            <div className="pt-5 border-t border-slate-300 flex items-center justify-between gap-4">
              <input
                type="text"
                value={doc.author}
                onChange={(e) => onUpdateMeta({ author: e.target.value }, true)}
                className="text-sm font-semibold text-slate-800 bg-transparent focus:outline-none flex-1"
              />
              <input
                type="text"
                value={doc.dateLabel}
                onChange={(e) => onUpdateMeta({ dateLabel: e.target.value }, true)}
                className="text-xs font-mono font-semibold text-slate-500 text-right bg-transparent focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 2. FULL-BLEED DARK PRESTIGE COVERS (Executive / Luxury Gold / Thriller / Tech / Sci-Fi / Sponsoring)
  // ---------------------------------------------------------------------------
  if (
    styleId === 'rapport-dark-executif' ||
    styleId === 'ebook-luxe-or' ||
    styleId === 'ebook-tech-futur' ||
    styleId === 'fiction-thriller-noir' ||
    styleId === 'fiction-scifi-horizon' ||
    styleId === 'fiction-theatre-classique' ||
    styleId === 'devis-sponsoring-packs'
  ) {
    const isTheatre = styleId === 'fiction-theatre-classique';
    const isThriller = styleId === 'fiction-thriller-noir';
    const isSciFi = styleId === 'fiction-scifi-horizon';
    const bgStyle = isTheatre
      ? { backgroundColor: accent }
      : isThriller
        ? { backgroundColor: '#090A0E' }
        : isSciFi
          ? { backgroundColor: '#090B1A' }
          : { background: `linear-gradient(155deg, ${accent} 0%, #090D16 100%)` };

    return (
      <div style={bgStyle} className="flex-1 p-7 sm:p-9 text-white flex flex-col relative overflow-hidden">
        {isThriller && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-85" viewBox="0 0 680 900" preserveAspectRatio="none">
            <polygon points="0,460 680,290 680,350 0,520" fill={accent} />
          </svg>
        )}
        {isSciFi && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-75" viewBox="0 0 680 900">
            <circle cx="340" cy="540" r="130" fill={accent} fillOpacity="0.65" />
            <ellipse cx="340" cy="540" rx="250" ry="56" stroke={secondary} strokeWidth="4" fill="none" transform="rotate(-14 340 540)" />
          </svg>
        )}

        <div
          style={{ borderColor: `${secondary}88` }}
          className={`flex-1 border ${isTheatre ? 'rounded-t-[140px]' : ''} p-8 sm:p-11 flex flex-col justify-between relative z-10`}
        >
          <div className="flex items-center justify-between gap-4">
            <input
              type="text"
              value={doc.organization}
              onChange={(e) => onUpdateMeta({ organization: e.target.value }, true)}
              style={{ color: secondary }}
              className="text-xs font-bold uppercase tracking-[0.2em] bg-transparent focus:outline-none flex-1"
            />
            {doc.badgeText && (
              <span
                style={{ borderColor: `${secondary}66`, color: secondary }}
                className="px-3 py-1 rounded border text-[11px] font-mono font-bold uppercase tracking-wider shrink-0"
              >
                {doc.badgeText}
              </span>
            )}
          </div>

          <div className={`space-y-5 my-auto py-8 ${styleId === 'ebook-luxe-or' || isTheatre ? 'text-center' : ''}`}>
            <textarea
              rows={2}
              value={doc.title}
              onChange={(e) => onUpdateMeta({ title: e.target.value }, true)}
              className={`w-full resize-none text-3xl sm:text-5xl font-bold leading-tight text-white bg-transparent focus:outline-none ${
                isSerifHeading || styleId === 'ebook-luxe-or' || isTheatre ? 'font-serif' : ''
              } ${styleId === 'ebook-luxe-or' || isTheatre ? 'text-center' : ''}`}
            />
            <div
              style={{ backgroundColor: secondary }}
              className={`h-1 w-24 ${styleId === 'ebook-luxe-or' || isTheatre ? 'mx-auto' : ''}`}
            />
            <textarea
              rows={3}
              value={doc.subtitle}
              onChange={(e) => onUpdateMeta({ subtitle: e.target.value }, true)}
              className={`w-full resize-none text-base text-zinc-300 leading-relaxed bg-transparent focus:outline-none ${
                styleId === 'ebook-luxe-or' || isTheatre ? 'text-center' : ''
              }`}
            />
            <CoverImageBlock doc={doc} dark onRemove={removeCoverImg} />
          </div>

          <div className="pt-6 border-t border-white/15 flex items-center justify-between gap-4">
            <input
              type="text"
              value={doc.author}
              onChange={(e) => onUpdateMeta({ author: e.target.value }, true)}
              className="text-sm font-semibold text-white bg-transparent focus:outline-none flex-1"
            />
            <input
              type="text"
              value={doc.dateLabel}
              onChange={(e) => onUpdateMeta({ dateLabel: e.target.value }, true)}
              className="text-xs font-mono text-zinc-400 text-right bg-transparent focus:outline-none"
            />
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 3. LEFT VERTICAL SPINE / SIDEBAR COVERS (Split Vertical / Hardcover Spine / Agency / Chevron)
  // ---------------------------------------------------------------------------
  if (
    styleId === 'rapport-split-vertical' ||
    styleId === 'rapport-cadre-chevron' ||
    styleId === 'ebook-colonne-dos' ||
    styleId === 'ebook-cahier-workbook' ||
    styleId === 'devis-agence-bande'
  ) {
    const isChevron = styleId === 'rapport-cadre-chevron';
    const isWorkbook = styleId === 'ebook-cahier-workbook';
    return (
      <div className="flex-1 bg-white text-slate-900 flex overflow-hidden">
        {isChevron ? (
          <div
            className="w-12 shrink-0"
            style={{
              backgroundImage: `repeating-linear-gradient(-45deg, ${accent}, ${accent} 16px, ${secondary} 16px, ${secondary} 32px)`,
            }}
          />
        ) : isWorkbook ? (
          <div className="w-14 shrink-0 bg-slate-100 border-r border-slate-300 flex flex-col items-center justify-evenly py-8">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <span key={n} className="w-5 h-5 rounded-full bg-slate-800 ring-2 ring-slate-300" />
            ))}
          </div>
        ) : (
          <div
            style={{ backgroundColor: accent }}
            className="w-36 sm:w-44 shrink-0 p-7 flex flex-col justify-between text-white relative overflow-hidden"
          >
            <div className="text-xs font-extrabold uppercase tracking-widest border border-white/35 rounded px-2.5 py-1.5 text-center">
              {doc.leftLogoLabel || 'STUDIO'}
            </div>
            <div className="-rotate-90 origin-center whitespace-nowrap text-5xl font-black tracking-[0.2em] text-white/20">
              {doc.badgeText || '2026'}
            </div>
            <div style={{ backgroundColor: secondary }} className="h-2 w-full rounded-full" />
          </div>
        )}

        <div className="flex-1 p-10 sm:p-12 flex flex-col justify-between gap-8">
          <div className="flex items-center justify-between gap-3">
            <input
              type="text"
              value={doc.organization}
              onChange={(e) => onUpdateMeta({ organization: e.target.value }, true)}
              style={{ color: accent }}
              className="text-xs font-bold uppercase tracking-[0.16em] bg-transparent focus:outline-none flex-1"
            />
            {doc.badgeText && (
              <span
                style={{ backgroundColor: `${accent}15`, color: accent }}
                className="px-2.5 py-1 rounded text-xs font-mono font-bold shrink-0"
              >
                {doc.badgeText}
              </span>
            )}
          </div>

          <div className="space-y-5 my-auto">
            <textarea
              rows={3}
              value={doc.title}
              onChange={(e) => onUpdateMeta({ title: e.target.value }, true)}
              className={`w-full resize-none text-3xl sm:text-4xl font-extrabold leading-tight text-slate-950 bg-transparent focus:outline-none ${
                isSerifHeading ? 'font-serif' : ''
              }`}
            />
            <div style={{ backgroundColor: accent }} className="h-1.5 w-20" />
            <textarea
              rows={3}
              value={doc.subtitle}
              onChange={(e) => onUpdateMeta({ subtitle: e.target.value }, true)}
              className="w-full resize-none text-base text-slate-600 leading-relaxed bg-transparent focus:outline-none"
            />
            <CoverImageBlock doc={doc} onRemove={removeCoverImg} />
          </div>

          <div className="pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
            <input
              type="text"
              value={doc.author}
              onChange={(e) => onUpdateMeta({ author: e.target.value }, true)}
              className="text-sm font-semibold text-slate-900 bg-transparent focus:outline-none flex-1"
            />
            <input
              type="text"
              value={doc.dateLabel}
              onChange={(e) => onUpdateMeta({ dateLabel: e.target.value }, true)}
              className="text-xs font-mono text-slate-500 text-right bg-transparent focus:outline-none"
            />
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 4. DIAGONAL / WAVE / TOP HERO GRAPHIC COVERS
  // ---------------------------------------------------------------------------
  if (
    styleId === 'rapport-geometrique-diagonale' ||
    styleId === 'rapport-vague-institutionnelle' ||
    styleId === 'ebook-diagonale-impact' ||
    styleId === 'devis-businessplan-sombre' ||
    styleId === 'devis-consulting-suisse' ||
    styleId === 'devis-btp-chantier' ||
    styleId === 'devis-saas-digital' ||
    styleId === 'devis-startup-pitch' ||
    styleId === 'devis-technique-tableau'
  ) {
    const isWave = styleId === 'rapport-vague-institutionnelle';
    return (
      <div className="flex-1 bg-white text-slate-900 flex flex-col justify-between overflow-hidden">
        {/* Graphic Header */}
        <div className="relative h-[280px] shrink-0 overflow-hidden">
          {isWave ? (
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 680 280" preserveAspectRatio="none">
              <path d="M0,0 L680,0 L680,200 C490,295 210,130 0,245 Z" fill={accent} />
              <path d="M0,0 L680,0 L680,150 C450,240 240,80 0,190 Z" fill={secondary} fillOpacity="0.35" />
            </svg>
          ) : (
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 680 280" preserveAspectRatio="none">
              <polygon points="0,0 680,0 680,200 0,275" fill={accent} />
              <polygon points="390,0 680,0 680,200 490,225" fill={secondary} fillOpacity="0.88" />
            </svg>
          )}
          <div className="relative z-10 p-10 sm:p-12 h-full flex flex-col justify-between text-white">
            <div className="flex items-center justify-between gap-4">
              <input
                type="text"
                value={doc.organization}
                onChange={(e) => onUpdateMeta({ organization: e.target.value }, true)}
                className="text-xs font-bold uppercase tracking-[0.18em] text-white/90 bg-transparent focus:outline-none flex-1"
              />
              {doc.badgeText && (
                <span className="px-3 py-1 rounded bg-white/15 border border-white/30 text-xs font-mono font-bold">
                  {doc.badgeText}
                </span>
              )}
            </div>
            <textarea
              rows={2}
              value={doc.title}
              onChange={(e) => onUpdateMeta({ title: e.target.value }, true)}
              className="w-full resize-none text-3xl sm:text-4xl font-extrabold leading-tight text-white bg-transparent focus:outline-none"
            />
          </div>
        </div>

        {/* Clean Lower White Body */}
        <div className="flex-1 px-10 sm:px-12 py-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div style={{ backgroundColor: accent }} className="h-1 w-16" />
            <textarea
              rows={3}
              value={doc.subtitle}
              onChange={(e) => onUpdateMeta({ subtitle: e.target.value }, true)}
              className="w-full resize-none text-base text-slate-600 leading-relaxed bg-transparent focus:outline-none"
            />
            <CoverImageBlock doc={doc} onRemove={removeCoverImg} />
          </div>

          <div className="pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
            <input
              type="text"
              value={doc.author}
              onChange={(e) => onUpdateMeta({ author: e.target.value }, true)}
              className="text-sm font-semibold text-slate-900 bg-transparent focus:outline-none flex-1"
            />
            <input
              type="text"
              value={doc.dateLabel}
              onChange={(e) => onUpdateMeta({ dateLabel: e.target.value }, true)}
              className="text-xs font-mono text-slate-500 text-right bg-transparent focus:outline-none"
            />
          </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 5. LITERARY / EDITORIAL / CULTURAL / STORYBOOK FRAMED COVERS
  // ---------------------------------------------------------------------------
  if (
    styleId === 'fiction-conte-africain' ||
    styleId === 'fiction-classique-gal' ||
    styleId === 'fiction-chronique-parchemin' ||
    styleId === 'fiction-romance-medaillon' ||
    styleId === 'fiction-polar-dossier' ||
    styleId === 'ebook-botanique-cuisine' ||
    styleId === 'rapport-memoire-academique'
  ) {
    const isConte = styleId === 'fiction-conte-africain';
    const isParchemin = styleId === 'fiction-chronique-parchemin';
    const isDossier = styleId === 'fiction-polar-dossier';
    const paperBg = isConte
      ? '#FDF3E0'
      : isParchemin
        ? '#F3E6CE'
        : isDossier
          ? '#E8DCC4'
          : styleId === 'fiction-romance-medaillon'
            ? '#FAF0F2'
            : '#FAF6EE';

    return (
      <div style={{ backgroundColor: paperBg }} className="flex-1 text-slate-900 flex flex-col justify-between overflow-hidden">
        {isConte && (
          <svg className="w-full h-9 shrink-0" viewBox="0 0 680 36" preserveAspectRatio="none">
            <rect width="680" height="36" fill={accent} />
            <polygon points="0,36 34,4 68,36 102,4 136,36 170,4 204,36 238,4 272,36 306,4 340,36 374,4 408,36 442,4 476,36 510,4 544,36 578,4 612,36 646,4 680,36" fill={secondary} />
          </svg>
        )}

        <div className="flex-1 p-8 sm:p-10 flex flex-col">
          <div
            style={{ borderColor: accent }}
            className="flex-1 border-[1.5px] p-8 sm:p-10 flex flex-col items-center justify-between text-center gap-6"
          >
            <input
              type="text"
              value={doc.organization}
              onChange={(e) => onUpdateMeta({ organization: e.target.value }, true)}
              className="w-full text-center text-xs font-serif font-semibold uppercase tracking-[0.22em] text-slate-600 bg-transparent focus:outline-none"
            />

            <div className="w-full space-y-4 my-auto">
              <textarea
                rows={2}
                value={doc.title}
                onChange={(e) => onUpdateMeta({ title: e.target.value }, true)}
                style={{ color: accent }}
                className="w-full resize-none text-center font-serif text-3xl sm:text-5xl font-bold leading-tight bg-transparent focus:outline-none"
              />
              <div style={{ backgroundColor: secondary }} className="w-20 h-0.5 mx-auto" />
              <textarea
                rows={2}
                value={doc.subtitle}
                onChange={(e) => onUpdateMeta({ subtitle: e.target.value }, true)}
                className="w-full resize-none text-center text-base italic text-slate-600 leading-relaxed bg-transparent focus:outline-none"
              />
              <CoverImageBlock doc={doc} onRemove={removeCoverImg} />
            </div>

            <div className="w-full pt-5 border-t border-slate-300/80 flex items-center justify-between gap-4">
              <input
                type="text"
                value={doc.author}
                onChange={(e) => onUpdateMeta({ author: e.target.value }, true)}
                className="text-sm font-serif font-semibold text-slate-800 bg-transparent focus:outline-none flex-1"
              />
              <input
                type="text"
                value={doc.dateLabel}
                onChange={(e) => onUpdateMeta({ dateLabel: e.target.value }, true)}
                className="text-xs font-mono text-slate-500 text-right bg-transparent focus:outline-none"
              />
            </div>
          </div>
        </div>

        {isConte && (
          <svg className="w-full h-9 shrink-0" viewBox="0 0 680 36" preserveAspectRatio="none">
            <rect width="680" height="36" fill={accent} />
            <polygon points="0,0 34,32 68,0 102,32 136,0 170,32 204,0 238,32 272,0 306,32 340,0 374,32 408,0 442,32 476,0 510,32 544,0 578,32 612,0 646,32 680,0" fill={secondary} />
          </svg>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 6. DEFAULT / SWISS / BAUHAUS / MAGAZINE / BAND / EDITORIAL CLEAN COVERS
  // ---------------------------------------------------------------------------
  const isBand = styleId === 'rapport-bandeau-central';
  const isBauhaus = styleId === 'ebook-bauhaus-geometrique';

  return (
    <div
      style={{ backgroundColor: isBauhaus ? '#F5EFE2' : '#FFFFFF' }}
      className="flex-1 text-slate-900 flex flex-col justify-between overflow-hidden"
    >
      <div style={{ backgroundColor: accent }} className="h-3 w-full shrink-0" />

      <div className="flex-1 p-10 sm:p-14 flex flex-col justify-between gap-8">
        <div className="flex items-center justify-between gap-4">
          <input
            type="text"
            value={doc.organization}
            onChange={(e) => onUpdateMeta({ organization: e.target.value }, true)}
            placeholder="Organisme / Maison d’édition"
            className="w-full text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 bg-transparent focus:outline-none focus:bg-slate-50 rounded px-1 -ml-1"
          />
          {doc.badgeText && (
            <span
              style={{ backgroundColor: accent }}
              className="px-2.5 py-1 rounded text-xs font-mono font-bold text-white shrink-0"
            >
              {doc.badgeText}
            </span>
          )}
        </div>

        <div
          style={isBand ? { backgroundColor: accent } : undefined}
          className={isBand ? '-mx-10 sm:-mx-14 px-10 sm:px-14 py-10 text-white space-y-4' : 'space-y-5'}
        >
          <textarea
            rows={2}
            value={doc.title}
            onChange={(e) => onUpdateMeta({ title: e.target.value }, true)}
            className={`w-full resize-none text-3xl sm:text-4xl font-bold leading-tight bg-transparent focus:outline-none rounded px-1 -ml-1 ${
              isBand ? 'text-white' : 'text-slate-950 focus:bg-slate-50'
            } ${isSerifHeading ? 'font-serif' : ''}`}
          />
          <textarea
            rows={2}
            value={doc.subtitle}
            onChange={(e) => onUpdateMeta({ subtitle: e.target.value }, true)}
            placeholder="Sous-titre du document"
            className={`w-full resize-none text-base leading-relaxed bg-transparent focus:outline-none rounded px-1 -ml-1 ${
              isBand ? 'text-white/85' : 'text-slate-600 focus:bg-slate-50'
            }`}
          />
          {!isBand && <div style={{ backgroundColor: accent }} className="h-1 w-20" />}
        </div>

        {isBauhaus && !doc.coverImageUrl && (
          <svg className="w-full h-36 my-2" viewBox="0 0 460 140" fill="none">
            <circle cx="110" cy="72" r="56" fill={accent} />
            <rect x="190" y="14" width="210" height="58" fill={secondary} />
            <path d="M190 72 H400 A105 58 0 0 1 190 72 Z" fill="#111827" />
            <circle cx="295" cy="43" r="14" fill="#F5EFE2" />
          </svg>
        )}

        <CoverImageBlock doc={doc} onRemove={removeCoverImg} />

        <div className="pt-6 border-t border-slate-200 flex items-center justify-between gap-4">
          <input
            type="text"
            value={doc.author}
            onChange={(e) => onUpdateMeta({ author: e.target.value }, true)}
            placeholder="Nom de l’auteur"
            className="text-sm font-semibold text-slate-900 bg-transparent focus:outline-none focus:bg-slate-50 rounded px-1 -ml-1 flex-1"
          />
          <input
            type="text"
            value={doc.dateLabel}
            onChange={(e) => onUpdateMeta({ dateLabel: e.target.value }, true)}
            placeholder="Date / Édition"
            className="text-xs font-mono text-slate-500 text-right bg-transparent focus:outline-none focus:bg-slate-50 rounded px-1"
          />
        </div>
      </div>
    </div>
  );
}

export function StudioCertificateFrame({
  doc,
  children,
}: {
  doc: CreativeDocument;
  children: ReactNode;
}) {
  const accent = doc.accentColor || '#1E3A8A';
  const secondary = doc.secondaryColor || '#C59B38';
  const styleId = doc.coverStyle;

  if (styleId === 'cert-gala-noir-or') {
    return (
      <div className="p-5 sm:p-6 h-full flex flex-col bg-[#0D111A] text-white">
        <div style={{ borderColor: secondary }} className="flex-1 flex flex-col border-[2.5px] p-1.5">
          <div style={{ borderColor: `${secondary}80` }} className="flex-1 flex flex-col border p-7 sm:p-10 [&_input]:text-white [&_textarea]:text-zinc-200">
            {children}
          </div>
        </div>
      </div>
    );
  }

  if (styleId === 'cert-ruban-coin') {
    return (
      <div className="p-6 sm:p-8 h-full flex flex-col bg-white relative overflow-hidden">
        <svg className="absolute top-0 left-0 w-36 h-36 pointer-events-none" viewBox="0 0 120 120">
          <polygon points="0,0 120,0 0,120" fill={accent} />
          <polygon points="0,0 82,0 0,82" fill={secondary} fillOpacity="0.9" />
          <polygon points="0,0 60,0 0,60" fill={accent} />
        </svg>
        <svg className="absolute bottom-0 right-0 w-36 h-36 pointer-events-none" viewBox="0 0 120 120">
          <polygon points="120,120 0,120 120,0" fill={accent} />
          <polygon points="120,120 38,120 120,38" fill={secondary} fillOpacity="0.9" />
        </svg>
        <div className="relative z-10 flex-1 flex flex-col px-6 py-4">{children}</div>
      </div>
    );
  }

  if (styleId === 'cert-bande-gauche') {
    return (
      <div className="h-full flex bg-white overflow-hidden">
        <div
          style={{ backgroundColor: accent }}
          className="w-24 sm:w-28 shrink-0 flex flex-col items-center justify-between py-10 px-3 text-white"
        >
          <div style={{ backgroundColor: secondary }} className="w-full h-1" />
          <CrestSvg color="#FFFFFF" gold={secondary} size={56} />
          <span className="text-[11px] font-mono font-bold text-white/80">{doc.badgeText || '2026'}</span>
        </div>
        <div className="flex-1 p-8 sm:p-10 flex flex-col">{children}</div>
      </div>
    );
  }

  if (styleId === 'cert-moderne-qr') {
    return (
      <div className="p-7 sm:p-10 h-full flex flex-col bg-[#F8FAFC] relative overflow-hidden">
        <svg className="absolute top-0 right-0 w-56 h-44 opacity-15 pointer-events-none" viewBox="0 0 200 160">
          <circle cx="170" cy="25" r="95" fill={accent} />
          <circle cx="120" cy="10" r="48" fill={secondary} />
        </svg>
        <div className="relative z-10 flex-1 flex flex-col border border-slate-200 bg-white/85 rounded-lg p-7 sm:p-9">
          {children}
        </div>
      </div>
    );
  }

  // Default: cert-royal-or
  return (
    <div className="p-4 sm:p-5 h-full flex flex-col bg-[#FFFDF7]">
      <div style={{ borderColor: accent }} className="flex-1 flex flex-col p-1.5 border-[2.5px]">
        <div style={{ borderColor: '#C59B38' }} className="flex-1 flex flex-col border p-6 sm:p-9 relative">
          <div className="w-5 h-5 border-t-2 border-l-2 border-[#C59B38] absolute top-2 left-2" />
          <div className="w-5 h-5 border-t-2 border-r-2 border-[#C59B38] absolute top-2 right-2" />
          <div className="w-5 h-5 border-b-2 border-l-2 border-[#C59B38] absolute bottom-2 left-2" />
          <div className="w-5 h-5 border-b-2 border-r-2 border-[#C59B38] absolute bottom-2 right-2" />
          {children}
        </div>
      </div>
    </div>
  );
}
