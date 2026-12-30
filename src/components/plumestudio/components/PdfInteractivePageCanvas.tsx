import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Bold, Check, GripHorizontal, Trash2 } from 'lucide-react';
import type { PdfOverlayItem } from '../types/studio';
import { PdfPageCanvas } from './PdfPageCanvas';

export type PdfDrawTool = 'select' | 'write' | 'replace' | 'draw' | 'highlight' | 'rect' | 'arrow';

interface PdfInteractivePageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  sectionTitle?: string;
  scale: number;
  lazy?: boolean;
  editable: boolean;
  activeTool: PdfDrawTool;
  activeColor: string;
  activeBgColor: string;
  activeFontSize: number;
  overlays: PdfOverlayItem[];
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onAddOverlay: (item: PdfOverlayItem) => void;
  onUpdateOverlay: (id: string, patch: Partial<PdfOverlayItem>) => void;
  onDeleteOverlay: (id: string) => void;
  onVisible?: (pageNumber: number) => void;
  onPageDimensions?: (dims: { width: number; height: number }) => void;
}

const QUICK_COLORS = ['#0F172A', '#1E3A8A', '#DC2626', '#15803D', '#EA580C', '#7C3AED'];

export function PdfInteractivePageCanvas({
  pdfDoc,
  pageNumber,
  sectionTitle,
  scale,
  lazy = false,
  editable,
  activeTool,
  activeColor,
  activeBgColor,
  activeFontSize,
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
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [draftPoints, setDraftPoints] = useState<Array<{ xPct: number; yPct: number }>>([]);
  const [draftBox, setDraftBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const pageOverlays = overlays.filter((o) => o.page === pageNumber);

  // Stop inline text edit if overlay deselected
  useEffect(() => {
    if (editingTextId && selectedOverlayId !== editingTextId) {
      setEditingTextId(null);
    }
  }, [editingTextId, selectedOverlayId]);

  const toPct = (clientX: number, clientY: number): { xPct: number; yPct: number } | null => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    return { xPct: Number(xPct.toFixed(2)), yPct: Number(yPct.toFixed(2)) };
  };

  // Drag / Resize window listeners
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      const el = stageRef.current;
      if (!ds || !el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = ((e.clientX - ds.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - ds.startClientY) / rect.height) * 100;
      if (ds.mode === 'move') {
        onUpdateOverlay(ds.id, {
          xPct: Number(Math.max(0, Math.min(96, ds.origX + dxPct)).toFixed(2)),
          yPct: Number(Math.max(0, Math.min(96, ds.origY + dyPct)).toFixed(2)),
        });
      } else {
        onUpdateOverlay(ds.id, {
          wPct: Number(Math.max(4, Math.min(100 - ds.origX, ds.origW + dxPct)).toFixed(2)),
          hPct: Number(Math.max(2, Math.min(100 - ds.origY, ds.origH + dyPct)).toFixed(2)),
        });
      }
    };
    const onUp = () => {
      dragStateRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onUpdateOverlay]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    if ((e.target as HTMLElement).closest('[data-plume-overlay="true"]')) return;

    const pt = toPct(e.clientX, e.clientY);
    if (!pt) return;

    if (activeTool === 'select') {
      onSelectOverlay(null);
      return;
    }

    if (activeTool === 'write') {
      e.preventDefault();
      const id = `ov_txt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const item: PdfOverlayItem = {
        id,
        page: pageNumber,
        kind: 'text_box',
        xPct: Math.min(72, pt.xPct),
        yPct: Math.min(92, pt.yPct),
        wPct: 28,
        hPct: 5.5,
        text: 'Nouveau texte…',
        fontSize: activeFontSize,
        color: activeColor,
        bgColor: activeBgColor === '#FFFFFF' ? '#FFFFFF' : activeBgColor,
        borderColor: '#94A3B8',
        borderWidth: 1,
        createdBy: 'user',
      };
      onAddOverlay(item);
      onSelectOverlay(id);
      setEditingTextId(id);
      return;
    }

    if (activeTool === 'replace') {
      // Si l'utilisateur clique sur un span de texte du PDF, on couvre exactement ce span !
      const targetEl = e.target as HTMLElement | null;
      const stageRect = stageRef.current?.getBoundingClientRect();
      if (targetEl && stageRect && targetEl.tagName === 'SPAN' && targetEl.closest('.doc-selectable-text')) {
        e.preventDefault();
        const sr = targetEl.getBoundingClientRect();
        const rawText = (targetEl.textContent || '').trim();
        const xPct = Math.max(0, ((sr.left - stageRect.left - 3) / stageRect.width) * 100);
        const yPct = Math.max(0, ((sr.top - stageRect.top - 2) / stageRect.height) * 100);
        const wPct = Math.max(8, Math.min(96 - xPct, ((sr.width + 14) / stageRect.width) * 100));
        const hPct = Math.max(2.2, Math.min(40, ((sr.height + 6) / stageRect.height) * 100));
        const computedFs = parseFloat(window.getComputedStyle(targetEl).fontSize || '12') / Math.max(0.5, scale);
        const id = `ov_rep_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        onAddOverlay({
          id,
          page: pageNumber,
          kind: 'replace_text',
          xPct: Number(xPct.toFixed(2)),
          yPct: Number(yPct.toFixed(2)),
          wPct: Number(wPct.toFixed(2)),
          hPct: Number(hPct.toFixed(2)),
          findText: rawText,
          text: rawText || 'Texte corrigé',
          fontSize: Math.max(8, Math.min(26, Math.round(computedFs))),
          color: '#0F172A',
          bgColor: '#FFFFFF',
          createdBy: 'user',
        });
        onSelectOverlay(id);
        setEditingTextId(id);
        return;
      }
      // Sinon, tracer un rectangle de masquage + remplacement
      e.preventDefault();
      setDraftBox({ x0: pt.xPct, y0: pt.yPct, x1: pt.xPct, y1: pt.yPct });
      return;
    }

    if (activeTool === 'draw') {
      e.preventDefault();
      setDraftPoints([pt]);
      return;
    }

    if (activeTool === 'highlight' || activeTool === 'rect' || activeTool === 'arrow') {
      e.preventDefault();
      setDraftBox({ x0: pt.xPct, y0: pt.yPct, x1: pt.xPct, y1: pt.yPct });
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    if (draftPoints.length > 0) {
      const pt = toPct(e.clientX, e.clientY);
      if (pt) {
        setDraftPoints((prev) => {
          const last = prev[prev.length - 1];
          if (last && Math.hypot(last.xPct - pt.xPct, last.yPct - pt.yPct) < 0.35) return prev;
          return [...prev, pt];
        });
      }
      return;
    }
    if (draftBox) {
      const pt = toPct(e.clientX, e.clientY);
      if (pt) setDraftBox((prev) => (prev ? { ...prev, x1: pt.xPct, y1: pt.yPct } : null));
    }
  };

  const handleStagePointerUp = () => {
    if (!editable) return;
    if (draftPoints.length >= 2) {
      const xs = draftPoints.map((p) => p.xPct);
      const ys = draftPoints.map((p) => p.yPct);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      const maxX = Math.max(...xs);
      const maxY = Math.max(...ys);
      const id = `ov_draw_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      onAddOverlay({
        id,
        page: pageNumber,
        kind: 'freehand',
        xPct: minX,
        yPct: minY,
        wPct: Math.max(1, maxX - minX),
        hPct: Math.max(1, maxY - minY),
        points: draftPoints,
        color: activeColor,
        strokeWidth: 2.5,
        createdBy: 'user',
      });
      setDraftPoints([]);
      return;
    }
    setDraftPoints([]);

    if (draftBox) {
      const xPct = Math.min(draftBox.x0, draftBox.x1);
      const yPct = Math.min(draftBox.y0, draftBox.y1);
      const wPct = Math.max(3, Math.abs(draftBox.x1 - draftBox.x0));
      const hPct = Math.max(2, Math.abs(draftBox.y1 - draftBox.y0));
      const id = `ov_${activeTool}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

      if (activeTool === 'replace') {
        onAddOverlay({
          id,
          page: pageNumber,
          kind: 'replace_text',
          xPct,
          yPct,
          wPct: Math.max(14, wPct),
          hPct: Math.max(3, hPct),
          text: 'Texte modifié',
          fontSize: activeFontSize,
          color: activeColor,
          bgColor: '#FFFFFF',
          createdBy: 'user',
        });
        onSelectOverlay(id);
        setEditingTextId(id);
      } else if (activeTool === 'highlight') {
        onAddOverlay({
          id,
          page: pageNumber,
          kind: 'highlight',
          xPct,
          yPct,
          wPct,
          hPct: Math.max(2.2, hPct),
          bgColor: '#FEF08A',
          opacity: 0.45,
          createdBy: 'user',
        });
        onSelectOverlay(id);
      } else if (activeTool === 'rect') {
        onAddOverlay({
          id,
          page: pageNumber,
          kind: 'rect',
          xPct,
          yPct,
          wPct: Math.max(10, wPct),
          hPct: Math.max(5, hPct),
          bgColor: activeBgColor === '#FFFFFF' ? '#EFF6FF' : activeBgColor,
          borderColor: activeColor,
          borderWidth: 1.5,
          opacity: 0.92,
          createdBy: 'user',
        });
        onSelectOverlay(id);
      } else if (activeTool === 'arrow') {
        onAddOverlay({
          id,
          page: pageNumber,
          kind: 'arrow',
          xPct: draftBox.x0,
          yPct: draftBox.y0,
          wPct: draftBox.x1 - draftBox.x0,
          hPct: draftBox.y1 - draftBox.y0,
          color: activeColor,
          strokeWidth: 2.5,
          createdBy: 'user',
        });
        onSelectOverlay(id);
      }
      setDraftBox(null);
    }
  };

  const cursorClass = !editable
    ? ''
    : activeTool === 'write' || activeTool === 'replace'
      ? 'cursor-text'
      : activeTool !== 'select'
        ? 'cursor-crosshair'
        : '';

  return (
    <div
      ref={stageRef}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      className={`relative inline-block select-none ${cursorClass}`}
    >
      {/* 1. VRAIE PAGE PDF 100 % FIDÈLE (jamais altérée) */}
      <PdfPageCanvas
        pdfDoc={pdfDoc}
        pageNumber={pageNumber}
        sectionTitle={sectionTitle}
        scale={scale}
        lazy={lazy}
        onVisible={onVisible}
        onPageDimensions={onPageDimensions}
      />

      {/* 2. COUCHE VECTORIELLE SVG POUR DESSINS LIBRES & FLÈCHES */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible"
      >
        <defs>
          <marker
            id={`plume-arrow-${pageNumber}`}
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="context-stroke" />
          </marker>
        </defs>

        {pageOverlays.map((ov) => {
          if (ov.kind === 'freehand' && ov.points && ov.points.length >= 2) {
            const pts = ov.points.map((p) => `${p.xPct},${p.yPct}`).join(' ');
            const isSel = editable && selectedOverlayId === ov.id;
            return (
              <polyline
                key={ov.id}
                points={pts}
                fill="none"
                stroke={ov.color || '#1E3A8A'}
                strokeWidth={(ov.strokeWidth || 2.5) * 0.18}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={ov.opacity ?? 1}
                className={editable ? 'pointer-events-auto cursor-pointer' : ''}
                style={isSel ? { filter: 'drop-shadow(0 0 2px #0ea5e9)' } : undefined}
                onClick={(e) => {
                  if (!editable) return;
                  e.stopPropagation();
                  onSelectOverlay(ov.id);
                }}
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
                stroke={ov.color || '#EA580C'}
                strokeWidth={(ov.strokeWidth || 2.5) * 0.18}
                strokeLinecap="round"
                markerEnd={ov.kind === 'arrow' ? `url(#plume-arrow-${pageNumber})` : undefined}
                className={editable ? 'pointer-events-auto cursor-pointer' : ''}
                onClick={(e) => {
                  if (!editable) return;
                  e.stopPropagation();
                  onSelectOverlay(ov.id);
                }}
              />
            );
          }
          return null;
        })}

        {draftPoints.length >= 2 && (
          <polyline
            points={draftPoints.map((p) => `${p.xPct},${p.yPct}`).join(' ')}
            fill="none"
            stroke={activeColor}
            strokeWidth={0.45}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* Aperçu de tracé en cours */}
      {draftBox && (
        <div
          className="pointer-events-none absolute z-30 border-2 border-dashed border-cyan-500 bg-cyan-400/15"
          style={{
            left: `${Math.min(draftBox.x0, draftBox.x1)}%`,
            top: `${Math.min(draftBox.y0, draftBox.y1)}%`,
            width: `${Math.abs(draftBox.x1 - draftBox.x0)}%`,
            height: `${Math.abs(draftBox.y1 - draftBox.y0)}%`,
          }}
        />
      )}

      {/* 3. COUCHES INTERACTIVES HTML (TEXTE, REMPLACEMENT, IMAGES, FORMES, TABLEAUX) */}
      {pageOverlays.map((ov) => {
        if (ov.kind === 'freehand' || ov.kind === 'line' || ov.kind === 'arrow') return null;
        const isSelected = editable && selectedOverlayId === ov.id;
        const isEditing = editable && editingTextId === ov.id;
        const scaledFontPx = Math.max(8, (ov.fontSize || 11) * scale);

        return (
          <div
            key={ov.id}
            data-plume-overlay="true"
            onClick={(e) => {
              if (!editable) return;
              e.stopPropagation();
              onSelectOverlay(ov.id);
            }}
            onDoubleClick={(e) => {
              if (!editable) return;
              if (ov.kind === 'replace_text' || ov.kind === 'text_box' || ov.kind === 'rect') {
                e.stopPropagation();
                onSelectOverlay(ov.id);
                setEditingTextId(ov.id);
              }
            }}
            style={{
              left: `${ov.xPct}%`,
              top: `${ov.yPct}%`,
              width: `${ov.wPct}%`,
              height: ov.kind === 'table' ? 'auto' : `${ov.hPct}%`,
              minHeight: ov.kind === 'table' ? `${ov.hPct}%` : undefined,
              backgroundColor:
                ov.kind === 'highlight'
                  ? ov.bgColor || '#FEF08A'
                  : ov.kind === 'replace_text'
                    ? ov.bgColor || '#FFFFFF'
                    : ov.bgColor && ov.bgColor !== 'transparent'
                      ? ov.bgColor
                      : undefined,
              opacity: ov.kind === 'highlight' ? ov.opacity ?? 0.45 : ov.opacity ?? 1,
              borderColor: isSelected
                ? '#0284C7'
                : ov.borderColor
                  ? ov.borderColor
                  : 'transparent',
              borderWidth: isSelected ? 1.5 : ov.borderWidth ?? 0,
              borderStyle: isSelected ? 'solid' : ov.borderColor ? 'solid' : 'none',
            }}
            className={`absolute z-20 rounded-[2px] transition-shadow ${
              editable ? 'cursor-move hover:ring-1 hover:ring-sky-400/70' : 'pointer-events-none'
            } ${isSelected ? 'ring-2 ring-sky-500/80 shadow-md z-30' : ''}`}
            onPointerDown={(e) => {
              if (!editable || isEditing) return;
              if ((e.target as HTMLElement).closest('button, textarea, input')) return;
              e.stopPropagation();
              onSelectOverlay(ov.id);
              dragStateRef.current = {
                mode: 'move',
                id: ov.id,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: ov.xPct,
                origY: ov.yPct,
                origW: ov.wPct,
                origH: ov.hPct,
              };
            }}
          >
            {/* Contenu selon le type d'overlay */}
            {(ov.kind === 'replace_text' || ov.kind === 'text_box' || ov.kind === 'rect') && (
              isEditing ? (
                <textarea
                  autoFocus
                  value={ov.text || ''}
                  onChange={(e) => onUpdateOverlay(ov.id, { text: e.target.value })}
                  onBlur={() => setEditingTextId(null)}
                  style={{
                    fontSize: `${scaledFontPx}px`,
                    color: ov.color || '#0F172A',
                    fontWeight: ov.bold ? 700 : 400,
                    fontStyle: ov.italic ? 'italic' : 'normal',
                    textAlign: ov.align || 'left',
                  }}
                  className="w-full h-full resize-none bg-transparent px-1 py-0.5 leading-snug focus:outline-none"
                />
              ) : (
                <div
                  style={{
                    fontSize: `${scaledFontPx}px`,
                    color: ov.color || '#0F172A',
                    fontWeight: ov.bold ? 700 : 400,
                    fontStyle: ov.italic ? 'italic' : 'normal',
                    textAlign: ov.align || 'left',
                  }}
                  className="w-full h-full px-1 py-0.5 leading-snug whitespace-pre-wrap overflow-hidden break-words"
                >
                  {ov.text || ''}
                </div>
              )
            )}

            {ov.kind === 'image' && ov.imageUrl && (
              <img
                src={ov.imageUrl}
                alt={ov.caption || 'Visuel inséré'}
                draggable={false}
                className="w-full h-full object-contain pointer-events-none"
              />
            )}

            {ov.kind === 'table' && ov.table && (
              <div className="w-full bg-white rounded-[2px] overflow-hidden border border-slate-300 shadow-xs">
                <table className="w-full border-collapse text-left" style={{ fontSize: `${Math.max(8, 9 * scale)}px` }}>
                  <thead>
                    <tr style={{ backgroundColor: ov.borderColor || '#1E3A8A', color: '#FFFFFF' }}>
                      {ov.table.headers.map((h, i) => (
                        <th key={i} className="px-1.5 py-1 font-semibold border border-white/20">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ov.table.rows.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-1.5 py-1 text-slate-800 border border-slate-200">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Barre d'actions flottante + poignée de redimensionnement si sélectionné */}
            {isSelected && (
              <>
                <div
                  className="absolute -top-9 left-0 z-40 flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#0F131B] border border-white/15 shadow-xl text-white whitespace-nowrap"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <GripHorizontal className="w-3 h-3 text-zinc-400" />
                  {(ov.kind === 'replace_text' || ov.kind === 'text_box' || ov.kind === 'rect') && (
                    <>
                      <button
                        type="button"
                        onClick={() => onUpdateOverlay(ov.id, { bold: !ov.bold })}
                        title="Gras"
                        className={`p-1 rounded ${ov.bold ? 'bg-cyan-500/30 text-cyan-200' : 'hover:bg-white/10'}`}
                      >
                        <Bold className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOverlay(ov.id, { fontSize: Math.max(7, (ov.fontSize || 11) - 1) })
                        }
                        title="Réduire la taille"
                        className="px-1 text-[10px] font-mono hover:bg-white/10 rounded"
                      >
                        A-
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOverlay(ov.id, { fontSize: Math.min(36, (ov.fontSize || 11) + 1) })
                        }
                        title="Agrandir la taille"
                        className="px-1 text-[10px] font-mono hover:bg-white/10 rounded"
                      >
                        A+
                      </button>
                      <div className="flex items-center gap-0.5 px-1 border-x border-white/10">
                        {QUICK_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => onUpdateOverlay(ov.id, { color: c })}
                            className="w-3 h-3 rounded-full border border-white/30"
                            style={{ backgroundColor: c }}
                            title={`Couleur ${c}`}
                          />
                        ))}
                      </div>
                      {isEditing && (
                        <button
                          type="button"
                          onClick={() => setEditingTextId(null)}
                          title="Valider le texte"
                          className="p-1 rounded text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteOverlay(ov.id)}
                    title="Supprimer cet élément"
                    className="p-1 rounded text-red-400 hover:bg-red-500/20"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                {/* Poignée de redimensionnement bas-droite */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragStateRef.current = {
                      mode: 'resize',
                      id: ov.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: ov.xPct,
                      origY: ov.yPct,
                      origW: ov.wPct,
                      origH: ov.hPct,
                    };
                  }}
                  title="Redimensionner"
                  className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-sky-500 border-2 border-white shadow cursor-nwse-resize z-40"
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
