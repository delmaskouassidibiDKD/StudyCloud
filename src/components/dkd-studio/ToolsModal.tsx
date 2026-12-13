import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  GitBranch,
  KeyRound,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  CreditWalletIcon,
  GoldenBookIcon,
  ProjectClipboardIcon,
  AgentSkillsLogo,
  PublicationGlobeLogo,
  TranslatorGlobeIcon,
} from './UserOriginalIcons';
import { scanProjectSecurity } from './securityScanner';
import { StudioCreditsState } from './types';

interface ToolsModalProps {
  files: Record<string, string>;
  projectSizeBytes: number;
  credits: StudioCreditsState | null;
  secretsCount?: number;
  initialSubView?: 'menu' | 'security' | 'guide';
  onOpenCredits: () => void;
  onOpenStorage: () => void;
  onOpenPlanner: () => void;
  onOpenPublish: () => void;
  onOpenSecrets?: () => void;
  onOpenGitHubExport?: () => void;
  onOpenGlobalSearch?: () => void;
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
  secretsCount = 0,
  initialSubView = 'menu',
  onOpenCredits,
  onOpenStorage,
  onOpenPlanner,
  onOpenPublish,
  onOpenSecrets,
  onOpenGitHubExport,
  onOpenGlobalSearch,
  onExportZip,
  onFixSecurityWithAi,
  onClose,
}) => {
  const [subView, setSubView] = useState<'menu' | 'security' | 'guide'>(initialSubView);
  const findings = useMemo(() => scanProjectSecurity(files), [files]);

  const modalNode = (
    <div
      className="fixed inset-0 z-[100010] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl bg-[#18181b] border border-neutral-800 shadow-2xl text-neutral-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête fidèle à WrenchDrawer.tsx */}
        <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between sticky top-0 bg-[#18181b] z-10">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-4 h-4 text-neutral-300" />
            <h2 className="text-sm font-bold text-white">
              {subView === 'security'
                ? 'Centre de sécurité'
                : subView === 'guide'
                ? 'Apprendre à bien coder avec Agent Delmas'
                : 'Outils'}
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            {subView !== 'menu' && (
              <button
                type="button"
                onClick={() => setSubView('menu')}
                className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-200 cursor-pointer"
              >
                Retour
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-neutral-800 border border-neutral-700 hover:bg-neutral-700 text-neutral-200 flex items-center justify-center text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-4 space-y-2">
          {subView === 'menu' && (
            <>
              {/* 1. Crédits & Abonnement (avec son icône CreditWalletIcon) */}
              <button
                type="button"
                onClick={() => { onClose(); onOpenCredits(); }}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
              >
                <CreditWalletIcon className="w-9 h-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-white">Crédits &amp; Abonnement</p>
                    <span className="text-[11px] font-semibold text-emerald-400">
                      {credits ? `${credits.balance.toFixed(1)} cr.` : ''}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Vérifier vos crédits restants ou recharger depuis StudyCloud.
                  </p>
                </div>
              </button>

              {/* 2. Apprendre à bien coder et utiliser Agent Delmas (GoldenBookIcon) */}
              <button
                type="button"
                onClick={() => setSubView('guide')}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
              >
                <GoldenBookIcon className="w-9 h-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white">Apprendre à bien coder &amp; utiliser Agent Delmas</p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Guide pratique Web, Python 3 et commandes Terminal de l&apos;agent.
                  </p>
                </div>
              </button>

              {/* 3. Plan & Conception (ProjectClipboardIcon) */}
              <button
                type="button"
                onClick={() => { onClose(); onOpenPlanner(); }}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
              >
                <ProjectClipboardIcon className="w-9 h-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white">Plan &amp; Conception de l&apos;Application</p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Écrire le plan et la structure dans une page dédiée puis le soumettre à l&apos;agent.
                  </p>
                </div>
              </button>

              {/* 4. Publication (PublicationGlobeLogo) */}
              <button
                type="button"
                onClick={() => { onClose(); onOpenPublish(); }}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
              >
                <PublicationGlobeLogo className="w-9 h-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white">Publication</p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Publier une version partagée de votre site sur Internet (Public ou Privé).
                  </p>
                </div>
              </button>

              {/* 5. Compétences de l'agent & Terminal (AgentSkillsLogo) */}
              <button
                type="button"
                onClick={() => setSubView('security')}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
              >
                <AgentSkillsLogo className="w-9 h-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-white">Centre de sécurité</p>
                    <span className={`text-[11px] font-semibold ${findings.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {findings.length === 0 ? 'Sain' : `${findings.length} alerte(s)`}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Détecter les vulnérabilités, clés exposées et injections dangereuses.
                  </p>
                </div>
              </button>

              {/* 6. Stockage StudyCloud (TranslatorGlobeIcon / Storage) */}
              <button
                type="button"
                onClick={() => { onClose(); onOpenStorage(); }}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
              >
                <TranslatorGlobeIcon className="w-9 h-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-white">Mon Stockage StudyCloud</p>
                    <span className="text-[11px] text-neutral-400">{formatBytes(projectSizeBytes)}</span>
                  </div>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Gérer le stockage D1/R2 de vos projets et sites publiés.
                  </p>
                </div>
              </button>

              {/* 7. Secrets & Variables .env */}
              {onOpenSecrets && (
                <button
                  type="button"
                  onClick={() => { onClose(); onOpenSecrets(); }}
                  className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4 text-amber-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-white">Secrets &amp; Variables (.env)</p>
                      <span className="text-[11px] font-semibold text-amber-300">
                        {secretsCount > 0 ? `${secretsCount} active(s)` : 'Isolé'}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      Gérer vos clés API et variables Vite/Serveur en toute sécurité (hors code &amp; Git).
                    </p>
                  </div>
                </button>
              )}

              {/* 8. Recherche globale (Ctrl+Shift+F) */}
              {onOpenGlobalSearch && (
                <button
                  type="button"
                  onClick={() => { onClose(); onOpenGlobalSearch(); }}
                  className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                    <Search className="w-4 h-4 text-sky-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-white">Recherche &amp; Remplacement global</p>
                      <span className="text-[10px] font-mono text-neutral-400">Ctrl+Shift+F</span>
                    </div>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      Chercher et remplacer instantanément dans tous les fichiers du projet.
                    </p>
                  </div>
                </button>
              )}

              {/* 9. Exporter & Pousser sur GitHub */}
              {onOpenGitHubExport && (
                <button
                  type="button"
                  onClick={() => { onClose(); onOpenGitHubExport(); }}
                  className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center shrink-0">
                    <GitBranch className="w-4 h-4 text-orange-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white">Exporter &amp; Pousser sur GitHub</p>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      Créer un dépôt ou pousser en 1 commit atomique (avec .gitignore auto et .env exclu).
                    </p>
                  </div>
                </button>
              )}

              {/* 10. Exporter le projet (.ZIP) */}
              <button
                type="button"
                onClick={() => { onExportZip(); onClose(); }}
                className="w-full flex items-center gap-3.5 p-3 rounded-xl bg-[#1e1e22] hover:bg-[#27272c] border border-neutral-800 text-left cursor-pointer transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-neutral-900 border border-neutral-700 flex items-center justify-center shrink-0">
                  <Download className="w-4 h-4 text-neutral-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white">Exporter le projet (.ZIP)</p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Télécharger tous vos fichiers sources.
                  </p>
                </div>
              </button>
            </>
          )}

          {subView === 'security' && (
            <div className="space-y-3 p-1">
              {findings.length === 0 ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-2">
                  <ShieldCheck className="w-8 h-8 text-emerald-400 mx-auto" />
                  <p className="text-sm font-bold text-emerald-200">Aucune vulnérabilité détectée</p>
                  <p className="text-xs text-neutral-300">
                    Vos fichiers ne contiennent aucune clé API exposée ni injection dangereuse.
                  </p>
                </div>
              ) : (
                <>
                  {findings.map((f) => (
                    <div key={f.id} className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-rose-200 flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5" /> {f.title}
                        </span>
                        <span className="text-[10px] font-mono text-neutral-400">{f.file}</span>
                      </div>
                      <p className="text-[11px] text-neutral-300">{f.detail}</p>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const summary = findings.map((f) => `- [${f.file}] ${f.title}: ${f.detail}`).join('\n');
                      onClose();
                      onFixSecurityWithAi(`Corrige ces alertes de sécurité :\n${summary}`);
                    }}
                    className="w-full rounded-xl bg-white text-neutral-900 hover:bg-neutral-200 px-4 py-2.5 text-xs font-bold cursor-pointer"
                  >
                    Corriger avec Agent Delmas
                  </button>
                </>
              )}
            </div>
          )}

          {subView === 'guide' && (
            <div className="space-y-2.5 p-1 text-xs text-neutral-300 leading-relaxed">
              <div className="rounded-xl bg-[#1e1e22] border border-neutral-800 p-3.5">
                <p className="font-bold text-white mb-1">1. Conteneur Linux isolé &amp; Terminal réel</p>
                <p>Agent Delmas exécute de vraies commandes Linux : <code className="px-1 bg-neutral-800 rounded">npm run build</code>, <code className="px-1 bg-neutral-800 rounded">npx tsc --noEmit</code>, <code className="px-1 bg-neutral-800 rounded">npm install</code> et <code className="px-1 bg-neutral-800 rounded">python3 main.py</code> pour compiler et vérifier automatiquement votre application.</p>
              </div>
              <div className="rounded-xl bg-[#1e1e22] border border-neutral-800 p-3.5">
                <p className="font-bold text-white mb-1">2. Web (React / Tailwind / Vite) &amp; Python 3</p>
                <p>Créez des applications modernes visibles dans l&apos;émulateur (Bureau, Tablette, iPhone, Samsung, Pixel...) avec Mode Design Visuel 0 crédit, ou des scripts Python 3 dans le conteneur Linux.</p>
              </div>
              <div className="rounded-xl bg-[#1e1e22] border border-neutral-800 p-3.5">
                <p className="font-bold text-white mb-1">3. Publication en 1 clic</p>
                <p>Utilisez le bouton Globe en haut pour compiler avec Vite et publier sur Internet via StudyCloud R2 (lien public ou protégé par clé, avec QR Code mobile).</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
