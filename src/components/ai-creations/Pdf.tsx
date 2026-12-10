import { useState, useMemo, useCallback } from 'react';
import {
  Printer,
  Download,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Check,
  Loader2,
  FileText,
  BookOpen,
  Sun,
  Moon
} from 'lucide-react';
import { MathText } from '../MathText';
import { exportStudyDocumentPdf } from '../../utils/exportStudyPdf';

const THEME_STORAGE_KEY = 'studycloud-creation-theme';

function normalizePdfPages(data: any, title?: string) {
  if (!data || typeof data !== 'object') {
    return {
      docTitle: title || "Document d'Étude",
      docSubtitle: '',
      objective: '',
      pages: [],
      totalPages: 0
    };
  }

  const pdfDoc =
    data.pdf_document && typeof data.pdf_document === 'object' ? data.pdf_document : data;
  const metadata = pdfDoc.metadata || {};

  const docTitle =
    metadata.title || pdfDoc.title || data.title || title || "DOCUMENT OFFICIEL D'ÉTUDE";
  const docSubtitle = metadata.author
    ? `Auteur : ${metadata.author}${metadata.date ? ` • Date : ${metadata.date}` : ''}`
    : pdfDoc.subtitle || pdfDoc.subject || 'Support de cours et synthèse officielle';
  const objective =
    pdfDoc.objective ||
    pdfDoc.overview ||
    pdfDoc.description ||
    metadata.description ||
    "Comprendre, synthétiser et maîtriser l'ensemble des concepts abordés.";

  const pages: Array<{
    pageNumber: number;
    title: string;
    sections: Array<{ heading: string; body: string; points?: string[] }>;
  }> = [];

  // Cas 1 : Structure par chapitres
  if (Array.isArray(pdfDoc.chapters) && pdfDoc.chapters.length > 0) {
    pdfDoc.chapters.forEach((ch: any, idx: number) => {
      const chapterSections =
        Array.isArray(ch.sections) && ch.sections.length > 0
          ? ch.sections.map((s: any, sIdx: number) => ({
              heading: s.heading || s.title || `Section ${sIdx + 1}`,
              body: s.body || s.content || s.text || '',
              points: Array.isArray(s.points)
                ? s.points
                : Array.isArray(s.bulletPoints)
                ? s.bulletPoints
                : undefined
            }))
          : [
              {
                heading: ch.heading || ch.title || `Chapitre ${idx + 1}`,
                body: ch.content || ch.body || ch.text || '',
                points: Array.isArray(ch.points)
                  ? ch.points
                  : Array.isArray(ch.bulletPoints)
                  ? ch.bulletPoints
                  : undefined
              }
            ];

      pages.push({
        pageNumber: idx + 2,
        title: ch.title || ch.heading || `Chapitre ${idx + 1}`,
        sections: chapterSections
      });
    });
  }
  // Cas 2 : Structure par pages explicites
  else if (Array.isArray(pdfDoc.pages) && pdfDoc.pages.length > 0) {
    pdfDoc.pages.forEach((p: any, idx: number) => {
      pages.push({
        pageNumber: idx + 2,
        title: p.title || p.heading || `Partie ${idx + 1}`,
        sections: Array.isArray(p.sections)
          ? p.sections.map((s: any, sIdx: number) => ({
              heading: s.heading || s.title || `Section ${sIdx + 1}`,
              body:
                s.body ||
                s.content ||
                (Array.isArray(s.content) ? s.content.join('\n\n') : '') ||
                '',
              points: Array.isArray(s.points)
                ? s.points
                : Array.isArray(s.bulletPoints)
                ? s.bulletPoints
                : undefined
            }))
          : [
              {
                heading: p.heading || p.title || `Chapitre ${idx + 1}`,
                body:
                  p.body ||
                  p.content ||
                  (Array.isArray(p.content) ? p.content.join('\n\n') : '') ||
                  ''
              }
            ]
      });
    });
  }
  // Cas 3 : Exercices résolus
  else if (
    Array.isArray(pdfDoc.exercises || pdfDoc.exercices || pdfDoc.questions) &&
    (pdfDoc.exercises || pdfDoc.exercices || pdfDoc.questions).length > 0
  ) {
    const list = pdfDoc.exercises || pdfDoc.exercices || pdfDoc.questions;
    list.forEach((ex: any, idx: number) => {
      const exTitle = ex.title || ex.heading || `Exercice ${idx + 1}`;
      const statement = ex.statement || ex.enonce || ex.question || ex.problem || '';
      const solution = ex.solution || ex.correction || ex.resolution || ex.answer || ex.reponse || '';
      const steps = Array.isArray(ex.steps)
        ? ex.steps
        : Array.isArray(ex.points)
        ? ex.points
        : undefined;
      pages.push({
        pageNumber: pages.length + 2,
        title: exTitle,
        sections: [
          {
            heading: "Énoncé & Données de l'exercice",
            body: statement
          },
          {
            heading: 'Résolution méthodique pas à pas',
            body: solution,
            points: steps
          }
        ].filter((sec) => sec.body || (sec.points && sec.points.length > 0))
      });
    });
  }
  // Cas 4 : Structure par sections séquentielles
  else if (Array.isArray(pdfDoc.sections) && pdfDoc.sections.length > 0) {
    const chunkSize = 2;
    for (let i = 0; i < pdfDoc.sections.length; i += chunkSize) {
      const chunk = pdfDoc.sections.slice(i, i + chunkSize);
      pages.push({
        pageNumber: pages.length + 2,
        title:
          chunk
            .map((c: any) => c.heading || c.title || c.section_title)
            .filter(Boolean)
            .join(' • ') || `Partie ${pages.length + 1}`,
        sections: chunk.map((c: any) => ({
          heading: c.heading || c.title || c.section_title || 'Section',
          body: c.body || c.content || c.text || '',
          points: Array.isArray(c.points)
            ? c.points
            : Array.isArray(c.bulletPoints)
            ? c.bulletPoints
            : undefined
        }))
      });
    }
  }
  // Cas 5 : Texte brut ou markdown
  else if (typeof (pdfDoc.markdown || pdfDoc.text || pdfDoc.content || pdfDoc.body) === 'string') {
    const rawStr = (pdfDoc.markdown || pdfDoc.text || pdfDoc.content || pdfDoc.body || '').trim();
    if (rawStr.length > 20) {
      const parts = rawStr
        .split(/(?=\n#{1,3}\s+|\n\d+[\.\)]\s+)/g)
        .filter((s: string) => s.trim().length > 10);
      const chunkSize = 2;
      for (let i = 0; i < parts.length; i += chunkSize) {
        const chunk = parts.slice(i, i + chunkSize);
        pages.push({
          pageNumber: pages.length + 2,
          title: `Partie ${pages.length + 1}`,
          sections: chunk.map((c: string) => {
            const lines = c.trim().split('\n');
            const heading =
              lines[0]
                .replace(/^#{1,3}\s*|\d+[\.\)]\s*/, '')
                .replace(/^\*{1,2}|\*{1,2}$/g, '')
                .trim() || 'Développement';
            const bodyLines = lines
              .slice(1)
              .filter((l: string) => !l.startsWith('-') && !l.startsWith('*'));
            const bulletLines = lines
              .slice(1)
              .filter((l: string) => l.startsWith('-') || l.startsWith('*'))
              .map((l: string) => l.replace(/^[-*]\s*/, '').trim());
            return {
              heading,
              body: bodyLines.join('\n').trim() || c.trim(),
              points: bulletLines.length > 0 ? bulletLines : undefined
            };
          })
        });
      }
    }
  }

  return {
    docTitle,
    docSubtitle,
    objective,
    pages,
    totalPages: pages.length > 0 ? pages.length + 1 : 0
  };
}

export default function Pdf({ data, title }: { data?: any; title?: string }) {
  const dynamicDoc = useMemo(() => normalizePdfPages(data, title), [data, title]);

  const [zoomLevel, setZoomLevel] = useState(100);
  const [downloaded, setDownloaded] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [activePage, setActivePage] = useState(1);
  const [paperNightMode, setPaperNightMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    }
    return false;
  });
  const [forceWhiteForPdf, setForceWhiteForPdf] = useState(false);

  const isDarkPaper = paperNightMode && !forceWhiteForPdf;

  const jumpToPage = useCallback((pageNum: number) => {
    setActivePage(pageNum);
    document.getElementById(`pdf-page-${pageNum}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const handleDownload = async () => {
    if (!dynamicDoc || dynamicDoc.pages.length === 0 || isExporting) return;
    const prevZoom = zoomLevel;
    setIsExporting(true);
    try {
      setZoomLevel(100);
      if (paperNightMode) setForceWhiteForPdf(true);
      await new Promise((r) => setTimeout(r, 120));
      await exportStudyDocumentPdf(dynamicDoc);
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2500);
    } catch (err) {
      console.warn('[PDF Export Native Fallback]', err);
      window.print();
    } finally {
      setForceWhiteForPdf(false);
      setZoomLevel(prevZoom);
      setIsExporting(false);
    }
  };

  // États génération / vide (ZÉRO manuel solaire statique en dur)
  if (!dynamicDoc || dynamicDoc.pages.length === 0) {
    const isGenerating = Boolean(
      data?.status === 'generating' ||
        data?.status === 'queued' ||
        data?.content?.status === 'generating' ||
        data?.content?.status === 'queued'
    );

    if (isGenerating) {
      return (
        <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-[#141824] border border-orange-500/35 p-8 text-center space-y-4 shadow-xl animate-pulse">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-orange-500/15 border border-orange-500/35 text-orange-400 flex items-center justify-center">
              <RotateCcw className="w-7 h-7 animate-spin" />
            </div>
            <h3 className="text-lg font-bold text-white">Mise en page du polycopié PDF...</h3>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              L'agent IA compose votre document d'étude multipages prêt à imprimer.
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="w-full h-full min-h-[420px] bg-[#0B0F1A] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#141824] border border-slate-700/80 p-8 text-center space-y-4 shadow-xl">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-800 border border-slate-700 text-orange-400 flex items-center justify-center">
            <FileText className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-white">Document PDF non disponible</h3>
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            Aucun document PDF n'a encore été généré à partir de votre cours.
          </p>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('trigger-creation-generate', { detail: { type: 'pdf' } })
              );
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-all active:scale-95 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Générer le document PDF</span>
          </button>
        </div>
      </div>
    );
  }

  const streamMaxWidthPx = Math.round((820 * zoomLevel) / 100);

  return (
    <div id="module-pdf" className="w-full min-h-screen bg-[#0D1017] pb-24 print:bg-white print:pb-0">
      {/* Barre d'outils sticky avec navigation par page, zoom sans coupure, mode lecture et export */}
      <div
        id="pdf-sticky-bar"
        className="sticky top-0 z-40 w-full bg-[#141824]/95 backdrop-blur-md text-slate-100 border-b border-slate-700/80 shadow-md px-3 sm:px-6 py-2.5 shrink-0 no-print"
      >
        <div className="max-w-5xl mx-auto space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-4 h-4 text-orange-400 shrink-0" />
              <span className="text-xs sm:text-sm font-bold truncate max-w-[180px] sm:max-w-xs">
                {dynamicDoc.docTitle}
              </span>
              <span
                id="pdf-total-pages-badge"
                className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-semibold shrink-0"
              >
                {dynamicDoc.totalPages} pages
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Contrôle de largeur/zoom */}
              <div className="hidden sm:flex items-center bg-[#0B0F1A] rounded-xl p-0.5 border border-slate-700 text-xs shrink-0">
                <button
                  id="btn-zoom-out"
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(75, z - 10))}
                  className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white transition-colors cursor-pointer"
                  title="Réduire"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 font-mono font-bold text-slate-200 min-w-[38px] text-center">
                  {zoomLevel}%
                </span>
                <button
                  id="btn-zoom-in"
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(125, z + 10))}
                  className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300 hover:text-white transition-colors cursor-pointer"
                  title="Agrandir"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                {zoomLevel !== 100 && (
                  <button
                    type="button"
                    onClick={() => setZoomLevel(100)}
                    className="p-1.5 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
                    title="Réinitialiser à 100 %"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setPaperNightMode((v) => !v)}
                className="p-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 border border-slate-700 text-amber-300 transition-colors cursor-pointer"
                title={paperNightMode ? 'Afficher sur papier blanc A4' : 'Activer la lecture nuit confortable'}
              >
                {paperNightMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5 text-sky-300" />}
              </button>

              <button
                id="btn-pdf-print"
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#1B2131] hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 transition-all cursor-pointer shrink-0"
                title="Imprimer le document"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Imprimer</span>
              </button>

              <button
                id="btn-pdf-download"
                type="button"
                onClick={handleDownload}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer shrink-0"
                title="Télécharger le PDF A4 officiel"
              >
                {downloaded ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-200" />
                    <span>PDF prêt</span>
                  </>
                ) : isExporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Export...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Télécharger PDF</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Navigation rapide par page / chapitre */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              onClick={() => jumpToPage(1)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                activePage === 1
                  ? 'bg-orange-500 border-orange-400 text-white'
                  : 'bg-[#1B2131] border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              P1 • Couverture
            </button>
            {dynamicDoc.pages.map((p) => (
              <button
                key={p.pageNumber}
                type="button"
                onClick={() => jumpToPage(p.pageNumber)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer max-w-[200px] truncate ${
                  activePage === p.pageNumber
                    ? 'bg-orange-500 border-orange-400 text-white font-bold'
                    : 'bg-[#1B2131] border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
                title={p.title}
              >
                P{p.pageNumber} • {p.title}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Flux des pages A4 */}
      <main
        id="pdf-pages-stream"
        style={{ maxWidth: `${streamMaxWidthPx}px` }}
        className="w-full mx-auto px-3 sm:px-6 pt-6 space-y-8 transition-all duration-200 print:max-w-none print:p-0 print:space-y-0"
      >
        {/* PAGE 1 : COUVERTURE OFFICIELLE */}
        <article
          id="pdf-page-1"
          className={`pdf-page relative w-full shadow-2xl border rounded-xl mx-auto p-6 sm:p-10 md:p-12 flex flex-col justify-between select-text scroll-mt-28 print:bg-white print:text-stone-900 print:shadow-none print:border-none ${
            isDarkPaper
              ? 'bg-[#141824] border-slate-700/80 text-slate-100'
              : 'bg-white border-stone-300 text-stone-900'
          }`}
          style={{ minHeight: '860px' }}
        >
          <header
            className={`w-full flex items-center justify-between border-b pb-4 ${
              isDarkPaper ? 'border-slate-700' : 'border-stone-200'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-sky-700 flex items-center justify-center text-white font-black text-xs shadow-xs">
                DKD
              </div>
              <div>
                <span className="text-xs font-black block leading-tight">StudyCloud</span>
                <span className={`text-[10px] block ${isDarkPaper ? 'text-slate-400' : 'text-stone-500'}`}>
                  Plateforme Universitaire & Scolaire
                </span>
              </div>
            </div>

            <div className="flex flex-col items-end">
              <span className="text-sm font-black tracking-wider text-orange-500">STUDYCLOUD</span>
              <span className={`text-[9px] font-bold uppercase tracking-wider ${isDarkPaper ? 'text-slate-400' : 'text-stone-500'}`}>
                Édition Numérique
              </span>
            </div>
          </header>

          <div className="my-auto py-8 space-y-8 text-center">
            <div className="space-y-3">
              <span
                className={`inline-block px-4 py-1 rounded-full border text-xs font-bold uppercase tracking-wider ${
                  isDarkPaper
                    ? 'bg-orange-500/15 text-orange-300 border-orange-500/40'
                    : 'bg-orange-100 text-orange-800 border-orange-200'
                }`}
              >
                DOCUMENT D'ÉTUDE OFFICIEL
              </span>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight uppercase font-serif leading-tight">
                <MathText text={dynamicDoc.docTitle} />
              </h1>
              <div className={`text-base sm:text-lg font-bold ${isDarkPaper ? 'text-sky-300' : 'text-sky-800'}`}>
                <MathText text={dynamicDoc.docSubtitle} />
              </div>
            </div>

            <div
              className={`w-full text-left border rounded-2xl p-5 space-y-2 max-w-lg mx-auto ${
                isDarkPaper
                  ? 'bg-[#1B2131] border-sky-500/35 text-slate-200'
                  : 'bg-sky-50/90 border-sky-200 text-stone-800'
              }`}
            >
              <span
                className={`text-xs font-black uppercase tracking-wider block ${
                  isDarkPaper ? 'text-sky-300' : 'text-sky-950'
                }`}
              >
                OBJECTIF PÉDAGOGIQUE DU DOCUMENT
              </span>
              <div className="text-xs sm:text-sm leading-relaxed font-medium">
                <MathText text={dynamicDoc.objective} />
              </div>
            </div>

            {/* Sommaire cliquable sur la couverture */}
            <div
              className={`w-full max-w-lg mx-auto text-left rounded-2xl p-4 border space-y-2 ${
                isDarkPaper ? 'bg-[#1B2131]/70 border-slate-700' : 'bg-stone-50 border-stone-200'
              }`}
            >
              <span
                className={`text-[11px] font-black uppercase tracking-wider block ${
                  isDarkPaper ? 'text-orange-300' : 'text-stone-700'
                }`}
              >
                Table des matières ({dynamicDoc.pages.length} parties)
              </span>
              <div className="space-y-1.5">
                {dynamicDoc.pages.map((p) => (
                  <button
                    key={p.pageNumber}
                    type="button"
                    onClick={() => jumpToPage(p.pageNumber)}
                    className={`w-full flex items-center justify-between text-xs py-1 px-2 rounded-lg transition-colors text-left cursor-pointer ${
                      isDarkPaper ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-stone-200/70 text-stone-800'
                    }`}
                  >
                    <span className="truncate pr-2 font-semibold">{p.title}</span>
                    <span className="font-mono text-[11px] text-orange-400 shrink-0">p. {p.pageNumber}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <footer
            className={`w-full pt-3 border-t flex items-center justify-between text-[10px] sm:text-xs ${
              isDarkPaper ? 'border-slate-700 text-slate-400' : 'border-stone-300 text-stone-500'
            }`}
          >
            <span className="truncate">Document certifié par StudyCloud • {new Date().getFullYear()}</span>
            <span className="font-bold font-mono ml-2">1 / {dynamicDoc.totalPages}</span>
          </footer>
        </article>

        {/* PAGES DE CONTENU */}
        {dynamicDoc.pages.map((p) => (
          <article
            key={p.pageNumber}
            id={`pdf-page-${p.pageNumber}`}
            className={`pdf-page relative w-full shadow-2xl border rounded-xl mx-auto p-6 sm:p-10 md:p-12 flex flex-col justify-between select-text scroll-mt-28 print:bg-white print:text-stone-900 print:shadow-none print:border-none ${
              isDarkPaper
                ? 'bg-[#141824] border-slate-700/80 text-slate-100'
                : 'bg-white border-stone-300 text-stone-900'
            }`}
            style={{ minHeight: '860px' }}
          >
            <header
              className={`w-full flex items-center justify-between border-b pb-3 ${
                isDarkPaper ? 'border-slate-700' : 'border-stone-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded bg-sky-700 flex items-center justify-center text-white font-bold text-[10px] shrink-0">
                  SC
                </div>
                <span className="text-xs font-bold truncate max-w-[260px]">{dynamicDoc.docTitle}</span>
              </div>
              <span className="text-xs font-bold text-orange-400 uppercase tracking-wider shrink-0">
                Page {p.pageNumber}
              </span>
            </header>

            <div className="my-auto py-6 space-y-6">
              <div className={`border-b-2 pb-2 ${isDarkPaper ? 'border-slate-600' : 'border-stone-900'}`}>
                <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight font-serif">
                  <MathText text={p.title} />
                </h2>
              </div>

              <div className="space-y-5 text-xs sm:text-sm">
                {p.sections.map((sec, sIdx) => (
                  <div
                    key={sIdx}
                    className={`p-4 sm:p-5 border rounded-xl space-y-2.5 ${
                      isDarkPaper
                        ? 'bg-[#1B2131] border-slate-700/80'
                        : 'bg-stone-50 border-stone-200'
                    }`}
                  >
                    <h3 className="font-bold text-sm sm:text-base flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                      <MathText text={sec.heading} />
                    </h3>
                    {sec.body && (
                      <div
                        className={`leading-relaxed whitespace-pre-line ${
                          isDarkPaper ? 'text-slate-200' : 'text-stone-700'
                        }`}
                      >
                        <MathText text={sec.body} />
                      </div>
                    )}
                    {sec.points && sec.points.length > 0 && (
                      <ul className="space-y-1.5 pl-4 pt-1">
                        {sec.points.map((pt, ptIdx) => (
                          <li
                            key={ptIdx}
                            className={`list-disc leading-relaxed ${
                              isDarkPaper ? 'text-slate-200' : 'text-stone-700'
                            }`}
                          >
                            <MathText text={pt} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <footer
              className={`w-full pt-3 border-t flex items-center justify-between text-[10px] sm:text-xs ${
                isDarkPaper ? 'border-slate-700 text-slate-400' : 'border-stone-300 text-stone-500'
              }`}
            >
              <span className="truncate">
                {dynamicDoc.docTitle} • Page {p.pageNumber}
              </span>
              <span className="font-bold font-mono ml-2">
                {p.pageNumber} / {dynamicDoc.totalPages}
              </span>
            </footer>
          </article>
        ))}
      </main>
    </div>
  );
}
