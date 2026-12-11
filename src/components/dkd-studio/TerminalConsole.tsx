import React, { useEffect, useRef, useState } from 'react';
import {
  Terminal as TerminalIcon,
  AlertTriangle,
  Trash2,
  Play,
  Square,
  Wrench,
} from 'lucide-react';
import { StudioConsoleEntry } from './types';

interface TerminalConsoleProps {
  entries: StudioConsoleEntry[];
  onClear: () => void;
  onExecuteCommand: (cmd: string) => void;
  onFixErrorWithAi: (errorSummary: string) => void;
  isPythonRunning?: boolean;
  onStopPython?: () => void;
  onRunActive?: () => void;
}

type ConsoleTab = 'all' | 'problems' | 'python';

export const TerminalConsole: React.FC<TerminalConsoleProps> = ({
  entries,
  onClear,
  onExecuteCommand,
  onFixErrorWithAi,
  isPythonRunning = false,
  onStopPython,
  onRunActive,
}) => {
  const [tab, setTab] = useState<ConsoleTab>('all');
  const [cmdInput, setCmdInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);

  const errorEntries = entries.filter((e) => e.level === 'error');
  const pythonEntries = entries.filter((e) => e.level === 'python' || e.source === 'python');
  const visibleEntries =
    tab === 'problems' ? errorEntries : tab === 'python' ? pythonEntries : entries;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries.length, tab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cmdInput.trim();
    if (!clean) return;
    setCmdHistory((prev) => [clean, ...prev.slice(0, 30)]);
    setHistoryIdx(-1);
    setCmdInput('');
    onExecuteCommand(clean);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
      e.preventDefault();
      const next = Math.min(historyIdx + 1, cmdHistory.length - 1);
      setHistoryIdx(next);
      setCmdInput(cmdHistory[next] || '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = historyIdx - 1;
      if (next < 0) {
        setHistoryIdx(-1);
        setCmdInput('');
      } else {
        setHistoryIdx(next);
        setCmdInput(cmdHistory[next] || '');
      }
    }
  };

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#0d111a] text-slate-200">
      {/* Barre supérieure du Terminal — une seule ligne nette */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#121724] border-b border-slate-800 shrink-0 gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer ${
              tab === 'all' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <TerminalIcon className="w-3.5 h-3.5" />
            Terminal
          </button>

          <button
            type="button"
            onClick={() => setTab('problems')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer ${
              tab === 'problems' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <AlertTriangle className={`w-3.5 h-3.5 ${errorEntries.length > 0 ? 'text-rose-400' : ''}`} />
            Problèmes
            {errorEntries.length > 0 && (
              <span className="px-1.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-semibold">
                {errorEntries.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('python')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap cursor-pointer ${
              tab === 'python' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Python
            {isPythonRunning && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {errorEntries.length > 0 && (
            <button
              type="button"
              onClick={() => onFixErrorWithAi(errorEntries.slice(-4).map((e) => e.text).join('\n'))}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              <Wrench className="w-3 h-3" />
              Corriger
            </button>
          )}
          {isPythonRunning && onStopPython ? (
            <button
              type="button"
              onClick={onStopPython}
              className="flex items-center gap-1 px-2 py-1 rounded bg-rose-600/20 text-rose-300 hover:bg-rose-600/30 text-[11px] font-semibold cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" /> Stop
            </button>
          ) : onRunActive ? (
            <button
              type="button"
              onClick={onRunActive}
              className="p-1.5 rounded text-emerald-400 hover:bg-slate-800 cursor-pointer"
              title="Exécuter"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClear}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            title="Effacer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sortie terminal */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 font-mono text-xs space-y-1">
        {visibleEntries.length === 0 ? (
          <div className="text-slate-500 py-1">
            {tab === 'problems'
              ? 'Aucune erreur détectée.'
              : tab === 'python'
              ? 'Exécutez `python main.py` ou cliquez sur Exécuter pour lancer Python 3.'
              : 'Terminal prêt (accessible à vous et à Agent Delmas). Tapez `help`, `check`, `ls`, `python main.py` ou `audit`.'}
          </div>
        ) : (
          visibleEntries.map((entry) => (
            <div
              key={entry.id}
              className={`flex items-start gap-2.5 leading-relaxed whitespace-pre-wrap break-words ${
                entry.level === 'error'
                  ? 'text-rose-400 bg-rose-950/40 rounded px-2 py-1 border border-rose-900/60'
                  : entry.level === 'warn'
                  ? 'text-amber-300'
                  : entry.level === 'python'
                  ? 'text-emerald-300'
                  : entry.level === 'system'
                  ? 'text-sky-300'
                  : 'text-slate-200'
              }`}
            >
              <span className="text-[10px] text-slate-600 shrink-0 mt-0.5 select-none">{entry.timestamp}</span>
              <span className="flex-1 min-w-0">{entry.text}</span>
            </div>
          ))
        )}
      </div>

      {/* Invite shell */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 px-3 py-2 border-t border-slate-800 bg-[#101521] shrink-0"
      >
        <span className="font-mono text-xs text-slate-400 select-none shrink-0">~/workspace $</span>
        <input
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="check, ls, cat src/App.tsx, python main.py, audit, clear..."
          className="flex-1 min-w-0 bg-transparent font-mono text-xs text-white placeholder:text-slate-600 focus:outline-none"
        />
      </form>
    </div>
  );
};
