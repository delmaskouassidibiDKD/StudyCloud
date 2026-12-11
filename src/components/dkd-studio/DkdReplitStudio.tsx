import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Code2,
  FolderOpen,
  Globe,
  LayoutPanelLeft,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Rocket,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import { ViewerSuperExpandButton } from '../ViewerSuperExpandButton';
import {
  useViewerExpandLevel,
  setViewerExpandLevel,
  resetViewerExpand,
} from '../../utils/viewerExpandManager';
import {
  StudioChatMessage,
  StudioConsoleEntry,
  StudioCreditsState,
  StudioModelOption,
  StudioProjectFull,
  StudioProjectSummary,
  StudioTemplateId,
} from './types';
import {
  deleteStudioProject,
  fetchStudioModelsAndCredits,
  getStudioProject,
  listStudioProjects,
  publishStudioSite,
  runStudioCoderAgent,
  saveStudioProject,
  unpublishStudioSite,
} from './studioApi';
import { getTemplateById, STUDIO_TEMPLATES } from './templates';
import { bundleProjectToHtml } from './previewBundler';
import { runPythonProject, stopPythonExecution } from './pythonRunner';
import { CodeEditor } from './CodeEditor';
import { FileExplorer } from './FileExplorer';
import { TerminalConsole } from './TerminalConsole';
import { PreviewPane } from './PreviewPane';
import { AgentChatPane } from './AgentChatPane';
import { PlannerModal } from './PlannerModal';
import { PublishModal } from './PublishModal';
import { ToolsModal } from './ToolsModal';

interface DkdReplitStudioProps {
  onBack: () => void;
}

type DesktopLayout = 'full' | 'agent-preview' | 'code-preview';
type MobileTab = 'agent' | 'code' | 'preview' | 'console';

function nowTimeStr(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function createLocalProject(name: string, templateId: StudioTemplateId): StudioProjectFull {
  const tpl = getTemplateById(templateId);
  const nowIso = new Date().toISOString();
  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    description: tpl.description,
    template: tpl.id,
    files: { ...tpl.files },
    sizeBytes: new TextEncoder().encode(JSON.stringify(tpl.files)).byteLength,
    publishedSlug: null,
    publishedUrl: null,
    isPublished: false,
    accessType: 'public',
    accessKey: '',
    publishedAt: null,
    publishHistory: [],
    chatHistory: [],
    plannerHtml: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export const DkdReplitStudio: React.FC<DkdReplitStudioProps> = ({ onBack }) => {
  const viewerExpandLevel = useViewerExpandLevel();

  // Projets & éditeur
  const [projectsList, setProjectsList] = useState<StudioProjectSummary[]>([]);
  const [project, setProject] = useState<StudioProjectFull>(() =>
    createLocalProject('Mon Projet DKD', 'web-react')
  );
  const [openTabs, setOpenTabs] = useState<string[]>(['src/App.tsx']);
  const [activeFile, setActiveFile] = useState<string>('src/App.tsx');
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [syncState, setSyncState] = useState<'saved' | 'saving' | 'offline'>('saved');

  // Layout Desktop & Mobile
  const [desktopLayout, setDesktopLayout] = useState<DesktopLayout>('full');
  const [desktopLeftTab, setDesktopLeftTab] = useState<'agent' | 'files'>('agent');
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('agent');
  const [mobileFilesDrawerOpen, setMobileFilesDrawerOpen] = useState(false);

  // Modales & menus
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjTemplate, setNewProjTemplate] = useState<StudioTemplateId>('web-react');
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  // IA & Crédits
  const [models, setModels] = useState<StudioModelOption[]>([
    { id: 'agent-delmas', name: 'Agent Delmas (Auto Code & Design)', badge: 'Recommandé' },
  ]);
  const [selectedModel, setSelectedModel] = useState<string>('agent-delmas');
  const [credits, setCredits] = useState<StudioCreditsState | null>(null);
  const [isAgentRunning, setIsAgentRunning] = useState(false);

  // Console, Python & Preview
  const [consoleEntries, setConsoleEntries] = useState<StudioConsoleEntry[]>([]);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [isPythonRunning, setIsPythonRunning] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHydratingRef = useRef<boolean>(true);

  const showBanner = useCallback((type: 'success' | 'error', message: string) => {
    setBanner({ type, message });
    setTimeout(() => {
      setBanner((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  }, []);

  const pushConsole = useCallback(
    (level: StudioConsoleEntry['level'], text: string, source?: string) => {
      setConsoleEntries((prev) => [
        ...prev.slice(-180),
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          level,
          text,
          timestamp: nowTimeStr(),
          source,
        },
      ]);
    },
    []
  );

  // Nettoyage agrandissement et worker Python au démontage
  useEffect(() => {
    return () => {
      resetViewerExpand();
      stopPythonExecution();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Touche Échap pour quitter le super-agrandissement
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && viewerExpandLevel >= 1) {
        resetViewerExpand();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerExpandLevel]);

  // Écoute des logs/erreurs renvoyés par la sandbox Preview
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'DKD_PREVIEW_CONSOLE') {
        const lvl = ['log', 'info', 'warn', 'error'].includes(e.data.level)
          ? e.data.level
          : 'log';
        pushConsole(lvl, String(e.data.text || ''), String(e.data.source || 'preview'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pushConsole]);

  const selectProjectIntoEditor = useCallback((proj: StudioProjectFull) => {
    isHydratingRef.current = true;
    setProject(proj);
    const keys = Object.keys(proj.files || {});
    const preferred =
      keys.find((k) => k === 'src/App.tsx') ||
      keys.find((k) => k === 'index.html') ||
      keys.find((k) => k === 'main.py') ||
      keys[0] ||
      '';
    setActiveFile(preferred);
    setOpenTabs(preferred ? [preferred] : []);
    setConsoleEntries([]);
    setPreviewNonce((n) => n + 1);
    setTimeout(() => {
      isHydratingRef.current = false;
    }, 200);
  }, []);

  // Chargement initial : modèles/crédits + projets Cloud
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      setIsLoadingProjects(true);
      const [modelsRes, projList] = await Promise.all([
        fetchStudioModelsAndCredits().catch(() => null),
        listStudioProjects().catch(() => null),
      ]);

      if (cancelled) return;

      if (modelsRes) {
        if (modelsRes.models.length > 0) setModels(modelsRes.models);
        if (modelsRes.credits) setCredits(modelsRes.credits);
      }

      if (projList && projList.length > 0) {
        setProjectsList(projList);
        try {
          const full = await getStudioProject(projList[0].id);
          if (!cancelled) {
            selectProjectIntoEditor(full);
            setSyncState('saved');
          }
        } catch {
          if (!cancelled) setSyncState('offline');
        }
      } else {
        // Premier accès : créer un projet initial React + Tailwind et le synchroniser
        const starter = createLocalProject('Mon Projet DKD', 'web-react');
        selectProjectIntoEditor(starter);
        try {
          const saved = await saveStudioProject({
            id: starter.id,
            name: starter.name,
            description: starter.description,
            template: starter.template,
            files: starter.files,
            chatHistory: [],
            plannerHtml: '',
          });
          if (!cancelled) {
            setSyncState('saved');
            setProjectsList([
              {
                id: starter.id,
                name: starter.name,
                description: starter.description,
                template: starter.template,
                sizeBytes: saved.sizeBytes,
                filesCount: Object.keys(starter.files).length,
                publishedSlug: null,
                publishedUrl: null,
                isPublished: false,
                accessType: 'public',
                publishedAt: null,
                createdAt: starter.createdAt,
                updatedAt: saved.updatedAt,
              },
            ]);
          }
        } catch {
          if (!cancelled) setSyncState('offline');
        }
      }

      if (!cancelled) {
        setIsLoadingProjects(false);
        isHydratingRef.current = false;
      }
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [selectProjectIntoEditor]);

  // Sauvegarde Cloud automatique (debounce 1.4s)
  const persistProjectNow = useCallback(async (target: StudioProjectFull) => {
    setSyncState('saving');
    try {
      const res = await saveStudioProject({
        id: target.id,
        name: target.name,
        description: target.description,
        template: target.template,
        files: target.files,
        chatHistory: target.chatHistory,
        plannerHtml: target.plannerHtml,
      });
      setSyncState('saved');
      setProject((prev) =>
        prev.id === target.id ? { ...prev, sizeBytes: res.sizeBytes, updatedAt: res.updatedAt } : prev
      );
      setProjectsList((prev) => {
        const exists = prev.some((p) => p.id === target.id);
        const summary: StudioProjectSummary = {
          id: target.id,
          name: target.name,
          description: target.description,
          template: target.template,
          sizeBytes: res.sizeBytes,
          filesCount: Object.keys(target.files).length,
          publishedSlug: target.publishedSlug,
          publishedUrl: target.publishedUrl,
          isPublished: target.isPublished,
          accessType: target.accessType,
          publishedAt: target.publishedAt,
          createdAt: target.createdAt,
          updatedAt: res.updatedAt,
        };
        if (exists) {
          return prev.map((p) => (p.id === target.id ? summary : p));
        }
        return [summary, ...prev];
      });
    } catch {
      setSyncState('offline');
    }
  }, []);

  useEffect(() => {
    if (isHydratingRef.current || isLoadingProjects) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSyncState('saving');
    saveTimerRef.current = setTimeout(() => {
      persistProjectNow(project);
    }, 1400);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [project.files, project.chatHistory, project.plannerHtml, project.name, isLoadingProjects, persistProjectNow]);

  // Compilation HTML temps réel (Preview)
  const previewHtml = useMemo(
    () =>
      bundleProjectToHtml({
        files: project.files,
        projectName: project.name,
        includeConsoleBridge: true,
      }),
    [project.files, project.name]
  );

  // Actions fichiers
  const handleSelectFile = useCallback((path: string) => {
    setActiveFile(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setMobileFilesDrawerOpen(false);
  }, []);

  const handleCloseTab = useCallback(
    (path: string) => {
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t !== path);
        if (activeFile === path) {
          setActiveFile(next[next.length - 1] || '');
        }
        return next;
      });
    },
    [activeFile]
  );

  const handleChangeFile = useCallback((path: string, content: string) => {
    setProject((prev) => ({
      ...prev,
      files: { ...prev.files, [path]: content },
    }));
  }, []);

  const handleCreateFile = useCallback((path: string, initialContent = '') => {
    setProject((prev) => ({
      ...prev,
      files: { ...prev.files, [path]: initialContent },
    }));
    setActiveFile(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
  }, []);

  const handleRenameFile = useCallback(
    (oldPath: string, newPath: string) => {
      setProject((prev) => {
        const nextFiles = { ...prev.files };
        const val = nextFiles[oldPath] ?? '';
        delete nextFiles[oldPath];
        nextFiles[newPath] = val;
        return { ...prev, files: nextFiles };
      });
      setOpenTabs((prev) => prev.map((t) => (t === oldPath ? newPath : t)));
      if (activeFile === oldPath) setActiveFile(newPath);
    },
    [activeFile]
  );

  const handleDeleteFile = useCallback(
    (path: string) => {
      setProject((prev) => {
        const nextFiles = { ...prev.files };
        delete nextFiles[path];
        return { ...prev, files: nextFiles };
      });
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t !== path);
        if (activeFile === path) setActiveFile(next[0] || '');
        return next;
      });
    },
    [activeFile]
  );

  // Exécution Python (Pyodide WebAssembly)
  const handleRunPython = useCallback(
    (entryOverride?: string) => {
      const pyFiles = Object.keys(project.files).filter((k) => k.endsWith('.py'));
      const entry =
        entryOverride ||
        (activeFile.endsWith('.py') ? activeFile : null) ||
        pyFiles.find((k) => k === 'main.py') ||
        pyFiles[0];

      if (!entry) {
        pushConsole('warn', 'Aucun fichier .py trouvé dans ce projet.', 'python');
        return;
      }

      setTerminalCollapsed(false);
      setIsPythonRunning(true);
      pushConsole('system', `➜ python3 ${entry}`, 'python');

      runPythonProject(project.files, entry, {
        onStatus: (msg) => pushConsole('system', msg, 'python'),
        onStdout: (line) => pushConsole('python', line, 'python'),
        onStderr: (line) => pushConsole('error', line, 'python'),
        onDone: (ok, ms) => {
          setIsPythonRunning(false);
          pushConsole(
            ok ? 'system' : 'error',
            ok ? `✓ Programme Python terminé (${ms} ms)` : `✗ Exécution interrompue avec erreur (${ms} ms)`,
            'python'
          );
        },
      });
    },
    [project.files, activeFile, pushConsole]
  );

  const handleRunActiveProject = useCallback(() => {
    const hasWeb = Object.keys(project.files).some((k) => /\.(html|tsx|jsx)$/i.test(k));
    const isPySelected = activeFile.endsWith('.py');
    if (isPySelected || (!hasWeb && Object.keys(project.files).some((k) => k.endsWith('.py')))) {
      handleRunPython();
      if (window.innerWidth < 1024) setMobileTab('console');
      return;
    }
    setConsoleEntries([]);
    setPreviewNonce((n) => n + 1);
    pushConsole('system', `✓ Aperçu Web recompilé (${Object.keys(project.files).length} fichiers)`, 'preview');
    if (window.innerWidth < 1024) setMobileTab('preview');
  }, [project.files, activeFile, handleRunPython, pushConsole]);

  // Commandes interactives du Terminal
  const handleTerminalCommand = useCallback(
    (rawCmd: string) => {
      pushConsole('system', `➜ ~/workspace $ ${rawCmd}`, 'terminal');
      const parts = rawCmd.trim().split(/\s+/);
      const bin = (parts[0] || '').toLowerCase();
      const arg = parts.slice(1).join(' ');

      if (bin === 'clear' || bin === 'cls') {
        setConsoleEntries([]);
      } else if (bin === 'help') {
        pushConsole(
          'info',
          'Commandes disponibles : ls, cat <fichier>, touch <fichier>, rm <fichier>, python <fichier.py>, run, clear, help',
          'terminal'
        );
      } else if (bin === 'ls') {
        const list = Object.keys(project.files).sort();
        pushConsole('log', list.length ? list.join('   ') : '(dossier vide)', 'terminal');
      } else if (bin === 'cat') {
        if (!arg || project.files[arg] === undefined) {
          pushConsole('error', `cat: fichier introuvable « ${arg} »`, 'terminal');
        } else {
          pushConsole('log', project.files[arg].slice(0, 3000), 'terminal');
        }
      } else if (bin === 'touch') {
        if (!arg) pushConsole('error', 'Usage : touch src/nouveau.tsx', 'terminal');
        else {
          handleCreateFile(arg, '');
          pushConsole('info', `Fichier créé : ${arg}`, 'terminal');
        }
      } else if (bin === 'rm') {
        if (!arg || project.files[arg] === undefined) {
          pushConsole('error', `rm: fichier introuvable « ${arg} »`, 'terminal');
        } else {
          handleDeleteFile(arg);
          pushConsole('info', `Fichier supprimé : ${arg}`, 'terminal');
        }
      } else if (bin === 'python' || bin === 'python3') {
        handleRunPython(arg || undefined);
      } else if (bin === 'run' || bin === 'dev' || bin === 'build') {
        handleRunActiveProject();
      } else {
        pushConsole('warn', `Commande non reconnue : « ${bin} ». Tapez help pour la liste.`, 'terminal');
      }
    },
    [project.files, pushConsole, handleCreateFile, handleDeleteFile, handleRunPython, handleRunActiveProject]
  );

  // Ouverture tarification / stockage StudyCloud
  const openStudyCloudPricing = useCallback((tab: 'ai' | 'storage' = 'ai') => {
    resetViewerExpand();
    window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab } }));
  }, []);

  // Appel Agent Delmas Codeur (Multi-fichiers + Crédits IA StudyCloud)
  const invokeAgent = useCallback(
    async (params: {
      prompt: string;
      mode: 'agent' | 'lite' | 'plan' | 'fix';
      imageDataUrl?: string | null;
      displayPrompt?: string;
    }) => {
      if (isAgentRunning) return;
      const userMsg: StudioChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: params.displayPrompt || params.prompt || 'Reproduire cette maquette UI',
        timestamp: new Date().toISOString(),
        mode: params.mode,
        imagePreview: params.imageDataUrl || undefined,
      };

      const snapshotBefore = { ...project.files };
      const recentErrors = consoleEntries
        .filter((c) => c.level === 'error')
        .slice(-5)
        .map((c) => c.text);

      setProject((prev) => ({
        ...prev,
        chatHistory: [...prev.chatHistory, userMsg],
      }));
      setIsAgentRunning(true);

      try {
        const res = await runStudioCoderAgent({
          prompt: params.prompt,
          mode: params.mode,
          modelId: selectedModel,
          projectName: project.name,
          template: project.template,
          activeFile,
          files: project.files,
          history: project.chatHistory.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          imageDataUrl: params.imageDataUrl,
          consoleErrors: recentErrors,
        });

        let updatedFiles = { ...project.files };
        let firstWrittenFile = '';

        for (const op of res.operations || []) {
          if (op.action === 'write' && op.path) {
            updatedFiles[op.path] = op.content ?? '';
            if (!firstWrittenFile) firstWrittenFile = op.path;
          } else if (op.action === 'delete' && op.path) {
            delete updatedFiles[op.path];
          }
        }

        const assistantMsg: StudioChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.summary,
          timestamp: new Date().toISOString(),
          mode: params.mode,
          modelDisplay: res.modelDisplay,
          operations: (res.operations || []).map((o) => ({ action: o.action, path: o.path })),
          creditsSpent: res.credits?.spent,
          snapshotBefore: (res.operations || []).length > 0 ? snapshotBefore : undefined,
        };

        setProject((prev) => ({
          ...prev,
          files: updatedFiles,
          chatHistory: [...prev.chatHistory, assistantMsg],
        }));

        if (res.credits) {
          setCredits((prev) => ({
            balance: res.credits!.remaining,
            giftRemaining: res.credits!.giftRemaining,
            purchasedRemaining: res.credits!.purchasedRemaining,
            totalConsumed: (prev?.totalConsumed || 0) + res.credits!.spent,
            tokensPerCredit: prev?.tokensPerCredit || 10000,
          }));
        }

        if ((res.operations || []).length > 0) {
          setConsoleEntries([]);
          setPreviewNonce((n) => n + 1);
          if (firstWrittenFile) {
            setActiveFile(firstWrittenFile);
            setOpenTabs((prev) =>
              prev.includes(firstWrittenFile) ? prev : [...prev, firstWrittenFile]
            );
          }
          pushConsole(
            'system',
            `✨ Agent Delmas a mis à jour ${res.operations.length} fichier(s).`,
            'agent'
          );
        }
      } catch (err: any) {
        const isCreditsErr = err?.code === 'INSUFFICIENT_CREDITS' || err?.status === 402;
        const errMsg: StudioChatMessage = {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: isCreditsErr
            ? '⚠️ Vos Crédits IA StudyCloud sont insuffisants. Cliquez sur le bouton « Crédits IA » en haut pour recharger votre solde.'
            : `⚠️ ${err?.message || 'Erreur lors de la réponse d’Agent Delmas.'}`,
          timestamp: new Date().toISOString(),
        };
        setProject((prev) => ({
          ...prev,
          chatHistory: [...prev.chatHistory, errMsg],
        }));
        if (isCreditsErr) {
          showBanner('error', 'Crédits IA StudyCloud insuffisants.');
        }
      } finally {
        setIsAgentRunning(false);
      }
    },
    [
      isAgentRunning,
      project,
      consoleEntries,
      selectedModel,
      activeFile,
      pushConsole,
      showBanner,
    ]
  );

  // Changement / création / suppression de projet
  const handleSwitchProject = async (id: string) => {
    setProjectMenuOpen(false);
    if (id === project.id) return;
    try {
      const loaded = await getStudioProject(id);
      selectProjectIntoEditor(loaded);
      setSyncState('saved');
    } catch (err: any) {
      showBanner('error', err?.message || 'Impossible de charger ce projet.');
    }
  };

  const handleCreateNewProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newProjName.trim() || 'Nouveau Projet';
    const created = createLocalProject(cleanName, newProjTemplate);
    setNewProjectModalOpen(false);
    setNewProjName('');
    selectProjectIntoEditor(created);
    await persistProjectNow(created);
    showBanner('success', `Projet « ${cleanName} » créé avec succès !`);
  };

  const handleDeleteCurrentProject = async (id: string) => {
    if (!window.confirm('Supprimer définitivement ce projet et son site publié éventuel ?')) return;
    try {
      await deleteStudioProject(id);
      const remaining = projectsList.filter((p) => p.id !== id);
      setProjectsList(remaining);
      if (id === project.id) {
        if (remaining.length > 0) {
          const next = await getStudioProject(remaining[0].id);
          selectProjectIntoEditor(next);
        } else {
          const fresh = createLocalProject('Mon Projet DKD', 'web-react');
          selectProjectIntoEditor(fresh);
          await persistProjectNow(fresh);
        }
      }
      showBanner('success', 'Projet supprimé et stockage libéré.');
    } catch (err: any) {
      showBanner('error', err?.message || 'Erreur lors de la suppression.');
    }
  };

  // Export ZIP global
  const handleExportZip = async () => {
    const zip = new JSZip();
    for (const [p, c] of Object.entries(project.files)) {
      zip.file(p, c);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(project.name || 'dkd-studio').replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Publication réelle 1 clic sur R2
  const handlePublish = async (opts: {
    slug: string;
    title: string;
    logo: string;
    accessType: 'public' | 'private';
    accessKey: string;
  }) => {
    // S'assurer d'abord que le projet existe en base D1
    await persistProjectNow(project);
    const standaloneHtml = bundleProjectToHtml({
      files: project.files,
      projectName: opts.title,
      includeConsoleBridge: false,
    });
    const res = await publishStudioSite({
      projectId: project.id,
      slug: opts.slug,
      title: opts.title,
      logo: opts.logo,
      compiledHtml: standaloneHtml,
      accessType: opts.accessType,
      accessKey: opts.accessKey,
    });
    setProject((prev) => ({
      ...prev,
      publishedSlug: res.slug,
      publishedUrl: res.publishedUrl,
      isPublished: true,
      accessType: opts.accessType,
      accessKey: opts.accessKey,
      publishedAt: res.publishedAt,
      publishHistory: res.publishHistory,
    }));
    showBanner('success', 'Votre site a été publié et est maintenant en ligne !');
  };

  const handleUnpublish = async () => {
    const res = await unpublishStudioSite(project.id);
    setProject((prev) => ({
      ...prev,
      isPublished: false,
      publishHistory: res.publishHistory,
    }));
    showBanner('success', 'Votre site a été retiré d’Internet.');
  };

  const recentErrorStrings = useMemo(
    () => consoleEntries.filter((e) => e.level === 'error').map((e) => e.text),
    [consoleEntries]
  );

  const isSuperExpanded = viewerExpandLevel >= 1;
  const containerClasses = isSuperExpanded
    ? 'fixed inset-0 z-[9990] flex flex-col w-screen h-screen bg-[#0c0e14] overflow-hidden'
    : 'flex flex-col w-full h-[calc(100vh-80px)] min-h-[600px] max-w-[1920px] mx-auto bg-[#0c0e14] rounded-2xl border border-white/10 shadow-2xl overflow-hidden';

  return (
    <div className={containerClasses}>
      {/* Bannière toast globale */}
      {banner && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[10000] px-4 w-full max-w-md pointer-events-none">
          <div
            className={`pointer-events-auto flex items-center gap-3 rounded-2xl px-4 py-3 border shadow-2xl backdrop-blur-xl ${
              banner.type === 'success'
                ? 'bg-[#141a18]/95 border-emerald-500/40 text-emerald-100'
                : 'bg-[#1c1317]/95 border-rose-500/40 text-rose-100'
            }`}
          >
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
            )}
            <p className="text-xs font-medium flex-1">{banner.message}</p>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* BARRE SUPÉRIEURE UNIFIÉE (DESKTOP + MOBILE)                          */}
      {/* ==================================================================== */}
      <header className="flex items-center justify-between px-2.5 sm:px-3.5 py-2 bg-[#141720] border-b border-white/10 shrink-0 gap-2 relative z-30">
        {/* Gauche : Retour + Logo DKD Studio + Sélecteur de projet */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              resetViewerExpand();
              onBack();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-white cursor-pointer shrink-0 transition-colors"
            title="Retour à StudyCloud"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Retour</span>
          </button>

          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <DelmasRobot size={24} />
            <span className="text-xs font-black tracking-tight text-white">DKD Studio</span>
          </div>

          {/* Sélecteur de projet Cloud */}
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setProjectMenuOpen((o) => !o)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#1d2130] hover:bg-[#252a3d] border border-white/10 text-xs font-semibold text-neutral-100 max-w-[160px] sm:max-w-[220px] cursor-pointer transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="truncate">{project.name}</span>
              <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            </button>

            {projectMenuOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-72 max-w-[85vw] rounded-2xl bg-[#181b25] border border-white/15 shadow-2xl z-50 p-2 space-y-1">
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                    Mes projets Cloud ({projectsList.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setNewProjectModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-[11px] font-bold text-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Nouveau
                  </button>
                </div>

                <div className="max-h-60 overflow-y-auto space-y-0.5">
                  {projectsList.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => handleSwitchProject(p.id)}
                      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                        p.id === project.id
                          ? 'bg-orange-500/15 border border-orange-500/35 text-orange-200'
                          : 'hover:bg-white/[0.05] text-neutral-200 border border-transparent'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate">{p.name}</p>
                        <p className="text-[10px] text-neutral-400">
                          {p.filesCount} fichiers {p.isPublished ? '• En ligne' : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCurrentProject(p.id);
                        }}
                        className="p-1 text-neutral-500 hover:text-rose-400 rounded opacity-75 group-hover:opacity-100"
                        title="Supprimer ce projet"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Centre : Bouton Exécuter ▶ + Modes de disposition Desktop */}
        <div className="flex items-center gap-2 shrink-0">
          {isPythonRunning ? (
            <button
              type="button"
              onClick={() => {
                stopPythonExecution();
                setIsPythonRunning(false);
                pushConsole('warn', 'Exécution Python arrêtée par l’utilisateur.', 'python');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer shadow-lg shadow-rose-600/20"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunActiveProject}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shadow-lg shadow-emerald-600/20 transition-colors"
              title="Exécuter / Actualiser le projet"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span className="hidden xs:inline sm:inline">Exécuter</span>
            </button>
          )}

          {/* Switcher disposition Desktop uniquement */}
          <div className="hidden lg:flex items-center gap-0.5 bg-[#0e1017] border border-white/10 p-0.5 rounded-xl text-[11px]">
            <button
              type="button"
              onClick={() => setDesktopLayout('full')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                desktopLayout === 'full' ? 'bg-white/12 text-white' : 'text-neutral-400 hover:text-white'
              }`}
              title="3 colonnes : Agent/Fichiers + Code/Terminal + Aperçu"
            >
              IDE Complet
            </button>
            <button
              type="button"
              onClick={() => setDesktopLayout('agent-preview')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                desktopLayout === 'agent-preview' ? 'bg-white/12 text-white' : 'text-neutral-400 hover:text-white'
              }`}
              title="Mode Lovable : Agent IA + Aperçu grand format"
            >
              Agent + Aperçu
            </button>
            <button
              type="button"
              onClick={() => setDesktopLayout('code-preview')}
              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer transition-colors ${
                desktopLayout === 'code-preview' ? 'bg-white/12 text-white' : 'text-neutral-400 hover:text-white'
              }`}
              title="Mode Codeur : Fichiers + Code + Aperçu"
            >
              Code + Aperçu
            </button>
          </div>
        </div>

        {/* Droite : Statut Cloud + Publier + Outils + Plein écran */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => persistProjectNow(project)}
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-[11px] text-neutral-300 hover:text-white cursor-pointer"
            title="Sauvegarder maintenant sur le Cloud StudyCloud"
          >
            {syncState === 'saving' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
            ) : syncState === 'offline' ? (
              <CloudOff className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <Cloud className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span className="hidden xl:inline">
              {syncState === 'saving' ? 'Sync…' : syncState === 'offline' ? 'Local' : 'Cloud'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPublishOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 text-white text-xs font-bold cursor-pointer shadow-md shadow-orange-500/20"
            title="Publier sur Internet"
          >
            <Rocket className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{project.isPublished ? 'En ligne' : 'Publier'}</span>
            {project.isPublished && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 animate-pulse" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setToolsOpen(true)}
            className="p-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-neutral-200 cursor-pointer"
            title="Outils, Sécurité, Crédits & Guide"
          >
            <Wrench className="w-4 h-4" />
          </button>

          <div className="hidden sm:flex items-center gap-1">
            <ViewerSuperExpandButton />
            <button
              type="button"
              onClick={() => setViewerExpandLevel(isSuperExpanded ? 0 : 1)}
              className="p-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-neutral-300 hover:text-white cursor-pointer"
              title={isSuperExpanded ? 'Quitter le plein écran' : 'Plein écran'}
            >
              {isSuperExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* ==================================================================== */}
      {/* BARRE D'ONGLETS MOBILE (< 1024px)                                    */}
      {/* ==================================================================== */}
      <div className="flex lg:hidden items-center justify-around px-2 py-1.5 bg-[#10131b] border-b border-white/10 shrink-0 gap-1">
        <button
          type="button"
          onClick={() => setMobileTab('agent')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
            mobileTab === 'agent' ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40' : 'text-neutral-400'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Agent
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('code')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
            mobileTab === 'code' ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40' : 'text-neutral-400'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          Code
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('preview')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
            mobileTab === 'preview' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'text-neutral-400'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          Aperçu
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('console')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors relative ${
            mobileTab === 'console' ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'text-neutral-400'
          }`}
        >
          <TerminalIcon className="w-3.5 h-3.5" />
          Console
          {recentErrorStrings.length > 0 && (
            <span className="w-2 h-2 rounded-full bg-rose-500" />
          )}
        </button>
      </div>

      {/* ==================================================================== */}
      {/* ESPACE DE TRAVAIL ORDINATEUR (DESKTOP >= 1024px) — STYLE REPLIT      */}
      {/* ==================================================================== */}
      <div className="hidden lg:flex flex-1 min-h-0 w-full overflow-hidden">
        {/* Colonne Gauche : Agent Delmas / Explorateur de fichiers */}
        <aside className="w-[330px] xl:w-[370px] shrink-0 border-r border-white/10 flex flex-col min-h-0 bg-[#121216]">
          {desktopLayout !== 'code-preview' && (
            <div className="flex items-center border-b border-white/10 bg-[#151720] px-2 pt-1.5 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setDesktopLeftTab('agent')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-t-lg text-xs font-bold cursor-pointer border-b-2 transition-colors ${
                  desktopLeftTab === 'agent'
                    ? 'border-orange-500 text-white bg-white/[0.04]'
                    : 'border-transparent text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                Agent IA
              </button>
              <button
                type="button"
                onClick={() => setDesktopLeftTab('files')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-t-lg text-xs font-bold cursor-pointer border-b-2 transition-colors ${
                  desktopLeftTab === 'files'
                    ? 'border-sky-500 text-white bg-white/[0.04]'
                    : 'border-transparent text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
                Fichiers
              </button>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-hidden">
            {desktopLayout === 'code-preview' || desktopLeftTab === 'files' ? (
              <FileExplorer
                projectName={project.name}
                files={project.files}
                activeFile={activeFile}
                onSelectFile={handleSelectFile}
                onCreateFile={handleCreateFile}
                onRenameFile={handleRenameFile}
                onDeleteFile={handleDeleteFile}
              />
            ) : (
              <AgentChatPane
                messages={project.chatHistory}
                isRunning={isAgentRunning}
                models={models}
                selectedModel={selectedModel}
                onSelectModel={setSelectedModel}
                credits={credits}
                onOpenCredits={() => openStudyCloudPricing('ai')}
                onSendPrompt={({ prompt, mode, imageDataUrl }) =>
                  invokeAgent({ prompt, mode, imageDataUrl })
                }
                onOpenPlanner={() => setPlannerOpen(true)}
                onJumpToFile={(path) => {
                  handleSelectFile(path);
                  if (desktopLayout === 'agent-preview') setDesktopLayout('full');
                }}
                onRollbackSnapshot={(snapshot) => {
                  setProject((prev) => ({ ...prev, files: { ...snapshot } }));
                  setPreviewNonce((n) => n + 1);
                  showBanner('success', 'Fichiers restaurés à l’état précédent.');
                }}
                onClearChat={() =>
                  setProject((prev) => ({ ...prev, chatHistory: [] }))
                }
              />
            )}
          </div>
        </aside>

        {/* Colonne Centre : Éditeur CodeMirror 6 + Terminal en bas */}
        {desktopLayout !== 'agent-preview' && (
          <section className="flex-1 min-w-[340px] flex flex-col min-h-0 border-r border-white/10">
            <div className="flex-1 min-h-0 overflow-hidden">
              <CodeEditor
                files={project.files}
                openTabs={openTabs}
                activeFile={activeFile}
                onSelectTab={handleSelectFile}
                onCloseTab={handleCloseTab}
                onChangeFile={handleChangeFile}
                onRunPython={(p) => handleRunPython(p)}
              />
            </div>

            <div className={`${terminalCollapsed ? 'h-[36px]' : 'h-[210px]'} shrink-0 transition-all`}>
              <TerminalConsole
                entries={consoleEntries}
                onClear={() => setConsoleEntries([])}
                onExecuteCommand={handleTerminalCommand}
                onFixErrorWithAi={(errText) => {
                  setDesktopLeftTab('agent');
                  invokeAgent({
                    prompt: `Corrige cette erreur de mon projet :\n${errText}`,
                    mode: 'fix',
                    displayPrompt: 'Corriger automatiquement l’erreur détectée',
                  });
                }}
                isPythonRunning={isPythonRunning}
                onStopPython={() => {
                  stopPythonExecution();
                  setIsPythonRunning(false);
                }}
                onRunActive={handleRunActiveProject}
                collapsed={terminalCollapsed}
                onToggleCollapse={() => setTerminalCollapsed((c) => !c)}
              />
            </div>
          </section>
        )}

        {/* Colonne Droite : Aperçu Temps Réel (Desktop / Tablette / Émulateur Smartphones) */}
        <section
          className={`${
            desktopLayout === 'agent-preview' ? 'flex-1' : 'w-[40%] xl:w-[42%] min-w-[360px]'
          } min-h-0 flex flex-col`}
        >
          <PreviewPane
            compiledHtml={previewHtml}
            projectName={project.name}
            publishedUrl={project.publishedUrl}
            isPublished={project.isPublished}
            refreshNonce={previewNonce}
            onRefresh={() => setPreviewNonce((n) => n + 1)}
            recentErrors={recentErrorStrings}
            onFixErrorsWithAi={(errText) => {
              setDesktopLeftTab('agent');
              invokeAgent({
                prompt: `Corrige cette erreur dans l'aperçu :\n${errText}`,
                mode: 'fix',
                displayPrompt: 'Corriger l’erreur de l’aperçu automatiquement',
              });
            }}
          />
        </section>
      </div>

      {/* ==================================================================== */}
      {/* ESPACE DE TRAVAIL TÉLÉPHONE (MOBILE < 1024px) — REPLIT MOBILE        */}
      {/* ==================================================================== */}
      <div className="flex lg:hidden flex-1 min-h-0 w-full relative overflow-hidden">
        {mobileTab === 'agent' && (
          <div className="w-full h-full min-h-0">
            <AgentChatPane
              messages={project.chatHistory}
              isRunning={isAgentRunning}
              models={models}
              selectedModel={selectedModel}
              onSelectModel={setSelectedModel}
              credits={credits}
              onOpenCredits={() => openStudyCloudPricing('ai')}
              onSendPrompt={({ prompt, mode, imageDataUrl }) =>
                invokeAgent({ prompt, mode, imageDataUrl })
              }
              onOpenPlanner={() => setPlannerOpen(true)}
              onJumpToFile={(path) => {
                handleSelectFile(path);
                setMobileTab('code');
              }}
              onRollbackSnapshot={(snapshot) => {
                setProject((prev) => ({ ...prev, files: { ...snapshot } }));
                setPreviewNonce((n) => n + 1);
                showBanner('success', 'Fichiers restaurés.');
              }}
              onClearChat={() =>
                setProject((prev) => ({ ...prev, chatHistory: [] }))
              }
            />
          </div>
        )}

        {mobileTab === 'code' && (
          <div className="w-full h-full min-h-0 flex flex-col relative">
            <div className="px-2.5 py-1.5 bg-[#151720] border-b border-white/10 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setMobileFilesDrawerOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 text-xs font-semibold text-white cursor-pointer"
              >
                <LayoutPanelLeft className="w-3.5 h-3.5 text-sky-400" />
                Explorateur ({Object.keys(project.files).length})
              </button>
              <span className="text-[11px] font-mono text-neutral-400 truncate max-w-[55%]">
                {activeFile || 'Aucun fichier'}
              </span>
            </div>

            {mobileFilesDrawerOpen && (
              <div className="absolute inset-0 top-[40px] z-40 bg-[#12141b] border-t border-white/10">
                <FileExplorer
                  projectName={project.name}
                  files={project.files}
                  activeFile={activeFile}
                  onSelectFile={handleSelectFile}
                  onCreateFile={handleCreateFile}
                  onRenameFile={handleRenameFile}
                  onDeleteFile={handleDeleteFile}
                />
              </div>
            )}

            <div className="flex-1 min-h-0">
              <CodeEditor
                files={project.files}
                openTabs={openTabs}
                activeFile={activeFile}
                onSelectTab={handleSelectFile}
                onCloseTab={handleCloseTab}
                onChangeFile={handleChangeFile}
                onRunPython={(p) => {
                  handleRunPython(p);
                  setMobileTab('console');
                }}
              />
            </div>
          </div>
        )}

        {mobileTab === 'preview' && (
          <div className="w-full h-full min-h-0">
            <PreviewPane
              compiledHtml={previewHtml}
              projectName={project.name}
              publishedUrl={project.publishedUrl}
              isPublished={project.isPublished}
              refreshNonce={previewNonce}
              onRefresh={() => setPreviewNonce((n) => n + 1)}
              recentErrors={recentErrorStrings}
              onFixErrorsWithAi={(errText) => {
                setMobileTab('agent');
                invokeAgent({
                  prompt: `Corrige cette erreur dans l'aperçu :\n${errText}`,
                  mode: 'fix',
                  displayPrompt: 'Corriger l’erreur de l’aperçu automatiquement',
                });
              }}
            />
          </div>
        )}

        {mobileTab === 'console' && (
          <div className="w-full h-full min-h-0">
            <TerminalConsole
              entries={consoleEntries}
              onClear={() => setConsoleEntries([])}
              onExecuteCommand={handleTerminalCommand}
              onFixErrorWithAi={(errText) => {
                setMobileTab('agent');
                invokeAgent({
                  prompt: `Corrige cette erreur de mon projet :\n${errText}`,
                  mode: 'fix',
                  displayPrompt: 'Corriger l’erreur détectée automatiquement',
                });
              }}
              isPythonRunning={isPythonRunning}
              onStopPython={() => {
                stopPythonExecution();
                setIsPythonRunning(false);
              }}
              onRunActive={handleRunActiveProject}
            />
          </div>
        )}
      </div>

      {/* ==================================================================== */}
      {/* MODALE NOUVEAU PROJET (4 MODÈLES PRÊTS À L'EMPLOI)                   */}
      {/* ==================================================================== */}
      {newProjectModalOpen && (
        <div className="fixed inset-0 z-[9998] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateNewProject}
            className="w-full max-w-lg rounded-2xl bg-[#141720] border border-white/15 shadow-2xl p-5 space-y-4 text-neutral-100"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Nouveau projet DKD Studio</h2>
              <button
                type="button"
                onClick={() => setNewProjectModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-neutral-300">Nom du projet</label>
              <input
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="Ex : Mon Portfolio, Mini-Boutique, TP Python..."
                autoFocus
                className="w-full rounded-xl bg-[#0d0f15] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-neutral-300">Environnement de départ</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {STUDIO_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setNewProjTemplate(tpl.id)}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                      newProjTemplate === tpl.id
                        ? 'bg-orange-500/15 border-orange-500/50 text-white'
                        : 'bg-[#0e1017] border-white/10 text-neutral-300 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">{tpl.shortLabel}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-neutral-300">
                        {tpl.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-neutral-400 leading-snug">{tpl.description}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewProjectModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-neutral-300 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-xs font-bold text-white cursor-pointer"
              >
                Créer le projet
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modale Studio de Plan & Architecture */}
      {plannerOpen && (
        <PlannerModal
          initialHtml={project.plannerHtml}
          onSaveHtml={(html) => setProject((prev) => ({ ...prev, plannerHtml: html }))}
          onSubmitPlanToAgent={(plainText, html) => {
            setProject((prev) => ({ ...prev, plannerHtml: html }));
            setDesktopLeftTab('agent');
            setMobileTab('agent');
            invokeAgent({
              prompt: `Voici mon plan d'architecture complet à implémenter dans le projet :\n\n${plainText}`,
              mode: 'plan',
              displayPrompt: `📋 Plan soumis à Agent Delmas (${plainText.slice(0, 90)}${plainText.length > 90 ? '…' : ''})`,
            });
          }}
          onClose={() => setPlannerOpen(false)}
        />
      )}

      {/* Modale Publication 1 clic sur Internet */}
      {publishOpen && (
        <PublishModal
          projectId={project.id}
          projectName={project.name}
          publishedSlug={project.publishedSlug}
          publishedUrl={project.publishedUrl}
          isPublished={project.isPublished}
          accessType={project.accessType}
          accessKey={project.accessKey}
          publishHistory={project.publishHistory}
          onPublish={handlePublish}
          onUnpublish={handleUnpublish}
          onClose={() => setPublishOpen(false)}
        />
      )}

      {/* Modale Outils, Sécurité & Guide */}
      {toolsOpen && (
        <ToolsModal
          files={project.files}
          projectSizeBytes={project.sizeBytes}
          credits={credits}
          onOpenCredits={() => openStudyCloudPricing('ai')}
          onOpenStorage={() => openStudyCloudPricing('storage')}
          onOpenPlanner={() => setPlannerOpen(true)}
          onOpenPublish={() => setPublishOpen(true)}
          onExportZip={handleExportZip}
          onFixSecurityWithAi={(summary) => {
            setDesktopLeftTab('agent');
            setMobileTab('agent');
            invokeAgent({
              prompt: summary,
              mode: 'fix',
              displayPrompt: '🛡️ Corriger les alertes du Centre de Sécurité',
            });
          }}
          onClose={() => setToolsOpen(false)}
        />
      )}
    </div>
  );
};

export default DkdReplitStudio;
