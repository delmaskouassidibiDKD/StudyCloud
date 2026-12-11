import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CreditCard,
  Download,
  FileText,
  Globe,
  HardDrive,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { scanProjectSecurity } from './securityScanner';
import { StudioCreditsState } from './types';

interface ToolsModalProps {
  files: Record<string, string>;
  projectSizeBytes: number;
  credits: StudioCreditsState | null;
  onOpenCredits: () => void;
  onOpenStorage: () => void;
  onOpenPlanner: () => void;
  onOpenPublish: () => void;
  onExportZip: () => void;
  onFixSecurityWithAi: (summary: string) => void;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export const ToolsModal: React.FC<ToolsModalProps> = ({
  files,
  projectSizeBytes,
  credits,
  onOpenCredits,
  onOpenStorage,
  onOpenPlanner,
  onOpenPublish,
  onExportZip,
  onFixSecurityWithAi,
  onClose,
}) => {
  const [subView, setSubView] = useState<'menu' | 'security' | 'guide'>('menu');
  const findings = useMemo(() => scanProjectSecurity(files), [files]);

  return (
    <div className="fixed inset-0 z-[9998] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-xl bg-white dark:bg-[#111623] border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-[#111623] z-10">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-bold">
              {subView === 'security'
                ? 'Centre de sécurité'
                : subView === 'guide'
                ? 'Documentation DKD Studio'
                : 'Outils du projet'}
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {subView !== 'menu' && (
              <button
                type="button"
                onClick={() => setSubView('menu')}
                className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
              >
                Retour
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5">
          {subView === 'menu' && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2.5 mb-3">
                <button
                  type="button"
                  onClick={() => { onClose(); onOpenCredits(); }}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161d2e] p-3 text-left hover:border-indigo-500 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span className="text-[11px] font-semibold">Crédits StudyCloud</span>
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <p className="mt-1 text-lg font-bold">{credits ? credits.balance.toFixed(1) : '—'}</p>
                  <p className="text-[11px] text-indigo-600 dark:text-indigo-400">Recharger</p>
                </button>

                <button
                  type="button"
                  onClick={() => { onClose(); onOpenStorage(); }}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161d2e] p-3 text-left hover:border-indigo-500 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span className="text-[11px] font-semibold">Taille projet</span>
                    <HardDrive className="w-4 h-4" />
                  </div>
                  <p className="mt-1 text-lg font-bold">{formatBytes(projectSizeBytes)}</p>
                  <p className="text-[11px] text-indigo-600 dark:text-indigo-400">Mon stockage</p>
                </button>
              </div>

              <button
                type="button"
                onClick={() => { onClose(); onOpenPlanner(); }}
                className="w-full flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#151c2c] hover:bg-slate-100 dark:hover:bg-[#1c2538] border border-slate-200 dark:border-slate-800 text-left cursor-pointer"
              >
                <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">Plan &amp; architecture</p>
                  <p className="text-[11px] text-slate-500">Rédiger les spécifications avant génération.</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => { onClose(); onOpenPublish(); }}
                className="w-full flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#151c2c] hover:bg-slate-100 dark:hover:bg-[#1c2538] border border-slate-200 dark:border-slate-800 text-left cursor-pointer"
              >
                <Globe className="w-4 h-4 text-slate-500 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">Publication web</p>
                  <p className="text-[11px] text-slate-500">Mettre en ligne avec lien public ou privé.</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSubView('security')}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#151c2c] hover:bg-slate-100 dark:hover:bg-[#1c2538] border border-slate-200 dark:border-slate-800 text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  {findings.length > 0 ? (
                    <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  )}
                  <div>
                    <p className="text-xs font-semibold">Centre de sécurité</p>
                    <p className="text-[11px] text-slate-500">
                      {findings.length === 0
                        ? 'Aucune vulnérabilité détectée.'
                        : `${findings.length} alerte(s) détectée(s).`}
                    </p>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => { onExportZip(); onClose(); }}
                className="w-full flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#151c2c] hover:bg-slate-100 dark:hover:bg-[#1c2538] border border-slate-200 dark:border-slate-800 text-left cursor-pointer"
              >
                <Download className="w-4 h-4 text-slate-500 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">Exporter en ZIP</p>
                  <p className="text-[11px] text-slate-500">Télécharger l&apos;ensemble des fichiers sources.</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSubView('guide')}
                className="w-full flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#151c2c] hover:bg-slate-100 dark:hover:bg-[#1c2538] border border-slate-200 dark:border-slate-800 text-left cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-slate-500 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">Commandes Terminal &amp; guide</p>
                  <p className="text-[11px] text-slate-500">Web React/Tailwind, Python 3 et vérification automatique.</p>
                </div>
              </button>
            </div>
          )}

          {subView === 'security' && (
            <div className="space-y-3">
              {findings.length === 0 ? (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-5 text-center space-y-1.5">
                  <ShieldCheck className="w-7 h-7 text-emerald-500 mx-auto" />
                  <p className="text-sm font-semibold">Aucune faille détectée</p>
                  <p className="text-xs text-slate-500">Aucun secret exposé, aucun eval() ni injection critique.</p>
                </div>
              ) : (
                <>
                  {findings.map((f) => (
                    <div key={f.id} className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">{f.title}</span>
                        <span className="text-[10px] font-mono text-slate-500">{f.file}</span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">{f.detail}</p>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const summary = findings.map((f) => `- [${f.file}] ${f.title}: ${f.detail}`).join('\n');
                      onClose();
                      onFixSecurityWithAi(`Corrige ces alertes de sécurité :\n${summary}`);
                    }}
                    className="w-full rounded-md bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    Corriger automatiquement
                  </button>
                </>
              )}
            </div>
          )}

          {subView === 'guide' && (
            <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <div className="rounded-lg bg-slate-50 dark:bg-[#151c2c] border border-slate-200 dark:border-slate-800 p-3">
                <p className="font-semibold text-slate-900 dark:text-white mb-1">Accès au Terminal par l&apos;Agent</p>
                <p>Après chaque génération, Agent Delmas peut lancer <code className="px-1 bg-slate-200 dark:bg-slate-800 rounded">check</code>, <code className="px-1 bg-slate-200 dark:bg-slate-800 rounded">audit</code> ou <code className="px-1 bg-slate-200 dark:bg-slate-800 rounded">python main.py</code> dans le Terminal et corriger automatiquement les erreurs détectées.</p>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-[#151c2c] border border-slate-200 dark:border-slate-800 p-3">
                <p className="font-semibold text-slate-900 dark:text-white mb-1">Web &amp; Python 3</p>
                <p>Support natif de React, TypeScript, Tailwind CSS, HTML/CSS/JS et Python 3 (Pyodide WebAssembly).</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
