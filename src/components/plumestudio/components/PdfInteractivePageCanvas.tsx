import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PdfOverlayItem } from '../types/studio';
import { PdfPageCanvas } from './PdfPageCanvas';

export type PdfDrawTool = 'select';

interface PdfInteractivePageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  sectionTitle?: string;
  scale: number;
  lazy?: boolean;
  editable: boolean;
  defaultFontFamily?: string;
  defaultFontSize?: number;
  defaultColor?: string;
  overlays: PdfOverlayItem[];
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onAddOverlay: (item: PdfOverlayItem) => void;
  onUpdateOverlay: (id: string, patch: Partial<PdfOverlayItem>) => void;
  onDeleteOverlay: (id: string) => void;
  onVisible?: (pageNumber: number) => void;
  onPageDimensions?: (dims: { width: number; height: number }) => void;
}

/**
 * Éditeur PDF direct style Microsoft Word (ZÉRO outil de pointage, ZÉRO carré bleu/gris au clic) :
 * - Affiche la vraie page PDF 100 % fidèle et propre.
 * - Cliquer sur n'importe quel texte de la page ouvre directement la saisie en place (la ligne
 *   d'origine est masquée proprement sans bordure ni carré visible, et se formate depuis le Ruban Word).
 * - Double-cliquer sur une zone blanche permet d'écrire librement sur la page sans cadre.
 * - Les images et tableaux se fondent proprement dans le document sans boîte flottante.
 */
export function PdfInteractivePageCanvas({
  pdfDoc,
  pageNumber,
  sectionTitle,
  scale,
  lazy = false,
  editable,
  defaultFontFamily = 'Calibri',
  defaultFontSize = 11,
  defaultColor = '#0F172A',
  overlays,
  selectedOverlayId,
  onSelectOverlay,
  onAddOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
  onVisible,
  onPageDimensions,
}: PdfInteractivePageCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const dragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const pageOverlays = overlays.filter((o) => o.page === pageNumber);

  useEffect(() => {
    if (editingId && selectedOverlayId !== editingId) {
      setEditingId(null);
    }
  }, [editingId, selectedOverlayId]);

  // Déplacement fluide discret pour repositionner une image ou un tableau si souhaité
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragRef.current;
      const el = stageRef.current;
      if (!ds || !el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = ((e.clientX - ds.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - ds.startClientY) / rect.height) * 100;
      onUpdateOverlay(ds.id, {
        xPct: Number(Math.max(0, Math.min(95, ds.origX + dxPct)).toFixed(2)),
        yPct: Number(Math.max(0, Math.min(95, ds.origY + dyPct)).toFixed(2)),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onUpdateOverlay]);

  /**
   * Clic direct sur un texte du vrai PDF : regroupe automatiquement les spans de la même ligne
   * visuelle et ouvre l'édition fluide en place (sans créer aucun carré ni cadre visible).
   */
  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!editable) return;
    if ((e.target as HTMLElement).closest('[data-plume-overlay="true"]')) return;

    // Ne pas interrompre si l'utilisateur vient de surligner/sélectionner du texte pour le citer à l'IA
    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;

    const targetEl = e.target as HTMLElement | null;
    const stageEl = stageRef.current;
    if (!targetEl || !stageEl) {
      onSelectOverlay(null);
      return;
    }

    if (targetEl.tagName === 'SPAN' && targetEl.closest('.doc-selectable-text')) {
      const stageRect = stageEl.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      if (stageRect.width <= 0 || stageRect.height <= 0) return;

      // Regrouper tous les spans situés sur la même ligne horizontale du PDF
      const layer = targetEl.closest('.doc-selectable-text');
      const allSpans = layer ? Array.from(layer.querySelectorAll('span')) : [targetEl];
      const lineMidY = targetRect.top + targetRect.height / 2;
      const tolerance = Math.max(6, targetRect.height * 0.6);

      const sameLine = allSpans
        .map((sp) => ({ el: sp, rect: sp.getBoundingClientRect() }))
        .filter(({ rect, el }) => {
          if (!el.textContent || !el.textContent.trim()) return false;
          const mid = rect.top + rect.height / 2;
          return Math.abs(mid - lineMidY) <= tolerance;
        })
        .sort((a, b) => a.rect.left - b.rect.left);

      const chosen = sameLine.length > 0 ? sameLine : [{ el: targetEl, rect: targetRect }];
      const leftPx = Math.min(...chosen.map((c) => c.rect.left));
      const topPx = Math.min(...chosen.map((c) => c.rect.top));
      const rightPx = Math.max(...chosen.map((c) => c.rect.right));
      const bottomPx = Math.max(...chosen.map((c) => c.rect.bottom));

      const lineText = chosen
        .map((c) => c.el.textContent || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!lineText) return;

      const xPct = Math.max(0, ((leftPx - stageRect.left - 3) / stageRect.width) * 100);
      const yPct = Math.max(0, ((topPx - stageRect.top - 2) / stageRect.height) * 100);
      const wPct = Math.max(12, Math.min(98 - xPct, ((rightPx - leftPx + 24) / stageRect.width) * 100));
      const hPct = Math.max(2.2, Math.min(35, ((bottomPx - topPx + 6) / stageRect.height) * 100));

      const computedFs = parseFloat(window.getComputedStyle(targetEl).fontSize || '12') / Math.max(0.5, scale);
      const id = `ov_line_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

      onAddOverlay({
        id,
        page: pageNumber,
        kind: 'replace_text',
        xPct: Number(xPct.toFixed(2)),
        yPct: Number(yPct.toFixed(2)),
        wPct: Number(wPct.toFixed(2)),
        hPct: Number(hPct.toFixed(2)),
        findText: lineText,
        text: lineText,
        fontFamily: defaultFontFamily,
        fontSize: Math.max(8, Math.min(30, Math.round(computedFs))),
        color: '#0F172A',
        bgColor: '#FFFFFF',
        createdBy: 'user',
      });
      onSelectOverlay(id);
      setEditingId(id);
      return;
    }

    onSelectOverlay(null);
  };

  /**
   * Double-clic sur une zone libre de la page PDF : place un curseur de saisie Word propre
   * (zéro bordure, zéro carré).
   */
  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!editable) return;
    if ((e.target as HTMLElement).closest('[data-plume-overlay="true"]')) return;
    if ((e.target as HTMLElement).tagName === 'SPAN') return;

    const stageEl = stageRef.current;
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const xPct = Math.max(4, Math.min(72, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(4, Math.min(92, ((e.clientY - rect.top) / rect.height) * 100));
    const id = `ov_txt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

    onAddOverlay({
      id,
      page: pageNumber,
      kind: 'text_box',
      xPct: Number(xPct.toFixed(2)),
      yPct: Number(yPct.toFixed(2)),
      wPct: Math.min(88 - xPct, 52),
      hPct: 5,
      text: '',
      fontFamily: defaultFontFamily,
      fontSize: defaultFontSize,
      color: defaultColor,
      bgColor: 'transparent',
      createdBy: 'user',
    });
    onSelectOverlay(id);
    setEditingId(id);
  };

  return (
    <div
      ref={stageRef}
      onClick={handleStageClick}
      onDoubleClick={handleStageDoubleClick}
      className={`relative inline-block ${editable ? 'cursor-text' : ''}`}
    >
      {/* 1. VRAIE PAGE PDF 100 % FIDÈLE */}
      <PdfPageCanvas
        pdfDoc={pdfDoc}
        pageNumber={pageNumber}
        sectionTitle={sectionTitle}
        scale={scale}
        lazy={lazy}
        onVisible={onVisible}
        onPageDimensions={onPageDimensions}
      />

      {/* 2. RENDU DISCRET DES ANCIENS TRACÉS VECTORIELS SI EXISTANTS EN BASE */}
      {pageOverlays.some((o) => o.kind === 'freehand' || o.kind === 'line' || o.kind === 'arrow') && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible"
        >
          {pageOverlays.map((ov) => {
            if (ov.kind === 'freehand' && ov.points && ov.points.length >= 2) {
              return (
                <polyline
                  key={ov.id}
                  points={ov.points.map((p) => `${p.xPct},${p.yPct}`).join(' ')}
                  fill="none"
                  stroke={ov.color || '#1E3A8A'}
                  strokeWidth={(ov.strokeWidth || 2.2) * 0.18}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={ov.opacity ?? 1}
                />
              );
            }
            if (ov.kind === 'line' || ov.kind === 'arrow') {
              return (
                <line
                  key={ov.id}
                  x1={ov.xPct}
                  y1={ov.yPct}
                  x2={ov.xPct + ov.wPct}
                  y2={ov.yPct + ov.hPct}
                  stroke={ov.color || '#1E3A8A'}
                  strokeWidth={(ov.strokeWidth || 2.2) * 0.18}
                  strokeLinecap="round"
                />
              );
            }
            return null;
          })}
        </svg>
      )}

      {/* 3. COUCHES PROPRES SANS CARRÉ NI BORDURE AU REPOS (STYLE WORD) */}
      {pageOverlays.map((ov) => {
        if (ov.kind === 'freehand' || ov.kind === 'line' || ov.kind === 'arrow') return null;
        const isSelected = editable && selectedOverlayId === ov.id;
        const isEditing = editable && editingId === ov.id;
        const scaledFontPx = Math.max(8, (ov.fontSize || 11) * scale);
        const textDecoration = [
          ov.underline ? 'underline' : '',
          ov.strikethrough ? 'line-through' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const isTextKind = ov.kind === 'replace_text' || ov.kind === 'text_box' || ov.kind === 'rect';

        return (
          <div
            key={ov.id}
            data-plume-overlay="true"
            onClick={(e) => {
              if (!editable) return;
              e.stopPropagation();
              onSelectOverlay(ov.id);
              if (isTextKind) setEditingId(ov.id);
            }}
            style={{
              left: `${ov.xPct}%`,
              top: `${ov.yPct}%`,
              width: `${ov.wPct}%`,
              height: ov.kind === 'table' || isTextKind ? 'auto' : `${ov.hPct}%`,
              minHeight: `${ov.hPct}%`,
              backgroundColor:
                ov.kind === 'highlight'
                  ? ov.bgColor || '#FEF08A'
                  : ov.kind === 'replace_text'
                    ? ov.bgColor && ov.bgColor !== 'transparent'
                      ? ov.bgColor
                      : '#FFFFFF'
                    : ov.bgColor && ov.bgColor !== 'transparent'
                      ? ov.bgColor
                      : 'transparent',
              opacity: ov.kind === 'highlight' ? ov.opacity ?? 0.42 : ov.opacity ?? 1,
            }}
            className={`absolute z-20 ${
              editable && !isTextKind ? 'cursor-move' : ''
            } ${
              isSelected && !isTextKind
                ? 'outline-1 outline-blue-500/60 z-30'
                : isEditing
                  ? 'z-30'
                  : ''
            }`}
            onPointerDown={(e) => {
              if (!editable || isTextKind) return;
              e.stopPropagation();
              onSelectOverlay(ov.id);
              dragRef.current = {
                id: ov.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: ov.xPct,
                origY: ov.yPct,
              };
            }}
          >
            {isTextKind &&
              (isEditing ? (
                <textarea
                  autoFocus
                  rows={Math.max(1, (ov.text || '').split('\n').length)}
                  value={ov.text || ''}
                  onChange={(e) => onUpdateOverlay(ov.id, { text: e.target.value })}
                  onBlur={() => {
                    setEditingId(null);
                    if (ov.kind === 'text_box' && !(ov.text || '').trim()) {
                      onDeleteOverlay(ov.id);
                      return;
                    }
                    // Si l'utilisateur a cliqué sur une ligne PDF sans la modifier ni la formater,
                    // retirer le calque inutile pour préserver le rendu vectoriel net d'origine
                    if (
                      ov.kind === 'replace_text' &&
                      ov.createdBy === 'user' &&
                      ov.findText &&
                      (ov.text || '').trim() === ov.findText.trim() &&
                      !ov.bold &&
                      !ov.italic &&
                      !ov.underline &&
                      !ov.strikethrough &&
                      (!ov.color || ov.color === '#0F172A') &&
                      (!ov.bgColor || ov.bgColor === '#FFFFFF')
                    ) {
                      onDeleteOverlay(ov.id);
                    }
                  }}
                  placeholder="Écrivez ici…"
                  style={{
                    fontFamily: ov.fontFamily || defaultFontFamily,
                    fontSize: `${scaledFontPx}px`,
                    color: ov.color || '#0F172A',
                    fontWeight: ov.bold ? 700 : 400,
                    fontStyle: ov.italic ? 'italic' : 'normal',
                    textDecoration: textDecoration || undefined,
                    textAlign: ov.align || 'left',
                  }}
                  className="w-full resize-none bg-transparent px-0.5 py-0 leading-snug focus:outline-none caret-blue-600"
                />
              ) : (
                <div
                  style={{
                    fontFamily: ov.fontFamily || defaultFontFamily,
                    fontSize: `${scaledFontPx}px`,
                    color: ov.color || '#0F172A',
                    fontWeight: ov.bold ? 700 : 400,
                    fontStyle: ov.italic ? 'italic' : 'normal',
                    textDecoration: textDecoration || undefined,
                    textAlign: ov.align || 'left',
                  }}
                  className="w-full px-0.5 py-0 leading-snug whitespace-pre-wrap break-words"
                >
                  {ov.text || ''}
                </div>
              ))}

            {ov.kind === 'image' && ov.imageUrl && (
              <img
                src={ov.imageUrl}
                alt={ov.caption || 'Visuel inséré'}
                draggable={false}
                className="w-full h-full object-contain pointer-events-none"
              />
            )}

            {ov.kind === 'table' && ov.table && (
              <div className="w-full bg-white overflow-hidden border border-slate-300">
                <table
                  className="w-full border-collapse text-left"
                  style={{ fontSize: `${Math.max(8, 9.5 * scale)}px`, fontFamily: ov.fontFamily || 'Calibri' }}
                >
                  <thead>
                    <tr style={{ backgroundColor: ov.borderColor || '#1E3A8A', color: '#FFFFFF' }}>
                      {ov.table.headers.map((h, i) => (
                        <th key={i} className="px-2 py-1 font-semibold border border-white/20">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ov.table.rows.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-2 py-1 text-slate-800 border border-slate-200">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
