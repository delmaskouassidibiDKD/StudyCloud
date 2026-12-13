import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Replace,
  Search,
  X,
} from 'lucide-react';
import { replaceInProjectFiles, searchProjectFiles } from './projectSearch';

interface ProjectSearchModalProps {
  files: Record<string, string>;
  onJumpToMatch: (path: string, line: number) => void;
  onReplaceAll: (nextFiles: Record<string, string>, changedPaths: string[], replacementsCount: number) => void;
  onClose: () => void;
}

export const ProjectSearchModal: React.FC<ProjectSearchModalProps> = ({
  files,
  onJumpToMatch,
  onReplaceAll,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [pathFilter, setPathFilter] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>({});
  const [confirmReplace, setConfirmReplace] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus uniquement au montage (ne JAMAIS voler le focus quand le parent re-rend !)
  useEffect(() => {
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  useEffect(() => {
    setConfirmReplace(false);
  }, [query, replacement, caseSensitive, wholeWord, useRegex, pathFilter]);

  const result = useMemo(
    () =>
      searchProjectFiles(files, query, {
        caseSensitive,
        wholeWord,
        regex: useRegex,
        pathFilter,
        maxMatches: 250,
      }),
    [files, query, caseSensitive, wholeWord, useRegex, pathFilter]
  );

  const handleBulkReplace = (targetPaths?: string[]) => {
    if (!query || result.totalMatches === 0 || result.error) return;
    const res = replaceInProjectFiles(files, query, replacement, {
      caseSensitive,
      wholeWord,
      regex: useRegex,
      pathFilter,
      targetPaths,
    });
    if (res.ok && res.changedPaths.length > 0) {
      onReplaceAll(res.files, res.changedPaths, res.replacementsCount);
      setConfirmReplace(false);
    }
  };

  const renderHighlightedLine = (lineText: string, col1: number, matchLen: number) => {
    const startIdx = Math.max(0, col1 - 1);
    const clipStart = Math.max(0, startIdx - 42);
    const clipEnd = Math.min(lineText.length, startIdx + matchLen + 78);
    const before = (clipStart > 0 ? '…' : '') + lineText.slice(clipStart, startIdx);
    const hit = lineText.slice(startIdx, startIdx + matchLen);
    const after = lineText.slice(startIdx + matchLen, clipEnd) + (clipEnd < lineText.length ? '…' : '');
    return (
      <span className="font-mono text-[11px] text-neutral-300 truncate">
        <span className="text-neutral-400">{before}</span>
        <mark className="bg-amber-400/25 text-amber-200 rounded px-0.5 font-semibold">{hit}</mark>
        <span className="text-neutral-400">{after}</span>
      </span>
    );
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[100020] bg-black/75 backdrop-blur-xs flex items-start justify-center pt-[6vh] p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[84vh] rounded-2xl bg-[#161619] border border-neutral-800 shadow-2xl text-neutral-100 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between gap-2 bg-[#141417]">
          <div className="flex items-center gap-2 min-w-0">
            <Search className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="text-sm font-bold text-white truncate">Recherche globale dans le projet</h2>
            <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-neutral-800 border border-neutral-700 text-[10px] font-mono text-neutral-400">
              Ctrl+Shift+F
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowReplace((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                showReplace
                  ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                  : 'bg-neutral-800/80 border-neutral-700 text-neutral-300 hover:text-white'
              }`}
              title="Afficher Remplacer"
            >
              <Replace className="w-3.5 h-3.5" />
              Remplacer
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="w-7 h-7 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Inputs */}
        <div className="p-3.5 border-b border-neutral-800 space-y-2 bg-[#121215]">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher du texte, un composant, une route, une variable…"
                className="w-full rounded-xl bg-[#1b1b20] border border-neutral-700 pl-9 pr-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setCaseSensitive((v) => !v)}
                title="Respecter la casse"
                className={`h-8 px-2 rounded-lg border text-[11px] font-mono font-bold cursor-pointer ${
                  caseSensitive
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                    : 'bg-[#1b1b20] border-neutral-700 text-neutral-400 hover:text-white'
                }`}
              >
                Aa
              </button>
              <button
                type="button"
                onClick={() => setWholeWord((v) => !v)}
                title="Mot entier"
                className={`h-8 px-2 rounded-lg border text-[11px] font-mono font-bold cursor-pointer ${
                  wholeWord
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                    : 'bg-[#1b1b20] border-neutral-700 text-neutral-400 hover:text-white'
                }`}
              >
                \b
              </button>
              <button
                type="button"
                onClick={() => setUseRegex((v) => !v)}
                title="Expression régulière (RegExp)"
                className={`h-8 px-2 rounded-lg border text-[11px] font-mono font-bold cursor-pointer ${
                  useRegex
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                    : 'bg-[#1b1b20] border-neutral-700 text-neutral-400 hover:text-white'
                }`}
              >
                .*
              </button>
            </div>
          </div>

          {showReplace && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                placeholder="Remplacer par…"
                className="flex-1 min-w-0 rounded-xl bg-[#1b1b20] border border-neutral-700 px-3 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-sky-500"
              />
              {confirmReplace ? (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleBulkReplace()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-[11px] font-bold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Confirmer ({result.totalMatches})
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReplace(false)}
                    className="px-2 py-1.5 rounded-lg bg-neutral-800 text-neutral-300 text-[11px] cursor-pointer"
                  >
                    Annuler
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!query || result.totalMatches === 0 || Boolean(result.error)}
                  onClick={() => setConfirmReplace(true)}
                  className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 border border-neutral-700 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                >
                  Tout remplacer
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={pathFilter}
              onChange={(e) => setPathFilter(e.target.value)}
              placeholder="Filtrer par chemin (ex: src/components, .tsx, server/)"
              className="w-64 max-w-full rounded-lg bg-[#1b1b20] border border-neutral-800 px-2.5 py-1 text-[11px] font-mono text-neutral-300 placeholder:text-neutral-500 focus:outline-none focus:border-neutral-600"
            />
            <span className="text-[11px] text-neutral-400 shrink-0">
              {result.error ? (
                <span className="text-rose-400">{result.error}</span>
              ) : query ? (
                <>
                  <strong className="text-white">{result.totalMatches}</strong> résultat(s) dans{' '}
                  <strong className="text-white">{result.filesMatched}</strong> fichier(s)
                  {result.truncated ? ' (250 affichés)' : ''}
                </>
              ) : (
                `${Object.keys(files).length} fichier(s) indexé(s)`
              )}
            </span>
          </div>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {!query ? (
            <div className="py-10 text-center text-xs text-neutral-500">
              Tapez un mot-clé pour chercher instantanément dans tous les fichiers du projet.
            </div>
          ) : result.groups.length === 0 && !result.error ? (
            <div className="py-10 text-center text-xs text-neutral-500">
              Aucune correspondance trouvée pour « {query} ».
            </div>
          ) : (
            result.groups.map((group) => {
              const isCollapsed = Boolean(collapsedFiles[group.path]);
              return (
                <div
                  key={group.path}
                  className="rounded-xl border border-neutral-800 bg-[#121215] overflow-hidden"
                >
                  <div className="px-3 py-2 bg-[#18181c] flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedFiles((prev) => ({ ...prev, [group.path]: !prev[group.path] }))
                      }
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                      )}
                      <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span className="text-xs font-mono font-semibold text-neutral-200 truncate">
                        {group.path}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-neutral-800 text-[10px] text-neutral-400 shrink-0">
                        {group.matches.length}
                      </span>
                    </button>
                    {showReplace && (
                      <button
                        type="button"
                        onClick={() => handleBulkReplace([group.path])}
                        className="px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-[10px] text-amber-300 cursor-pointer shrink-0"
                        title="Remplacer dans ce fichier uniquement"
                      >
                        Remplacer ici
                      </button>
                    )}
                  </div>
                  {!isCollapsed && (
                    <div className="divide-y divide-neutral-800/60">
                      {group.matches.map((m, idx) => (
                        <button
                          key={`${m.path}:${m.line}:${m.column}:${idx}`}
                          type="button"
                          onClick={() => {
                            onJumpToMatch(m.path, m.line);
                            onClose();
                          }}
                          className="w-full px-3 py-1.5 flex items-center gap-2.5 text-left hover:bg-neutral-800/60 transition-colors cursor-pointer"
                        >
                          <span className="w-9 text-right font-mono text-[10px] text-neutral-500 shrink-0">
                            L{m.line}
                          </span>
                          {renderHighlightedLine(m.lineText, m.column, m.matchLength)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export default ProjectSearchModal;
