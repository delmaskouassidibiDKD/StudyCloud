import React, { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { sql } from '@codemirror/lang-sql';
import { oneDark } from '@codemirror/theme-one-dark';
import { indentationMarkers } from '@replit/codemirror-indentation-markers';
import { Copy, Check, X, FileCode2, Play, Loader2, Save, Search } from 'lucide-react';

interface CodeEditorProps {
  files: Record<string, string>;
  openTabs: string[];
  activeFile: string;
  typingFile?: string | null;
  jumpToLine?: { path: string; line: number; nonce: number } | null;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onChangeFile: (path: string, nextContent: string) => void;
  onSaveFile?: (path: string, content: string) => void;
  onOpenGlobalSearch?: () => void;
  onRunPython?: (path: string) => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  files,
  openTabs,
  activeFile,
  typingFile = null,
  jumpToLine = null,
  onSelectTab,
  onCloseTab,
  onChangeFile,
  onSaveFile,
  onOpenGlobalSearch,
  onRunPython,
}) => {
  const [copied, setCopied] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [animatedContent, setAnimatedContent] = useState<string | null>(null);
  const liveScrollRef = useRef<HTMLPreElement>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const editorViewRef = useRef<any>(null);
  const scrollByFileRef = useRef<Map<string, number>>(new Map());
  const lastHandledJumpNonceRef = useRef<number>(0);
  const skipNextScrollRestoreRef = useRef<boolean>(false);

  const extensions = useMemo(() => {
    const lower = (activeFile || '').toLowerCase();
    const list: any[] = [indentationMarkers()];
    if (lower.endsWith('.tsx')) list.push(javascript({ jsx: true, typescript: true }));
    else if (lower.endsWith('.ts')) list.push(javascript({ typescript: true }));
    else if (lower.endsWith('.jsx')) list.push(javascript({ jsx: true }));
    else if (lower.endsWith('.js') || lower.endsWith('.mjs')) list.push(javascript());
    else if (lower.endsWith('.html') || lower.endsWith('.htm')) list.push(html());
    else if (lower.endsWith('.css')) list.push(css());
    else if (lower.endsWith('.py')) list.push(python());
    else if (lower.endsWith('.json')) list.push(json());
    else if (lower.endsWith('.sql')) list.push(sql());
    return list;
  }, [activeFile]);

  const content = activeFile && files[activeFile] !== undefined ? files[activeFile] : '';
  const isPythonFile = activeFile.toLowerCase().endsWith('.py');
  const isBeingWrittenLive = Boolean(typingFile && typingFile === activeFile && content.length > 0);

  // Animation fluide d'écriture en direct quand Agent Delmas crée/modifie ce fichier
  useEffect(() => {
    if (!isBeingWrittenLive) {
      setAnimatedContent(null);
      return;
    }
    const lines = content.split('\n');
    let idx = Math.max(1, Math.min(4, lines.length));
    setAnimatedContent(lines.slice(0, idx).join('\n'));
    const stepSize = Math.max(1, Math.ceil(lines.length / 28));
    const timer = window.setInterval(() => {
      idx += stepSize;
      if (idx >= lines.length) {
        setAnimatedContent(content);
        window.clearInterval(timer);
      } else {
        setAnimatedContent(lines.slice(0, idx).join('\n'));
      }
      if (liveScrollRef.current) {
        liveScrollRef.current.scrollTop = liveScrollRef.current.scrollHeight;
      }
    }, 28);
    return () => window.clearInterval(timer);
  }, [isBeingWrittenLive, activeFile, content]);

  const handleSaveNow = () => {
    if (!activeFile || files[activeFile] === undefined) return;
    onSaveFile?.(activeFile, files[activeFile]);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1400);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (!editorWrapRef.current?.contains(document.activeElement)) return;
        e.preventDefault();
        handleSaveNow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFile, files, onSaveFile]);

  // Restaurer la position de scroll de chaque fichier lors des changements d'onglet (sauf pendant un saut jumpToLine)
  useEffect(() => {
    const scroller = editorWrapRef.current?.querySelector('.cm-scroller') as HTMLElement | null;
    if (!scroller || !activeFile) return;
    const hasPendingJump = Boolean(
      jumpToLine && jumpToLine.path === activeFile && jumpToLine.nonce !== lastHandledJumpNonceRef.current
    );
    if (!hasPendingJump && !skipNextScrollRestoreRef.current) {
      const saved = scrollByFileRef.current.get(activeFile) || 0;
      requestAnimationFrame(() => {
        if (!skipNextScrollRestoreRef.current) scroller.scrollTop = saved;
      });
    }
    skipNextScrollRestoreRef.current = false;
    const onScroll = () => {
      scrollByFileRef.current.set(activeFile, scroller.scrollTop);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [activeFile]);

  // Saut direct vers une ligne précise (consommé une seule fois par nonce, sans écrasement par restoreScroll)
  useEffect(() => {
    if (!jumpToLine || jumpToLine.path !== activeFile) return;
    if (jumpToLine.nonce === lastHandledJumpNonceRef.current) return;
    skipNextScrollRestoreRef.current = true;
    let attempts = 0;
    let timerId: number | null = null;
    const tryJump = () => {
      const view = editorViewRef.current;
      if (!view || !view.state?.doc) {
        if (attempts++ < 8) {
          timerId = window.setTimeout(tryJump, 60);
        }
        return;
      }
      lastHandledJumpNonceRef.current = jumpToLine.nonce;
      const lineNum = Math.max(1, Math.min(jumpToLine.line, view.state.doc.lines));
      const lineInfo = view.state.doc.line(lineNum);
      requestAnimationFrame(() => {
        view.dispatch({
          selection: { anchor: lineInfo.from, head: lineInfo.to },
          scrollIntoView: true,
        });
        view.focus();
      });
    };
    tryJump();
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [jumpToLine, activeFile]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  return (
    <div ref={editorWrapRef} className="flex flex-col h-full w-full min-h-0 bg-[#0b0b0f] text-neutral-100">
      <div className="flex items-center justify-between border-b border-neutral-800 bg-[#141416] shrink-0">
        <div className="flex items-center overflow-x-auto no-scrollbar min-w-0 flex-1">
          {openTabs.map((tabPath) => {
            const isActive = tabPath === activeFile;
            const isWritingTab = tabPath === typingFile;
            const fileName = tabPath.split('/').pop() || tabPath;
            return (
              <div
                key={tabPath}
                onClick={() => onSelectTab(tabPath)}
                title={tabPath}
                className={`group flex items-center gap-2 px-3 py-2 text-xs font-medium border-r border-neutral-800 cursor-pointer shrink-0 transition-colors ${
                  isActive
                    ? 'bg-[#0b0b0f] text-white border-t-2 border-t-sky-400'
                    : 'text-neutral-400 hover:bg-neutral-800/50 hover:text-neutral-200 border-t-2 border-t-transparent'
                }`}
              >
                {isWritingTab && <Loader2 className="w-3 h-3 animate-spin text-sky-400 shrink-0" />}
                <span className="max-w-[140px] truncate font-mono">{fileName}</span>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tabPath);
                    }}
                    className="p-0.5 rounded hover:bg-neutral-700 text-neutral-500 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 px-2 shrink-0">
          {isPythonFile && onRunPython && (
            <button
              type="button"
              onClick={() => onRunPython(activeFile)}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              Run Python
            </button>
          )}
          {onSaveFile && activeFile && (
            <button
              type="button"
              onClick={handleSaveNow}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                justSaved
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-neutral-400 hover:text-white hover:bg-neutral-800'
              }`}
              title="Enregistrer immédiatement (Ctrl+S)"
            >
              {justSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{justSaved ? 'Enregistré' : 'Ctrl+S'}</span>
            </button>
          )}
          {onOpenGlobalSearch && (
            <button
              type="button"
              onClick={onOpenGlobalSearch}
              className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
              title="Recherche globale dans le projet (Ctrl+Shift+F)"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
            title="Copier"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {activeFile && (
        <div className="px-3 py-1 bg-[#101014] border-b border-neutral-800/70 flex items-center justify-between text-[11px] text-neutral-500 shrink-0 gap-2">
          <span className="font-mono truncate">{activeFile}</span>
          {isBeingWrittenLive ? (
            <span className="inline-flex items-center gap-1.5 text-sky-400 font-medium shrink-0">
              <Loader2 className="w-3 h-3 animate-spin" />
              Écriture en direct…
            </span>
          ) : (
            <span className="shrink-0">{content.split('\n').length} lignes</span>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-hidden">
        {isBeingWrittenLive && animatedContent !== null ? (
          <pre
            ref={liveScrollRef}
            className="h-full w-full overflow-auto p-4 font-mono text-[13px] leading-relaxed text-neutral-200 bg-[#0b0b0f] whitespace-pre"
          >
            {animatedContent}
            <span className="inline-block w-2 h-4 bg-sky-400 ml-0.5 animate-pulse align-middle" />
          </pre>
        ) : activeFile && files[activeFile] !== undefined ? (
          <CodeMirror
            key={activeFile}
            value={content}
            height="100%"
            theme={oneDark}
            extensions={extensions}
            onCreateEditor={(view) => {
              editorViewRef.current = view;
            }}
            onChange={(val) => onChangeFile(activeFile, val)}
            className="h-full text-[13.5px]"
            basicSetup={{
              lineNumbers: true,
              highlightActiveLineGutter: true,
              foldGutter: true,
              dropCursor: true,
              allowMultipleSelections: true,
              indentOnInput: true,
              bracketMatching: true,
              closeBrackets: true,
              autocompletion: true,
              highlightActiveLine: true,
              highlightSelectionMatches: true,
              closeBracketsKeymap: true,
              searchKeymap: true,
              foldKeymap: true,
              completionKeymap: true,
            }}
          />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-neutral-500 gap-2 p-6 text-center">
            <FileCode2 className="w-7 h-7 opacity-40" />
            <p className="text-xs">Aucun fichier ouvert.</p>
          </div>
        )}
      </div>
    </div>
  );
};
