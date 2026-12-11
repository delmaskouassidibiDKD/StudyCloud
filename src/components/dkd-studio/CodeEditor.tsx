import React, { useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { sql } from '@codemirror/lang-sql';
import { oneDark } from '@codemirror/theme-one-dark';
import { indentationMarkers } from '@replit/codemirror-indentation-markers';
import { Copy, Check, X, FileCode2, Play } from 'lucide-react';

interface CodeEditorProps {
  files: Record<string, string>;
  openTabs: string[];
  activeFile: string;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onChangeFile: (path: string, nextContent: string) => void;
  onRunPython?: (path: string) => void;
}

function getFileAccent(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx') || lower.endsWith('.jsx')) return 'bg-sky-400';
  if (lower.endsWith('.ts')) return 'bg-blue-400';
  if (lower.endsWith('.js')) return 'bg-amber-400';
  if (lower.endsWith('.py')) return 'bg-emerald-400';
  if (lower.endsWith('.html')) return 'bg-orange-500';
  if (lower.endsWith('.css')) return 'bg-purple-400';
  if (lower.endsWith('.json')) return 'bg-yellow-300';
  return 'bg-neutral-400';
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  files,
  openTabs,
  activeFile,
  onSelectTab,
  onCloseTab,
  onChangeFile,
  onRunPython,
}) => {
  const [copied, setCopied] = useState(false);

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

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#0e1015] text-neutral-100">
      {/* Barre d'onglets fichiers */}
      <div className="flex items-center justify-between border-b border-white/10 bg-[#141720] shrink-0">
        <div className="flex items-center overflow-x-auto no-scrollbar min-w-0 flex-1">
          {openTabs.map((tabPath) => {
            const isActive = tabPath === activeFile;
            const fileName = tabPath.split('/').pop() || tabPath;
            return (
              <div
                key={tabPath}
                onClick={() => onSelectTab(tabPath)}
                title={tabPath}
                className={`group flex items-center gap-2 px-3 py-2 text-xs font-medium border-r border-white/5 cursor-pointer shrink-0 transition-colors ${
                  isActive
                    ? 'bg-[#0e1015] text-white border-t-2 border-t-orange-500'
                    : 'text-neutral-400 hover:bg-white/[0.03] hover:text-neutral-200 border-t-2 border-t-transparent'
                }`}
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${getFileAccent(tabPath)}`} />
                <span className="max-w-[130px] truncate">{fileName}</span>
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tabPath);
                    }}
                    className="p-0.5 rounded hover:bg-white/10 text-neutral-500 hover:text-white opacity-70 group-hover:opacity-100"
                    title="Fermer l'onglet"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-1 px-2 shrink-0">
          {isPythonFile && onRunPython && (
            <button
              type="button"
              onClick={() => onRunPython(activeFile)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer transition-colors"
              title="Exécuter ce fichier Python"
            >
              <Play className="w-3 h-3 fill-current" />
              <span className="hidden sm:inline">Run Python</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-md text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Copier le code"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Fil d'Ariane du fichier actif */}
      {activeFile && (
        <div className="px-3 py-1 bg-[#11131a] border-b border-white/5 flex items-center justify-between text-[11px] text-neutral-500 shrink-0">
          <span className="font-mono truncate">{activeFile}</span>
          <span>{content.split('\n').length} lignes</span>
        </div>
      )}

      {/* Éditeur CodeMirror 6 */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {activeFile && files[activeFile] !== undefined ? (
          <CodeMirror
            key={activeFile}
            value={content}
            height="100%"
            theme={oneDark}
            extensions={extensions}
            onChange={(val) => onChangeFile(activeFile, val)}
            className="h-full text-[13px] sm:text-[13.5px]"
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
            <FileCode2 className="w-8 h-8 opacity-50" />
            <p className="text-xs">Sélectionnez un fichier dans l'explorateur ou demandez à Agent Delmas de créer votre projet.</p>
          </div>
        )}
      </div>
    </div>
  );
};
