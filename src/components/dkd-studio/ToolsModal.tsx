import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CreditCard,
  Download,
  Globe,
  HardDrive,
  LayoutTemplate,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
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
    <div className="fixed inset-0 z-[9998] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl bg-[#141720] border border-white/15 shadow-2xl text-neutral-100">
        {/* En-tête */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between sticky top-0 bg-[#141720] z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-orange-400">
              <Wrench className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                {subView === 'security'
                  ? 'Centre de Sécurité'
                  : subView === 'guide'
                  ? 'Guide Agent Delmas Codeur'
                  : 'Outils & Paramètres DKD Studio'}
              </h2>
              <p className="text-[11px] text-neutral-400">Connecté à votre compte StudyCloud</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {subView !== 'menu' && (
              <button
                type="button"
                onClick={() => setSubView('menu')}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-neutral-300 cursor-pointer"
              >
                Retour
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5">
          {subView === 'menu' && (
            <div className="space-y-2.5">
              {/* Carte Crédits IA & Stockage */}
              <div className="grid grid-cols-2 gap-2.5 mb-3">
                <button
                  type="button"
                  onClick={() => { onClose(); onOpenCredits(); }}
                  className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-left hover:bg-amber-500/15 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between text-amber-300">
                    <span className="text-[11px] font-bold">Crédits IA</span>
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <p className="mt-1.5 text-lg font-black text-white">
                    {credits ? credits.balance.toFixed(1) : '—'}
                  </p>
                  <p className="text-[10px] text-amber-200/80 mt-0.5">Cliquer pour recharger →</p>
                </button>

                <button
                  type="button"
                  onClick={() => { onClose(); onOpenStorage(); }}
                  className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-left hover:bg-sky-500/15 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between text-sky-300">
                    <span className="text-[11px] font-bold">Stockage projet</span>
                    <HardDrive className="w-4 h-4" />
                  </div>
                  <p className="mt-1.5 text-lg font-black text-white">
                    {formatBytes(projectSizeBytes)}
                  </p>
                  <p className="text-[10px] text-sky-200/80 mt-0.5">Voir Mon Stockage →</p>
                </button>
              </div>

              <button
                type="button"
                onClick={() => { onClose(); onOpenPlanner(); }}
                className="w-full flex items-center gap-3 p-3.5 rounded-xl bg-[#1a1d27] hover:bg-[#222633] border border-white/10 text-left cursor-pointer transition-colors"
              >
                <LayoutTemplate className="w-5 h-5 text-blue-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">Plan &amp; Conception de l'Application</p>
                  <p className="text-[11px] text-neutral-400">Rédiger votre cahier des charges puis le soumettre à Agent Delmas.</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => { onClose(); onOpenPublish(); }}
                className="w-full flex items-center gap-3 p-3.5 rounded-xl bg-[#1a1d27] hover:bg-[#222633] border border-white/10 text-left cursor-pointer transition-colors"
              >
                <Globe className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">Publication &amp; Domaine StudyCloud</p>
                  <p className="text-[11px] text-neutral-400">Mettre en ligne votre site web avec un lien public ou privé.</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSubView('security')}
                className="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#1a1d27] hover:bg-[#222633] border border-white/10 text-left cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-3">
                  {findings.length > 0 ? (
                    <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                  )}
                  <div>
                    <p className="text-xs font-bold text-white">Centre de Sécurité</p>
                    <p className="text-[11px] text-neutral-400">
                      {findings.length === 0
                        ? 'Aucune vulnérabilité détectée dans vos fichiers.'
                        : `${findings.length} alerte(s) de sécurité détectée(s).`}
                    </p>
                  </div>
                </div>
                {findings.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                    {findings.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => { onExportZip(); onClose(); }}
                className="w-full flex items-center gap-3 p-3.5 rounded-xl bg-[#1a1d27] hover:bg-[#222633] border border-white/10 text-left cursor-pointer transition-colors"
              >
                <Download className="w-5 h-5 text-purple-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">Exporter le projet complet (.ZIP)</p>
                  <p className="text-[11px] text-neutral-400">Téléchargez tous vos fichiers sources sur votre ordinateur ou téléphone.</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSubView('guide')}
                className="w-full flex items-center gap-3 p-3.5 rounded-xl bg-[#1a1d27] hover:bg-[#222633] border border-white/10 text-left cursor-pointer transition-colors"
              >
                <BookOpen className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-white">Bien utiliser Agent Delmas Codeur</p>
                  <p className="text-[11px] text-neutral-400">Astuces pour obtenir des sites web et programmes Python parfaits.</p>
                </div>
              </button>
            </div>
          )}

          {subView === 'security' && (
            <div className="space-y-3">
              {findings.length === 0 ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-2">
                  <ShieldCheck className="w-8 h-8 text-emerald-400 mx-auto" />
                  <p className="text-sm font-bold text-emerald-200">Projet sain et sécurisé</p>
                  <p className="text-xs text-neutral-300">
                    Aucune clé API exposée, aucun `eval()` dangereux et aucune injection critique détectés.
                  </p>
                </div>
              ) : (
                <>
                  {findings.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-rose-200">{f.title}</span>
                        <span className="text-[10px] font-mono text-neutral-400">{f.file}</span>
                      </div>
                      <p className="text-[11px] text-neutral-300 leading-relaxed">{f.detail}</p>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const summary = findings.map((f) => `- [${f.file}] ${f.title}: ${f.detail}`).join('\n');
                      onClose();
                      onFixSecurityWithAi(`Corrige ces alertes de sécurité dans mon projet :\n${summary}`);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 hover:bg-orange-600 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    Corriger automatiquement avec Agent Delmas
                  </button>
                </>
              )}
            </div>
          )}

          {subView === 'guide' && (
            <div className="space-y-3 text-xs text-neutral-300 leading-relaxed">
              <div className="rounded-xl bg-[#1a1d27] border border-white/10 p-3.5">
                <p className="font-bold text-white mb-1">1. Sites Web &amp; Apps React + Tailwind</p>
                <p>Décrivez le style souhaité (ex. sombre moderne, couleurs, sections, boutons) ou joignez une capture d'écran avec l'icône Image : Agent Delmas crée tous les composants avec Tailwind CSS et icônes Lucide.</p>
              </div>
              <div className="rounded-xl bg-[#1a1d27] border border-white/10 p-3.5">
                <p className="font-bold text-white mb-1">2. Mode Agent vs Mode Lite</p>
                <p>Utilisez <strong>Agent</strong> pour créer une nouvelle page ou refaire tout le design, et <strong>Lite</strong> pour un petit ajustement rapide afin d'économiser vos Crédits IA.</p>
              </div>
              <div className="rounded-xl bg-[#1a1d27] border border-white/10 p-3.5">
                <p className="font-bold text-white mb-1">3. Exécution Python 3 réelle</p>
                <p>Créez un projet Python ou un fichier <code>.py</code> et cliquez sur <strong>Exécuter ▶</strong> (ou tapez <code>python main.py</code> dans le Terminal) pour exécuter Python 3 directement dans votre navigateur.</p>
              </div>
              <div className="rounded-xl bg-[#1a1d27] border border-white/10 p-3.5">
                <p className="font-bold text-white mb-1">4. Partager votre création en 1 clic</p>
                <p>Cliquez sur <strong>Publier</strong> pour obtenir immédiatement un vrai lien web partageable, en mode Public ou protégé par clé secrète.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
