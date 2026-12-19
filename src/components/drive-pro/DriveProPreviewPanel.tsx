import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  History,
  Info,
  Loader2,
  RotateCcw,
  RotateCw,
  Share2,
  Star,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { renderAsync } from 'docx-preview';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import { DriveProAPI } from '../../services/driveProApi';
import { DriveProFileIcon } from './DriveProFileIcons';
import {
  DriveProFile,
  DriveProFileDetails,
  formatDriveBytes,
  formatDriveDateTime,
} from './types';

type PreviewKind =
  | 'pdf'
  | 'image'
  | 'text'
  | 'csv'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'audio'
  | 'video'
  | 'unsupported';

function detectPreviewKind(extension: string, mimeType: string): PreviewKind {
  const ext = String(extension || '').toLowerCase();
  const mime = String(mimeType || '').toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'avif', 'bmp'].includes(ext) || mime.startsWith('image/')) {
    return 'image';
  }
  if (ext === 'csv') return 'csv';
  if (['txt', 'md', 'json', 'ts', 'tsx', 'js', 'jsx', 'css', 'html', 'xml', 'yml', 'yaml', 'sql', 'py', 'log'].includes(ext) || mime.startsWith('text/')) {
    return 'text';
  }
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx';
  if (ext === 'pptx') return 'pptx';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext) || mime.startsWith('audio/')) return 'audio';
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext) || mime.startsWith('video/')) return 'video';
  return 'unsupported';
}

function parseCsvRows(text: string): string[][] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 300);
  const sep = lines[0]?.includes(';') && !lines[0]?.includes(',') ? ';' : ',';
  return lines.map((line) => line.split(sep).map((cell) => cell.replace(/^"|"$/g, '').trim()));
}

export const DriveProPreviewPanel: React.FC<{
  file: DriveProFile | null;
  initialShowDetails?: boolean;
  onClose: () => void;
  onDownload: (file: DriveProFile, versionId?: string) => void;
  onShare: (file: DriveProFile) => void;
  onToggleFavorite: (file: DriveProFile) => void;
  onDelete: (file: DriveProFile) => void;
  onVersionRestored: () => void;
}> = ({
  file,
  initialShowDetails = false,
  onClose,
  onDownload,
  onShare,
  onToggleFavorite,
  onDelete,
  onVersionRestored,
}) => {
  const [showInspector, setShowInspector] = useState(initialShowDetails);
  const [inspectorTab, setInspectorTab] = useState<'details' | 'versions'>('details');
  const [details, setDetails] = useState<DriveProFileDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // États spécifiques par format
  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotation, setImgRotation] = useState(0);
  const [textContent, setTextContent] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [xlsxSheets, setXlsxSheets] = useState<Record<string, any[][]>>({});
  const [activeSheet, setActiveSheet] = useState('');
  const [pptxSlides, setPptxSlides] = useState<Array<{ num: number; texts: string[] }>>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);

  const docxHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShowInspector(initialShowDetails);
  }, [initialShowDetails, file?.id]);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, onClose]);

  const loadDetails = async (fileId: string) => {
    setDetailsLoading(true);
    try {
      const res = await DriveProAPI.getFileDetails(fileId);
      setDetails(res);
    } catch {
      // ignore
    } finally {
      setDetailsLoading(false);
    }
  };

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let createdBlobUrl: string | null = null;

    setSignedUrl(null);
    setBlobUrl(null);
    setPreviewError(null);
    setTextContent('');
    setXlsxSheets({});
    setActiveSheet('');
    setPptxSlides([]);
    setActiveSlideIdx(0);
    setImgZoom(1);
    setImgRotation(0);

    void loadDetails(file.id);

    const kind = detectPreviewKind(file.extension, file.mimeType);
    if (kind === 'unsupported') {
      setLoadingPreview(false);
      return;
    }

    const loadContent = async () => {
      setLoadingPreview(true);
      try {
        const signed = await DriveProAPI.getSignedUrl(file.id, { download: false });
        if (cancelled) return;
        setSignedUrl(signed.url);

        if (kind === 'image' || kind === 'audio' || kind === 'video') {
          setLoadingPreview(false);
          return;
        }

        const resp = await fetch(signed.url);
        if (!resp.ok) throw new Error(`Impossible de charger le fichier (HTTP ${resp.status}).`);
        const buf = await resp.arrayBuffer();
        if (cancelled) return;

        if (kind === 'pdf') {
          const blob = new Blob([buf], { type: 'application/pdf' });
          createdBlobUrl = URL.createObjectURL(blob);
          setBlobUrl(createdBlobUrl);
        } else if (kind === 'text' || kind === 'csv') {
          const decoded = new TextDecoder('utf-8', { fatal: false }).decode(buf);
          setTextContent(decoded.slice(0, 400_000));
        } else if (kind === 'docx') {
          setLoadingPreview(false);
          requestAnimationFrame(async () => {
            if (cancelled || !docxHostRef.current) return;
            try {
              docxHostRef.current.innerHTML = '';
              await renderAsync(buf, docxHostRef.current, undefined, {
                inWrapper: true,
                ignoreWidth: false,
                ignoreHeight: false,
              });
            } catch {
              if (!cancelled) setPreviewError('Aperçu Word indisponible pour ce document. Téléchargez-le pour l’ouvrir.');
            }
          });
          return;
        } else if (kind === 'xlsx') {
          const wb = XLSX.read(buf, { type: 'array' });
          const sheetsMap: Record<string, any[][]> = {};
          for (const name of wb.SheetNames) {
            const ws = wb.Sheets[name];
            sheetsMap[name] = (XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][]).slice(0, 300);
          }
          setXlsxSheets(sheetsMap);
          setActiveSheet(wb.SheetNames[0] || '');
        } else if (kind === 'pptx') {
          const zip = await JSZip.loadAsync(buf);
          const slideFiles = Object.keys(zip.files)
            .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
            .sort((a, b) => {
              const na = Number(/slide(\d+)\.xml/i.exec(a)?.[1] || 0);
              const nb = Number(/slide(\d+)\.xml/i.exec(b)?.[1] || 0);
              return na - nb;
            });
          const slides: Array<{ num: number; texts: string[] }> = [];
          for (let i = 0; i < slideFiles.length; i++) {
            const xml = await zip.files[slideFiles[i]].async('text');
            const matches = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g))
              .map((m) =>
                m[1]
                  .replace(/&amp;/g, '&')
                  .replace(/&lt;/g, '<')
                  .replace(/&gt;/g, '>')
                  .replace(/&quot;/g, '"')
                  .trim()
              )
              .filter(Boolean);
            slides.push({ num: i + 1, texts: matches });
          }
          setPptxSlides(slides);
          setActiveSlideIdx(0);
        }
      } catch (err: any) {
        if (!cancelled) setPreviewError(err?.message || 'Erreur lors du chargement de l’aperçu.');
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    };

    void loadContent();

    return () => {
      cancelled = true;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [file?.id, file?.versionId]);

  if (!file) return null;

  const kind = detectPreviewKind(file.extension, file.mimeType);
  const canRestore = details?.file.role === 'owner' || details?.file.role === 'editor';

  const handleRestoreVersion = async (versionId: string) => {
    setRestoringVersionId(versionId);
    try {
      await DriveProAPI.restoreFileVersion(file.id, versionId);
      await loadDetails(file.id);
      onVersionRestored();
    } finally {
      setRestoringVersionId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[92] bg-black/80 flex flex-col">
      {/* Barre supérieure du panneau de prévisualisation */}
      <header className="h-14 px-4 bg-[#121826] border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <DriveProFileIcon extension={file.extension} mimeType={file.mimeType} size={28} className="shrink-0" />
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold text-[#F3F6FB] truncate">{file.name}</h2>
            <p className="text-[11px] text-[#7C8BA3] truncate">
              {formatDriveBytes(file.sizeBytes)} · v{file.versionNumber || 1} · {formatDriveDateTime(file.updatedAt)} · Lecture seule
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onDownload(file)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-[#F97316] hover:bg-[#FB923C] text-white text-[12px] font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Télécharger</span>
          </button>
          {file.role === 'owner' && (
            <button
              type="button"
              onClick={() => onShare(file)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-[#151D2C] hover:bg-[#1F2A40] border border-white/[0.08] text-[#F3F6FB] text-[12px] cursor-pointer"
              title="Partager"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Partager</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleFavorite(file)}
            className="p-2 rounded-xl bg-[#151D2C] hover:bg-[#1F2A40] border border-white/[0.08] text-[#F3F6FB] cursor-pointer"
            title={file.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          >
            <Star className={`w-3.5 h-3.5 ${file.isFavorite ? 'text-[#F4B94F] fill-[#F4B94F]' : 'text-[#9CA9BE]'}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border text-[12px] cursor-pointer ${
              showInspector
                ? 'bg-[#F97316]/20 border-orange-500/60 text-[#F3F6FB]'
                : 'bg-[#151D2C] border-white/[0.08] text-[#CBD5E1] hover:bg-[#1F2A40]'
            }`}
            title="Détails & Versions"
          >
            <Info className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Détails</span>
          </button>
          {file.role === 'owner' && (
            <button
              type="button"
              onClick={() => {
                onDelete(file);
                onClose();
              }}
              className="p-2 rounded-xl bg-[#151D2C] hover:bg-[#E85E55]/20 border border-white/[0.08] text-[#FCA5A5] cursor-pointer"
              title="Mettre à la corbeille"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l'aperçu"
            className="p-2 rounded-xl bg-[#0F1420] hover:bg-[#232F46] text-[#CBD5E1] cursor-pointer ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Corps : Aperçu + Tiroir Détails & Versions */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 bg-[#0B0F17] flex flex-col overflow-hidden relative">
          {loadingPreview ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[#9CA9BE]">
              <Loader2 className="w-7 h-7 animate-spin text-orange-400" />
              <span className="text-[13px]">Chargement sécurisé de l’aperçu…</span>
            </div>
          ) : previewError ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
              <DriveProFileIcon extension={file.extension} mimeType={file.mimeType} size={56} className="mb-4" />
              <p className="text-[13.5px] text-[#FCA5A5] mb-4">{previewError}</p>
              <button
                type="button"
                onClick={() => onDownload(file)}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#F97316] hover:bg-[#FB923C] text-white text-[13px] font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger le fichier original</span>
              </button>
            </div>
          ) : kind === 'pdf' && blobUrl ? (
            <iframe
              src={blobUrl}
              title={file.name}
              className="w-full h-full border-0 bg-[#0F1B23]"
            />
          ) : kind === 'image' && signedUrl ? (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex items-center justify-center gap-2 py-2 bg-[#0F1420] border-b border-white/[0.08]">
                <button type="button" onClick={() => setImgZoom((z) => Math.max(0.25, z - 0.25))} className="p-1.5 rounded bg-[#151D2C] text-[#F3F6FB] hover:bg-[#232F46] cursor-pointer" title="Zoom -">
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-[12px] text-[#9CA9BE] w-12 text-center">{Math.round(imgZoom * 100)}%</span>
                <button type="button" onClick={() => setImgZoom((z) => Math.min(4, z + 0.25))} className="p-1.5 rounded bg-[#151D2C] text-[#F3F6FB] hover:bg-[#232F46] cursor-pointer" title="Zoom +">
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => setImgRotation((r) => (r + 90) % 360)} className="p-1.5 rounded bg-[#151D2C] text-[#F3F6FB] hover:bg-[#232F46] cursor-pointer" title="Pivoter">
                  <RotateCw className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-auto flex items-center justify-center p-6">
                <img
                  src={signedUrl}
                  alt={file.name}
                  style={{ transform: `scale(${imgZoom}) rotate(${imgRotation}deg)` }}
                  className="max-w-full max-h-full object-contain transition-transform duration-150 rounded shadow-2xl"
                />
              </div>
            </div>
          ) : kind === 'csv' ? (
            <div className="flex-1 overflow-auto p-4">
              <div className="rounded-2xl bg-[#121826] border border-white/[0.08] overflow-x-auto">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <tbody>
                    {parseCsvRows(textContent).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className={
                          rIdx === 0
                            ? 'bg-[#0F1420] font-semibold text-[#F3F6FB] border-b border-white/[0.08]'
                            : 'border-b border-white/[0.08]/50 text-[#CBD5E1] hover:bg-[#151D2C]'
                        }
                      >
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 whitespace-nowrap">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : kind === 'text' ? (
            <div className="flex-1 flex flex-col overflow-hidden p-4">
              <div className="flex justify-end mb-2">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(textContent).catch(() => {});
                    setCopiedText(true);
                    setTimeout(() => setCopiedText(false), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-[#151D2C] border border-white/[0.08] text-[12px] text-[#F3F6FB] cursor-pointer"
                >
                  {copiedText ? <Check className="w-3.5 h-3.5 text-[#18C76A]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedText ? 'Copié' : 'Copier le texte'}</span>
                </button>
              </div>
              <pre className="flex-1 overflow-auto rounded-2xl bg-[#111D26] border border-white/[0.08] p-4 text-[12.5px] leading-relaxed text-[#F3F6FB] font-mono whitespace-pre-wrap break-words">
                {textContent}
              </pre>
            </div>
          ) : kind === 'docx' ? (
            <div className="flex-1 overflow-auto p-4 bg-[#0B0F17]">
              <div ref={docxHostRef} className="max-w-4xl mx-auto bg-white text-black rounded-2xl shadow-xl p-4 min-h-[300px]" />
            </div>
          ) : kind === 'xlsx' ? (
            <div className="flex-1 flex flex-col overflow-hidden p-4">
              {Object.keys(xlsxSheets).length > 1 && (
                <div className="flex items-center gap-1.5 mb-3 overflow-x-auto pb-1">
                  {Object.keys(xlsxSheets).map((sheetName) => (
                    <button
                      key={sheetName}
                      type="button"
                      onClick={() => setActiveSheet(sheetName)}
                      className={`px-3 py-1.5 rounded text-[12px] font-medium shrink-0 cursor-pointer ${
                        activeSheet === sheetName
                          ? 'bg-[#18C76A] text-[#0E1E16]'
                          : 'bg-[#121826] text-[#9CA9BE] border border-white/[0.08] hover:text-[#F3F6FB]'
                      }`}
                    >
                      {sheetName}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex-1 overflow-auto rounded-2xl bg-[#121826] border border-white/[0.08]">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <tbody>
                    {(xlsxSheets[activeSheet] || []).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className={
                          rIdx === 0
                            ? 'bg-[#0F1420] font-semibold text-[#F3F6FB] border-b border-white/[0.08]'
                            : 'border-b border-white/[0.08]/50 text-[#CBD5E1]'
                        }
                      >
                        {(Array.isArray(row) ? row : []).map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 border-r border-white/[0.08]/40 whitespace-nowrap">
                            {cell !== undefined && cell !== null ? String(cell) : ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : kind === 'pptx' ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6">
              {pptxSlides.length > 0 ? (
                <div className="w-full max-w-3xl">
                  <div className="rounded-2xl bg-[#121826] border border-white/[0.08] p-8 min-h-[320px] flex flex-col justify-center space-y-3 shadow-xl">
                    <div className="text-[11px] uppercase tracking-wider text-[#F28C38] font-semibold">
                      Diapositive {pptxSlides[activeSlideIdx]?.num} / {pptxSlides.length}
                    </div>
                    {(pptxSlides[activeSlideIdx]?.texts || []).length > 0 ? (
                      pptxSlides[activeSlideIdx].texts.map((t, i) => (
                        <p
                          key={i}
                          className={
                            i === 0
                              ? 'text-[20px] font-semibold text-[#F3F6FB]'
                              : 'text-[14px] text-[#CBD5E1] leading-relaxed'
                          }
                        >
                          {t}
                        </p>
                      ))
                    ) : (
                      <p className="text-[13px] text-[#7C8BA3]">Diapositive visuelle sans texte extractible.</p>
                    )}
                  </div>
                  <div className="flex items-center justify-center gap-3 mt-4">
                    <button
                      type="button"
                      disabled={activeSlideIdx === 0}
                      onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded bg-[#151D2C] border border-white/[0.08] text-[12px] text-[#F3F6FB] disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" /> Précédente
                    </button>
                    <span className="text-[12px] text-[#9CA9BE]">
                      {activeSlideIdx + 1} / {pptxSlides.length}
                    </span>
                    <button
                      type="button"
                      disabled={activeSlideIdx >= pptxSlides.length - 1}
                      onClick={() => setActiveSlideIdx((i) => Math.min(pptxSlides.length - 1, i + 1))}
                      className="inline-flex items-center gap-1 h-8 px-3 rounded bg-[#151D2C] border border-white/[0.08] text-[12px] text-[#F3F6FB] disabled:opacity-40 cursor-pointer"
                    >
                      Suivante <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[13px] text-[#9CA9BE]">Aucune diapositive lisible. Téléchargez la présentation pour l’ouvrir.</p>
              )}
            </div>
          ) : kind === 'audio' && signedUrl ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 gap-5">
              <DriveProFileIcon extension={file.extension} mimeType={file.mimeType} size={64} />
              <audio src={signedUrl} controls className="w-full max-w-md" />
            </div>
          ) : kind === 'video' && signedUrl ? (
            <div className="flex-1 flex items-center justify-center p-4 bg-black">
              <video src={signedUrl} controls className="max-w-full max-h-full rounded shadow-2xl" />
            </div>
          ) : (
            /* Format non prévisualisable : affichage honnête + métadonnées + Télécharger */
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto">
              <DriveProFileIcon extension={file.extension} mimeType={file.mimeType} size={64} className="mb-4" />
              <h3 className="text-[16px] font-semibold text-[#F3F6FB]">{file.name}</h3>
              <p className="text-[13px] text-[#9CA9BE] mt-1.5 leading-relaxed">
                L’aperçu intégré n’est pas disponible pour le format <strong className="text-[#F3F6FB]">.{(file.extension || 'inconnu').toUpperCase()}</strong> ({file.mimeType}).
              </p>
              <p className="text-[12px] text-[#7C8BA3] mt-1">
                Taille : {formatDriveBytes(file.sizeBytes)} · Modifié le {formatDriveDateTime(file.updatedAt)}
              </p>
              <button
                type="button"
                onClick={() => onDownload(file)}
                className="mt-5 inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#F97316] hover:bg-[#FB923C] text-white text-[13px] font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Télécharger le fichier</span>
              </button>
            </div>
          )}
        </div>

        {/* Tiroir droit : Détails complets & Historique des versions */}
        {showInspector && (
          <aside className="w-80 max-w-[90vw] bg-[#121826] border-l border-white/[0.08] flex flex-col shrink-0">
            <div className="flex border-b border-white/[0.08] px-4 pt-2 gap-4 bg-[#0F1420]">
              <button
                type="button"
                onClick={() => setInspectorTab('details')}
                className={`pb-2.5 text-[12px] font-medium border-b-2 cursor-pointer inline-flex items-center gap-1.5 ${
                  inspectorTab === 'details'
                    ? 'border-orange-500 text-[#F3F6FB]'
                    : 'border-transparent text-[#7C8BA3] hover:text-[#F3F6FB]'
                }`}
              >
                <Info className="w-3.5 h-3.5" />
                <span>Détails</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('versions')}
                className={`pb-2.5 text-[12px] font-medium border-b-2 cursor-pointer inline-flex items-center gap-1.5 ${
                  inspectorTab === 'versions'
                    ? 'border-orange-500 text-[#F3F6FB]'
                    : 'border-transparent text-[#7C8BA3] hover:text-[#F3F6FB]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Versions ({details?.versions.length || file.versionNumber || 1})</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 text-[12.5px]">
              {detailsLoading && !details ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-orange-400" />
                </div>
              ) : inspectorTab === 'details' ? (
                <dl className="space-y-3">
                  <div>
                    <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Emplacement</dt>
                    <dd className="text-[#F3F6FB] mt-0.5 break-words">{details?.file.locationPath || 'Files'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Type MIME / Extension</dt>
                    <dd className="text-[#F3F6FB] mt-0.5 break-all">
                      .{(file.extension || '—').toUpperCase()} · {file.mimeType}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Taille exacte</dt>
                    <dd className="text-[#F3F6FB] mt-0.5">
                      {formatDriveBytes(file.sizeBytes)} ({file.sizeBytes.toLocaleString('fr-FR')} octets)
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Propriétaire & Droits</dt>
                    <dd className="text-[#F3F6FB] mt-0.5">
                      {details?.file.owner.name || file.ownerName} ·{' '}
                      <span className="text-orange-400">
                        {file.role === 'owner' ? 'Propriétaire' : file.role === 'editor' ? 'Éditeur' : 'Lecteur'}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Créé le</dt>
                    <dd className="text-[#CBD5E1] mt-0.5">{formatDriveDateTime(file.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Dernière modification</dt>
                    <dd className="text-[#CBD5E1] mt-0.5">{formatDriveDateTime(file.updatedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Version active</dt>
                    <dd className="text-[#F3F6FB] mt-0.5">Version {details?.file.versionNumber || file.versionNumber || 1}</dd>
                  </div>
                  {(details?.file.checksum || file.checksum) && (
                    <div>
                      <dt className="text-[11px] text-[#7C8BA3] uppercase tracking-wider">Empreinte SHA-256</dt>
                      <dd className="text-[11px] font-mono text-[#9CA9BE] mt-0.5 break-all bg-[#0B0F17] p-2 rounded border border-white/[0.08]">
                        {details?.file.checksum || file.checksum}
                      </dd>
                    </div>
                  )}
                </dl>
              ) : (
                <div className="space-y-2.5">
                  {(details?.versions || []).length === 0 ? (
                    <p className="text-[#7C8BA3]">Une seule version enregistrée.</p>
                  ) : (
                    details!.versions.map((v) => (
                      <div
                        key={v.id}
                        className={`p-3 rounded-xl border ${
                          v.isCurrent
                            ? 'bg-[#F97316]/12 border-orange-500/50'
                            : 'bg-[#0F1420] border-white/[0.08]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#F3F6FB]">Version {v.versionNumber}</span>
                          {v.isCurrent && (
                            <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#18C76A]/20 text-[#18C76A] font-medium">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#7C8BA3] mt-1">
                          {formatDriveBytes(v.sizeBytes)} · {formatDriveDateTime(v.createdAt)}
                        </div>
                        <div className="flex items-center gap-2 mt-2.5">
                          <button
                            type="button"
                            onClick={() => onDownload(file, v.id)}
                            className="inline-flex items-center gap-1 text-[11.5px] text-orange-400 hover:underline cursor-pointer"
                          >
                            <Download className="w-3 h-3" /> Télécharger
                          </button>
                          {!v.isCurrent && canRestore && (
                            <button
                              type="button"
                              disabled={restoringVersionId === v.id}
                              onClick={() => handleRestoreVersion(v.id)}
                              className="inline-flex items-center gap-1 text-[11.5px] text-[#F4B94F] hover:underline disabled:opacity-50 cursor-pointer"
                            >
                              {restoringVersionId === v.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3 h-3" />
                              )}
                              Restaurer
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
