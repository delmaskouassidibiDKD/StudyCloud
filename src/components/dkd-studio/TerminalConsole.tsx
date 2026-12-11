import React, { useEffect, useRef, useState } from 'react';
import {
  Terminal as TerminalIcon,
  AlertTriangle,
  Trash2,
  Sparkles,
  Play,
  Square,
  ChevronDown,
  ChevronUp,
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
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

type ConsoleTab = 'terminal' | 'problems' | 'python';

export const TerminalConsole: React.FC<TerminalConsoleProps> = ({
  entries,
  onClear,
  onExecuteCommand,
  onFixErrorWithAi,
  isPythonRunning = false,
  onStopPython,
  onRunActive,
  collapsed = false,
  onToggleCollapse,
}) => {
  const [tab, setTab] = useState<ConsoleTab>('terminal');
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
    <div className="flex flex-col h-full w-full min-h-0 bg-[#0d0f15] border-t border-white/10 text-neutral-200">
      {/* Barre supérieure du Terminal */}
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-[#141720] border-b border-white/10 shrink-0 gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setTab('terminal')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
              tab === 'terminal' ? 'bg-white/10 text-white' : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <TerminalIcon className="w-3.5 h-3.5" />
            Terminal &amp; Console
          </button>

          <button
            type="button"
            onClick={() => setTab('problems')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
              tab === 'problems' ? 'bg-white/10 text-white' : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <AlertTriangle className={`w-3.5 h-3.5 ${errorEntries.length > 0 ? 'text-rose-400' : ''}`} />
            Problèmes
            {errorEntries.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                {errorEntries.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('python')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
              tab === 'python' ? 'bg-white/10 text-white' : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            🐍 Python
            {isPythonRunning && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {errorEntries.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onFixErrorWithAi(errorEntries.slice(-4).map((e) => e.text).join('\n'))
              }
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500/20 border border-orange-500/40 text-orange-300 hover:bg-orange-500/30 text-[11px] font-semibold cursor-pointer transition-colors"
            >
              <Sparkles className="w-3 h-3" />
              Corriger avec IA
            </button>
          )}
          {isPythonRunning && onStopPython ? (
            <button
              type="button"
              onClick={onStopPython}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 text-[11px] font-semibold cursor-pointer"
              title="Arrêter Python"
            >
              <Square className="w-3 h-3 fill-current" /> Stop
            </button>
          ) : onRunActive ? (
            <button
              type="button"
              onClick={onRunActive}
              className="p-1 rounded-md text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
              title="Exécuter"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClear}
            className="p-1 rounded-md text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
            title="Effacer la console"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="p-1 rounded-md text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
              title={collapsed ? 'Agrandir le terminal' : 'Réduire le terminal'}
            >
              {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Flux de logs */}
          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-2 font-mono text-[12px] space-y-1">
            {visibleEntries.length === 0 ? (
              <div className="text-neutral-500 text-xs py-2">
                {tab === 'problems'
                  ? 'Aucune erreur détectée — tout fonctionne proprement.'
                  : tab === 'python'
                  ? 'Cliquez sur Exécuter ▶ ou tapez `python main.py` pour lancer Python 3 (Pyodide).'
                  : 'Terminal DKD Studio prêt. Tapez `help`, `ls`, `python main.py` ou `run`.'}
              </div>
            ) : (
              visibleEntries.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-start gap-2 leading-relaxed whitespace-pre-wrap break-words ${
                    entry.level === 'error'
                      ? 'text-rose-400 bg-rose-500/10 rounded px-2 py-1 border border-rose-500/20'
                      : entry.level === 'warn'
                      ? 'text-amber-300'
                      : entry.level === 'python'
                      ? 'text-emerald-300'
                      : entry.level === 'system'
                      ? 'text-sky-300'
                      : 'text-neutral-200'
                  }`}
                >
                  <span className="text-[10px] text-neutral-600 shrink-0 mt-0.5 select-none">
                    {entry.timestamp}
                  </span>
                  <span className="flex-1 min-w-0">{entry.text}</span>
                </div>
              ))
            )}
          </div>

          {/* Invite de commande interactive */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 px-3 py-1.5 border-t border-white/10 bg-[#11141c] shrink-0"
          >
            <span className="font-mono text-xs text-emerald-400 select-none shrink-0">➜ ~/workspace $</span>
            <input
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="ls, cat src/App.tsx, python main.py, run, clear, help..."
              className="flex-1 min-w-0 bg-transparent font-mono text-xs text-white placeholder:text-neutral-600 focus:outline-none"
            />
          </form>
        </>
      )}
    </div>
  );
};
