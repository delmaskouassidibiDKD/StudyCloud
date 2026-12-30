import { useMemo, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Search, X } from 'lucide-react';
import type { ReportSection, UserNote } from '../types/notes';
import { PdfPageCanvas } from './PdfPageCanvas';
import type { WorkspaceTheme } from '../types/studio';

export type SidebarTab = 'sommaire' | 'miniatures';

interface NavigationSidebarProps {
  theme?: WorkspaceTheme;
  pdfDoc: PDFDocumentProxy | null;
  totalPages: number;
  currentPage: number;
  sections: ReportSection[];
  onSelectPage: (page: number) => void;
  notes: UserNote[];
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  onCloseMobile?: () => void;
}

export function NavigationSidebar({
  theme = 'dark',
  pdfDoc,
  totalPages,
  currentPage,
  sections,
  onSelectPage,
  notes,
  activeTab,
  onTabChange,
  onCloseMobile,
}: NavigationSidebarProps) {
  const isLight = theme === 'light';
  const [sectionFilter, setSectionFilter] = useState('');

  const notesByPage = useMemo(() => {
    const map = new Map<number, number>();
    for (const note of notes) {
      if (!note.resolved) {
        map.set(note.pdfPage, (map.get(note.pdfPage) ?? 0) + 1);
      }
    }
    return map;
  }, [notes]);

  const filteredSections = useMemo(() => {
    const query = sectionFilter.trim().toLowerCase();
    if (!query) return sections;
    return sections.filter(
      (s) =>
        s.title.toLowerCase().includes(query) ||
        String(s.pdfPage) === query ||
        (s.docPage !== undefined && String(s.docPage) === query)
    );
  }, [sectionFilter, sections]);

  const activeSectionId = useMemo(() => {
    let active = sections[0]?.id ?? '';
    for (const section of sections) {
      if (section.pdfPage <= currentPage) {
        active = section.id;
      } else {
        break;
      }
    }
    return active;
  }, [currentPage, sections]);

  const handleJump = (page: number) => {
    onSelectPage(page);
    onCloseMobile?.();
  };

  return (
    <aside
      className={`flex flex-col h-full border-r w-[264px] shrink-0 ${
        isLight
          ? 'bg-white border-slate-200 text-slate-800'
          : 'bg-[#0D1119] border-white/[0.08] text-[#E6E9F0]'
      }`}
    >
      <div className={`p-3 border-b space-y-2.5 ${isLight ? 'border-slate-200' : 'border-white/[0.07]'}`}>
        <div className="flex items-center justify-between">
          <span
            className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${
              isLight ? 'text-slate-500' : 'text-zinc-400'
            }`}
          >
            Navigation PDF
          </span>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Fermer la navigation"
              className={`lg:hidden p-1.5 rounded-lg ${
                isLight
                  ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                  : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div
          className={`grid grid-cols-2 gap-1 p-1 border rounded-xl ${
            isLight ? 'bg-slate-100 border-slate-200/80' : 'bg-[#090C12] border-white/[0.08]'
          }`}
        >
          {(
            [
              ['sommaire', 'Sommaire'],
              ['miniatures', 'Miniatures'],
            ] as const
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              onClick={() => onTabChange(tabId)}
              className={`px-2 py-1.5 text-[11.5px] font-medium rounded-lg transition-all whitespace-nowrap ${
                activeTab === tabId
                  ? isLight
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                    : 'bg-gradient-to-b from-[#1D2433] to-[#151A26] text-white border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                  : isLight
                    ? 'text-slate-600 hover:text-slate-900'
                    : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'sommaire' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className={`p-3 border-b ${isLight ? 'border-slate-100' : 'border-white/[0.06]'}`}>
            <div className="relative">
              <Search
                className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                  isLight ? 'text-slate-400' : 'text-zinc-500'
                }`}
              />
              <input
                type="text"
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                placeholder="Filtrer une page ou section…"
                className={`w-full pl-8 pr-7 py-1.5 text-xs border rounded-lg focus:outline-none transition-colors ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white'
                    : 'bg-[#121722] border-white/[0.09] text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-400/50'
                }`}
              />
              {sectionFilter && (
                <button
                  type="button"
                  onClick={() => setSectionFilter('')}
                  aria-label="Effacer le filtre"
                  className={`absolute right-2 top-1/2 -translate-y-1/2 ${
                    isLight ? 'text-slate-400 hover:text-slate-700' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <nav
            className={`flex-1 overflow-y-auto p-2 space-y-0.5 ${isLight ? '' : 'dark-scroll'}`}
            aria-label="Sommaire du document"
          >
            {filteredSections.length > 0 ? (
              filteredSections.map((section) => {
                const isActive = section.id === activeSectionId;
                const noteCount = notesByPage.get(section.pdfPage) ?? 0;
                return (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => handleJump(section.pdfPage)}
                    className={`w-full flex items-center justify-between gap-2 py-1.5 pr-2.5 text-left rounded-lg transition-colors ${
                      section.level === 0
                        ? 'pl-2.5 text-[12.5px] font-semibold mt-0.5'
                        : section.level === 1
                          ? 'pl-4 text-xs font-medium'
                          : 'pl-6 text-xs font-normal'
                    } ${
                      isActive
                        ? isLight
                          ? 'bg-sky-50 text-sky-900 border border-sky-200'
                          : 'bg-cyan-400/12 text-cyan-100 border border-cyan-300/25'
                        : section.level === 0
                          ? isLight
                            ? 'text-slate-900 hover:bg-slate-100'
                            : 'text-zinc-100 hover:bg-white/[0.06]'
                          : isLight
                            ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                            : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                    }`}
                  >
                    <span className="truncate">{section.title}</span>
                    <span
                      className={`flex items-center gap-1.5 shrink-0 font-mono text-[11px] tabular-nums ${
                        isLight ? 'text-slate-400' : 'text-zinc-500'
                      }`}
                    >
                      {noteCount > 0 && (
                        <span
                          className={
                            isLight
                              ? 'text-amber-700 font-sans font-medium'
                              : 'text-amber-300 font-sans font-medium'
                          }
                        >
                          {noteCount}
                        </span>
                      )}
                      <span>p.{section.pdfPage}</span>
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-8 text-center">
                <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-zinc-500'}`}>
                  Aucune page ne correspond à « {sectionFilter} ».
                </p>
              </div>
            )}
          </nav>
        </div>
      )}

      {activeTab === 'miniatures' && (
        <div className={`flex-1 overflow-y-auto p-3 ${isLight ? '' : 'dark-scroll'}`}>
          {!pdfDoc ? (
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div
                    className={`aspect-[1/1.414] rounded-lg border animate-pulse ${
                      isLight ? 'bg-slate-100 border-slate-200' : 'bg-white/[0.04] border-white/[0.08]'
                    }`}
                  />
                  <div className={`h-3 w-10 mx-auto rounded ${isLight ? 'bg-slate-100' : 'bg-white/[0.05]'}`} />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: Math.min(totalPages, pdfDoc.numPages) }, (_, index) => {
                const pageNum = index + 1;
                const isSelected = pageNum === currentPage;
                const noteCount = notesByPage.get(pageNum) ?? 0;

                return (
                  <button
                    key={`thumb-${pageNum}`}
                    type="button"
                    onClick={() => handleJump(pageNum)}
                    className={`group flex flex-col items-center p-1.5 rounded-xl border text-left transition-all ${
                      isSelected
                        ? isLight
                          ? 'border-sky-500 bg-sky-50'
                          : 'border-cyan-400/60 bg-cyan-400/10 shadow-[0_8px_20px_rgba(0,0,0,0.45)]'
                        : isLight
                          ? 'border-slate-200 bg-slate-50 hover:border-slate-300'
                          : 'border-white/[0.09] bg-[#131823] hover:border-white/[0.18] hover:bg-[#181E2C]'
                    }`}
                  >
                    <div className="w-full overflow-hidden rounded-md pointer-events-none flex justify-center bg-white shadow-sm">
                      <PdfPageCanvas
                        pdfDoc={pdfDoc}
                        pageNumber={pageNum}
                        scale={0.18}
                        lazy
                        className="shadow-none ring-0"
                      />
                    </div>
                    <div className="mt-1.5 w-full flex items-center justify-between px-0.5 text-[11px]">
                      <span
                        className={`font-mono tabular-nums ${
                          isSelected
                            ? isLight
                              ? 'font-semibold text-sky-800'
                              : 'font-semibold text-cyan-200'
                            : isLight
                              ? 'text-slate-600'
                              : 'text-zinc-400'
                        }`}
                      >
                        p. {pageNum}
                      </span>
                      {noteCount > 0 && (
                        <span className={isLight ? 'text-amber-700 font-medium' : 'text-amber-300 font-medium'}>
                          {noteCount} note{noteCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
