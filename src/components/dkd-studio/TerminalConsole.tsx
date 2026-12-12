import React, { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {
  Terminal as TerminalIcon,
  Trash2,
  Play,
  Square,
  Wrench,
  CornerDownLeft,
  Loader2,
} from 'lucide-react';
import { StudioConsoleEntry } from './types';

interface TerminalConsoleProps {
  entries: StudioConsoleEntry[];
  onClear: () => void;
  onExecuteCommand: (cmd: string) => void;
  onFixErrorWithAi: (errText: string) => void;
  isCommandRunning?: boolean;
  isPythonRunning?: boolean;
  onStopPython?: () => void;
  onRunActive?: () => void;
  sandboxOnline?: boolean;
}

export const TerminalConsole: React.FC<TerminalConsoleProps> = ({
  entries,
  onClear,
  onExecuteCommand,
  onFixErrorWithAi,
  isCommandRunning = false,
  isPythonRunning = false,
  onStopPython,
  onRunActive,
  sandboxOnline = true,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const termContainerRef = useRef<HTMLDivElement>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const renderedIdsRef = useRef<Set<string>>(new Set());

  const lastCleanBuildIdx = entries.reduce(
    (acc, e, idx) => (/✓\s*built in|\[QA Navigateur\]\s*VALIDÉ/i.test(String(e.text || '')) ? idx : acc),
    -1
  );
  const errorEntries = entries
    .slice(lastCleanBuildIdx + 1)
    .filter(
      (e) =>
        e.level === 'error' ||
        /Rollup failed to resolve|Failed to resolve import|Build failed|error TS\d{4}|Erreur non résolue/i.test(
          String(e.text || '')
        )
    );

  // Initialisation du vrai terminal xterm.js (même moteur que Replit & VS Code)
  useEffect(() => {
    const container = termContainerRef.current;
    if (!container) return;

    const term = new XTerm({
      cursorBlink: true,
      convertEol: true,
      fontSize: 12.5,
      lineHeight: 1.38,
      fontFamily: '"JetBrains Mono", "Fira Code", Menlo, Consolas, monospace',
      theme: {
        background: '#0b0b0f',
        foreground: '#e5e7eb',
        cursor: '#38bdf8',
        selectionBackground: '#2563eb55',
        black: '#18181b',
        red: '#f87171',
        green: '#34d399',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#f4f4f5',
      },
      scrollback: 2500,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    try {
      fitAddon.fit();
    } catch {}

    term.writeln(
      `\x1b[1;36mDKD Studio Linux Shell\x1b[0m \x1b[90m(Debian Trixie · Node.js 24 · npm · bash)\x1b[0m`
    );
    term.writeln('\x1b[90mTapez une commande ci-dessous (ex: npm install, npm run build, ls -la, node -v)\x1b[0m\r\n');

    xtermRef.current = term;
    fitAddonRef.current = fitAddon;
    renderedIdsRef.current.clear();

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
      } catch {}
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      term.dispose();
      xtermRef.current = null;
      fitAddonRef.current = null;
      renderedIdsRef.current.clear();
    };
  }, []);

  // Flux temps réel : écrire chaque nouvelle sortie dans xterm.js avec coloration ANSI
  useEffect(() => {
    const term = xtermRef.current;
    if (!term) return;

    if (entries.length === 0) {
      term.clear();
      renderedIdsRef.current.clear();
      return;
    }

    for (const entry of entries) {
      if (renderedIdsRef.current.has(entry.id)) continue;
      renderedIdsRef.current.add(entry.id);

      const text = entry.text.replace(/\r?\n/g, '\r\n');
      if (entry.level === 'cmd') {
        term.writeln(`\r\n\x1b[1;32mroot@dkd-studio:/workspace\x1b[0m \x1b[1;37m${text}\x1b[0m`);
      } else if (entry.level === 'error') {
        term.writeln(`\x1b[31m${text}\x1b[0m`);
      } else if (entry.level === 'warn') {
        term.writeln(`\x1b[33m${text}\x1b[0m`);
      } else if (entry.level === 'system') {
        term.writeln(`\x1b[36m${text}\x1b[0m`);
      } else if (entry.level === 'python') {
        term.writeln(`\x1b[34m${text}\x1b[0m`);
      } else {
        term.writeln(text);
      }
    }
    term.scrollToBottom();
  }, [entries]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim();
    if (!cmd) return;
    setHistory((prev) => [cmd, ...prev.slice(0, 40)]);
    setHistoryIdx(-1);
    onExecuteCommand(cmd);
    setCommandInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      const nextIdx = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(nextIdx);
      setCommandInput(history[nextIdx] || '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = historyIdx - 1;
      if (nextIdx < 0) {
        setHistoryIdx(-1);
        setCommandInput('');
      } else {
        setHistoryIdx(nextIdx);
        setCommandInput(history[nextIdx] || '');
      }
    }
  };

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#0b0b0f] text-neutral-200">
      {/* En-tête Terminal Linux */}
      <div className="px-3 py-2 border-b border-neutral-800 bg-[#141416] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <TerminalIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-xs font-semibold text-white truncate">Terminal Linux</span>
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${
              sandboxOnline
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${sandboxOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {sandboxOnline ? 'Conteneur Linux' : 'Local'}
          </span>
          {(isCommandRunning || isPythonRunning) && (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {errorEntries.length > 0 && (
            <button
              type="button"
              onClick={() => onFixErrorWithAi(errorEntries.slice(-4).map((e) => e.text).join('\n'))}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-neutral-900 hover:bg-neutral-200 text-[11px] font-bold cursor-pointer"
            >
              <Wrench className="w-3 h-3" />
              Corriger
            </button>
          )}
          {isPythonRunning && onStopPython ? (
            <button
              type="button"
              onClick={onStopPython}
              className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
              title="Arrêter"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          ) : (
            onRunActive && (
              <button
                type="button"
                onClick={onRunActive}
                className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-emerald-400 cursor-pointer"
                title="Démarrer / Exécuter"
              >
                <Play className="w-3 h-3 fill-current" />
              </button>
            )
          )}
          <button
            type="button"
            onClick={onClear}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
            title="Effacer le Terminal"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Zone xterm.js plein écran */}
      <div className="flex-1 min-h-0 w-full p-2 overflow-hidden bg-[#0b0b0f]">
        <div ref={termContainerRef} className="w-full h-full" />
      </div>

      {/* Barre de commande bash interactive (optimisée ordinateur + téléphone) */}
      <form
        onSubmit={handleSubmit}
        className="px-3 py-2 border-t border-neutral-800 bg-[#121216] flex items-center gap-2 shrink-0"
      >
        <span className="font-mono text-[11px] text-emerald-400 shrink-0 select-none">/workspace $</span>
        <input
          value={commandInput}
          onChange={(e) => setCommandInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isCommandRunning}
          placeholder="npm install, npm run build, ls -la, node -v, python3 main.py…"
          className="flex-1 bg-transparent text-xs font-mono text-white placeholder:text-neutral-600 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!commandInput.trim() || isCommandRunning}
          className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 text-neutral-200 text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
        >
          <CornerDownLeft className="w-3 h-3" />
          <span className="hidden sm:inline">Exécuter</span>
        </button>
      </form>
    </div>
  );
};
