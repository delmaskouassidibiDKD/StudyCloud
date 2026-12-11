import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Code2,
  Columns2,
  FolderOpen,
  Globe,
  LayoutPanelLeft,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  ShieldAlert,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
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
import { stopPythonExecution } from './pythonRunner';
import { executeStudioTerminalCommand } from './terminalExecutor';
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

type RightViewTab = 'preview' | 'code' | 'terminal' | 'split';
type MobileTab = 'agent' | 'code' | 'preview' | 'terminal';

function nowTimeStr(): string {
  return new Date().toTimeString().slice(0, 8);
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

  // Projets & fichiers
  const [projectsList, setProjectsList] = useState<StudioProjectSummary[]>([]);
  const [project, setProject] = useState<StudioProjectFull>(() =>
    createLocalProject('Nouveau projet', 'web-react')
  );
  const [openTabs, setOpenTabs] = useState<string[]>(['src/App.tsx']);
  const [activeFile, setActiveFile] = useState<string>('src/App.tsx');
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [syncState, setSyncState] = useState<'saved' | 'saving' | 'offline'>('saved');

  // Disposition Desktop (2 panneaux aérés) & Mobile
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(true);
  const [desktopLeftTab, setDesktopLeftTab] = useState<'agent' | 'files'>('agent');
  const [rightView, setRightView] = useState<RightViewTab>('preview');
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
    { id: 'agent-delmas', name: 'Agent Delmas (Auto)' },
  ]);
  const [selectedModel, setSelectedModel] = useState<string>('agent-delmas');
  const [credits, setCredits] = useState<StudioCreditsState | null>(null);
  const [isAgentRunning, setIsAgentRunning] = useState(false);
  const [agentStatusNote, setAgentStatusNote] = useState<string>('');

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
    }, 4500);
  }, []);

  const pushConsole = useCallback(
    (level: StudioConsoleEntry['level'], text: string, source?: string) => {
      if (!text) return;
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

  useEffect(() => {
    return () => {
      resetViewerExpand();
      stopPythonExecution();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && viewerExpandLevel >= 1) resetViewerExpand();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerExpandLevel]);

  // Capture des logs/erreurs de la sandbox Preview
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

  // Chargement initial Cloud D1 + modèles/crédits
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
        const starter = createLocalProject('Nouveau projet', 'web-react');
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

  // Sauvegarde Cloud D1 fiable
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
        const exists = prev.some((p) => p.id === target.id);
        return exists ? prev.map((p) => (p.id === target.id ? summary : p)) : [summary, ...prev];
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
    }, 1200);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [project.files, project.chatHistory, project.plannerHtml, project.name, isLoadingProjects, persistProjectNow]);

  const previewHtml = useMemo(
    () =>
      bundleProjectToHtml({
        files: project.files,
        projectName: project.name,
        includeConsoleBridge: true,
      }),
    [project.files, project.name]
  );

  // Gestion des fichiers
  const handleSelectFile = useCallback((path: string) => {
    setActiveFile(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setMobileFilesDrawerOpen(false);
    if (window.innerWidth >= 1024 && rightView === 'preview') {
      setRightView('code');
    }
  }, [rightView]);

  const handleCloseTab = useCallback(
    (path: string) => {
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t !== path);
        if (activeFile === path) setActiveFile(next[next.length - 1] || '');
        return next;
      });
    },
    [activeFile]
  );

  const handleChangeFile = useCallback((path: string, content: string) => {
    setProject((prev) => ({ ...prev, files: { ...prev.files, [path]: content } }));
  }, []);

  const handleCreateFile = useCallback((path: string, initialContent = '') => {
    setProject((prev) => ({ ...prev, files: { ...prev.files, [path]: initialContent } }));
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

  // Exécution réelle dans le Terminal (partagée Utilisateur + Agent Delmas)
  const runTerminalCommand = useCallback(
    async (
      rawCmd: string,
      filesOverride?: Record<string, string>,
      originLabel: 'user' | 'agent' = 'user'
    ) => {
      const targetFiles = filesOverride || project.files;
      const prefix = originLabel === 'agent' ? '[Agent] $' : '$';
      pushConsole('system', `${prefix} ${rawCmd}`, 'terminal');

      const isPy = /^(python|python3)\b/i.test(rawCmd.trim());
      if (isPy) setIsPythonRunning(true);

      const result = await executeStudioTerminalCommand({
        rawCmd,
        files: targetFiles,
        activeFile,
        onPythonStream: (lvl, text) => pushConsole(lvl, text, 'python'),
      });

      if (isPy) setIsPythonRunning(false);

      if (result.clearConsole) {
        setConsoleEntries([]);
        return result;
      }

      if (result.updatedFiles) {
        setProject((prev) => ({ ...prev, files: result.updatedFiles! }));
      }
      if (!isPy && result.stdout) pushConsole('log', result.stdout, 'terminal');
      if (!isPy && result.stderr) pushConsole('error', result.stderr, 'terminal');
      if (result.refreshPreview) setPreviewNonce((n) => n + 1);

      return result;
    },
    [project.files, activeFile, pushConsole]
  );

  const handleRunActiveProject = useCallback(async () => {
    const hasWeb = Object.keys(project.files).some((k) => /\.(html|tsx|jsx)$/i.test(k));
    const isPySelected = activeFile.endsWith('.py');
    if (isPySelected || (!hasWeb && Object.keys(project.files).some((k) => k.endsWith('.py')))) {
      if (window.innerWidth >= 1024) setRightView('terminal');
      else setMobileTab('terminal');
      await runTerminalCommand(`python ${isPySelected ? activeFile : 'main.py'}`);
      return;
    }
    setConsoleEntries([]);
    const check = await runTerminalCommand('check');
    setPreviewNonce((n) => n + 1);
    if (!check.ok) {
      if (window.innerWidth >= 1024) setRightView('terminal');
      else setMobileTab('terminal');
    } else if (window.innerWidth < 1024) {
      setMobileTab('preview');
    }
  }, [project.files, activeFile, runTerminalCommand]);

  const openStudyCloudPricing = useCallback((tab: 'ai' | 'storage' = 'ai') => {
    resetViewerExpand();
    window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab } }));
  }, []);

  // Boucle Agent Delmas avec ACCÈS AU TERMINAL + Auto-vérification + Auto-réparation (1 passe max)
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
        content: params.displayPrompt || params.prompt || 'Maquette jointe',
        timestamp: new Date().toISOString(),
        mode: params.mode,
        imagePreview: params.imageDataUrl || undefined,
      };

      const snapshotBefore = { ...project.files };
      const recentErrors = consoleEntries
        .filter((c) => c.level === 'error')
        .slice(-5)
        .map((c) => c.text);

      setProject((prev) => ({ ...prev, chatHistory: [...prev.chatHistory, userMsg] }));
      setIsAgentRunning(true);
      setAgentStatusNote('Analyse et écriture des fichiers…');

      try {
        let workingFiles = { ...project.files };
        let currentHistory = project.chatHistory.slice(-8).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await runStudioCoderAgent({
          prompt: params.prompt,
          mode: params.mode,
          modelId: selectedModel,
          projectName: project.name,
          template: project.template,
          activeFile,
          files: workingFiles,
          history: currentHistory,
          imageDataUrl: params.imageDataUrl,
          consoleErrors: recentErrors,
        });

        let firstWrittenFile = '';
        let allOps: Array<{ action: 'write' | 'delete'; path: string }> = [];
        let totalSpent = res.credits?.spent || 0;
        let lastCredits = res.credits;

        for (const op of res.operations || []) {
          if (op.action === 'write' && op.path) {
            workingFiles[op.path] = op.content ?? '';
            if (!firstWrittenFile) firstWrittenFile = op.path;
            allOps.push({ action: 'write', path: op.path });
          } else if (op.action === 'delete' && op.path) {
            delete workingFiles[op.path];
            allOps.push({ action: 'delete', path: op.path });
          }
        }

        // Exécuter les commandes Terminal demandées par l'Agent (ou vérification auto si fichiers modifiés)
        const requestedCmds = Array.isArray(res.commands) ? [...res.commands] : [];
        if (allOps.length > 0 && requestedCmds.length === 0) {
          const onlyPy =
            Object.keys(workingFiles).some((k) => k.endsWith('.py')) &&
            !Object.keys(workingFiles).some((k) => /\.(tsx|jsx|html)$/i.test(k));
          requestedCmds.push(onlyPy ? 'python main.py' : 'check');
        }

        const commandResults: Array<{ cmd: string; ok: boolean; output: string }> = [];
        let failedTerminalErrors: string[] = [];

        for (const cmd of requestedCmds.slice(0, 3)) {
          setAgentStatusNote(`Terminal : $ ${cmd}`);
          const cmdRes = await runTerminalCommand(cmd, workingFiles, 'agent');
          if (cmdRes.updatedFiles) workingFiles = cmdRes.updatedFiles;
          const combinedOut = (cmdRes.stderr || cmdRes.stdout || '').trim().slice(0, 1200);
          commandResults.push({ cmd: cmdRes.cmd, ok: cmdRes.ok, output: combinedOut });
          if (!cmdRes.ok && cmdRes.stderr) {
            failedTerminalErrors.push(`$ ${cmdRes.cmd}\n${cmdRes.stderr}`);
          }
        }

        let finalSummary = res.summary;

        // Auto-réparation automatique (1 passe max) si le Terminal a détecté une erreur
        if (failedTerminalErrors.length > 0 && params.mode !== 'lite') {
          setAgentStatusNote('Erreur détectée dans le Terminal — correction automatique…');
          try {
            const repairRes = await runStudioCoderAgent({
              prompt: `La vérification Terminal a échoué avec l'erreur suivante. Corrige immédiatement les fichiers concernés :\n\n${failedTerminalErrors.join('\n\n')}`,
              mode: 'fix',
              modelId: selectedModel,
              projectName: project.name,
              template: project.template,
              activeFile: firstWrittenFile || activeFile,
              files: workingFiles,
              history: [
                ...currentHistory,
                { role: 'user', content: params.prompt },
                { role: 'assistant', content: res.summary },
              ],
              consoleErrors: failedTerminalErrors,
            });

            if (repairRes.credits) {
              totalSpent += repairRes.credits.spent;
              lastCredits = repairRes.credits;
            }
            for (const op of repairRes.operations || []) {
              if (op.action === 'write' && op.path) {
                workingFiles[op.path] = op.content ?? '';
                allOps.push({ action: 'write', path: op.path });
              } else if (op.action === 'delete' && op.path) {
                delete workingFiles[op.path];
                allOps.push({ action: 'delete', path: op.path });
              }
            }
            // Re-vérifier dans le Terminal après correction
            const recheckCmd = requestedCmds[0] || 'check';
            setAgentStatusNote(`Vérification Terminal : $ ${recheckCmd}`);
            const recheckRes = await runTerminalCommand(recheckCmd, workingFiles, 'agent');
            commandResults.push({
              cmd: `${recheckRes.cmd} (après correction)`,
              ok: recheckRes.ok,
              output: (recheckRes.stderr || recheckRes.stdout || '').trim().slice(0, 1200),
            });
            if (repairRes.summary) {
              finalSummary = `${res.summary}\n\nCorrection Terminal : ${repairRes.summary}`;
            }
          } catch {
            // Garder le résultat principal si la passe de réparation échoue
          }
        }

        // Dédupliquer les badges fichiers
        const uniqueOps = allOps.filter(
          (op, idx, arr) => arr.findIndex((x) => x.path === op.path && x.action === op.action) === idx
        );

        const assistantMsg: StudioChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: finalSummary,
          timestamp: new Date().toISOString(),
          mode: params.mode,
          modelDisplay: res.modelDisplay,
          operations: uniqueOps,
          commands: commandResults,
          creditsSpent: totalSpent,
          snapshotBefore: uniqueOps.length > 0 ? snapshotBefore : undefined,
        };

        setProject((prev) => ({
          ...prev,
          files: workingFiles,
          chatHistory: [...prev.chatHistory, assistantMsg],
        }));

        if (lastCredits) {
          setCredits((prev) => ({
            balance: lastCredits!.remaining,
            giftRemaining: lastCredits!.giftRemaining,
            purchasedRemaining: lastCredits!.purchasedRemaining,
            totalConsumed: (prev?.totalConsumed || 0) + totalSpent,
            tokensPerCredit: prev?.tokensPerCredit || 10000,
          }));
        }

        if (uniqueOps.length > 0) {
          setPreviewNonce((n) => n + 1);
          if (firstWrittenFile) {
            setActiveFile(firstWrittenFile);
            setOpenTabs((prev) =>
              prev.includes(firstWrittenFile) ? prev : [...prev, firstWrittenFile]
            );
          }
        }
      } catch (err: any) {
        const isCreditsErr = err?.code === 'INSUFFICIENT_CREDITS' || err?.status === 402;
        const errMsg: StudioChatMessage = {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: isCreditsErr
            ? 'Crédits StudyCloud insuffisants. Cliquez sur le bouton Crédits en haut pour recharger.'
            : err?.message || 'Erreur lors de l’exécution.',
          timestamp: new Date().toISOString(),
        };
        setProject((prev) => ({ ...prev, chatHistory: [...prev.chatHistory, errMsg] }));
        if (isCreditsErr) showBanner('error', 'Crédits StudyCloud insuffisants.');
      } finally {
        setIsAgentRunning(false);
        setAgentStatusNote('');
      }
    },
    [
      isAgentRunning,
      project,
      consoleEntries,
      selectedModel,
      activeFile,
      runTerminalCommand,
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
    const cleanName = newProjName.trim() || 'Nouveau projet';
    const created = createLocalProject(cleanName, newProjTemplate);
    setNewProjectModalOpen(false);
    setNewProjName('');
    selectProjectIntoEditor(created);
    await persistProjectNow(created);
    showBanner('success', `Projet « ${cleanName} » créé.`);
  };

  const handleDeleteCurrentProject = async (id: string) => {
    if (!window.confirm('Supprimer définitivement ce projet et son éventuel site publié ?')) return;
    try {
      await deleteStudioProject(id);
      const remaining = projectsList.filter((p) => p.id !== id);
      setProjectsList(remaining);
      if (id === project.id) {
        if (remaining.length > 0) {
          const next = await getStudioProject(remaining[0].id);
          selectProjectIntoEditor(next);
        } else {
          const fresh = createLocalProject('Nouveau projet', 'web-react');
          selectProjectIntoEditor(fresh);
          await persistProjectNow(fresh);
        }
      }
      showBanner('success', 'Projet supprimé.');
    } catch (err: any) {
      showBanner('error', err?.message || 'Erreur lors de la suppression.');
    }
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    for (const [p, c] of Object.entries(project.files)) zip.file(p, c);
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

  const handlePublish = async (opts: {
    slug: string;
    title: string;
    logo: string;
    accessType: 'public' | 'private';
    accessKey: string;
  }) => {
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
    showBanner('success', 'Site publié en ligne.');
  };

  const handleUnpublish = async () => {
    const res = await unpublishStudioSite(project.id);
    setProject((prev) => ({ ...prev, isPublished: false, publishHistory: res.publishHistory }));
    showBanner('success', 'Site retiré d’Internet.');
  };

  const recentErrorStrings = useMemo(
    () => consoleEntries.filter((e) => e.level === 'error').map((e) => e.text),
    [consoleEntries]
  );

  const isSuperExpanded = viewerExpandLevel >= 1;
  const containerClasses = isSuperExpanded
    ? 'fixed inset-0 z-[9990] flex flex-col w-screen h-screen bg-slate-50 dark:bg-[#0b0f19] overflow-hidden'
    : 'absolute inset-x-0 bottom-16 md:bottom-0 top-[62px] md:top-[66px] md:left-64 z-30 w-full md:w-[calc(100%-16rem)] flex flex-col bg-slate-50 dark:bg-[#0b0f19] overflow-hidden';

  return (
    <div className={containerClasses}>
      {/* Notification discrète */}
      {banner && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[10000] px-4 w-full max-w-sm pointer-events-none">
          <div
            className={`pointer-events-auto flex items-center gap-2.5 rounded-lg px-3.5 py-2.5 border shadow-lg text-xs font-medium ${
              banner.type === 'success'
                ? 'bg-white dark:bg-[#131a29] border-emerald-300 dark:border-emerald-800 text-slate-800 dark:text-slate-100'
                : 'bg-white dark:bg-[#1c1317] border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-200'
            }`}
          >
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
            )}
            <span className="flex-1">{banner.message}</span>
            <button type="button" onClick={() => setBanner(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* BARRE SUPÉRIEURE ARCHITECTURALE (ALIGNÉE AVEC LE MENU MOYENNE)       */}
      {/* ==================================================================== */}
      <header className="h-12 px-3 bg-white dark:bg-[#111623] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 relative z-30">
        {/* Gauche : Retour + Toggle panneau gauche + Sélecteur projet */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              resetViewerExpand();
              onBack();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Retour</span>
          </button>

          <button
            type="button"
            onClick={() => setLeftSidebarOpen((o) => !o)}
            className="hidden lg:flex p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title={leftSidebarOpen ? 'Masquer le panneau latéral' : 'Afficher le panneau latéral'}
          >
            {leftSidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>

          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setProjectMenuOpen((o) => !o)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#171e2e] hover:bg-slate-100 dark:hover:bg-[#1d263b] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-[160px] sm:max-w-[210px] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="truncate">{project.name}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {projectMenuOpen && (
              <div className="absolute left-0 top-full mt-1 w-72 max-w-[85vw] rounded-lg bg-white dark:bg-[#161d2e] border border-slate-200 dark:border-slate-700 shadow-xl z-50 p-1.5 space-y-1">
                <div className="flex items-center justify-between px-2 py-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Projets ({projectsList.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setNewProjectModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Nouveau
                  </button>
                </div>

                <div className="max-h-60 overflow-y-auto space-y-0.5">
                  {projectsList.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => handleSwitchProject(p.id)}
                      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-md cursor-pointer ${
                        p.id === project.id
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs truncate">{p.name}</p>
                        <p className="text-[10px] text-slate-400 font-normal">
                          {p.filesCount} fichiers {p.isPublished ? '· En ligne' : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCurrentProject(p.id);
                        }}
                        className="p-1 text-slate-400 hover:text-rose-500 rounded opacity-75 group-hover:opacity-100"
                        title="Supprimer"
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

        {/* Centre Desktop : Onglets propres de l'espace de travail (zéro superposition) */}
        <div className="hidden lg:flex items-center gap-0.5 bg-slate-100 dark:bg-[#0d111a] border border-slate-200 dark:border-slate-800 p-0.5 rounded-lg">
          <button
            type="button"
            onClick={() => setRightView('preview')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
              rightView === 'preview'
                ? 'bg-white dark:bg-[#192133] text-indigo-600 dark:text-indigo-400 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            Aperçu
          </button>
          <button
            type="button"
            onClick={() => setRightView('code')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
              rightView === 'code'
                ? 'bg-white dark:bg-[#192133] text-indigo-600 dark:text-indigo-400 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            Code
          </button>
          <button
            type="button"
            onClick={() => setRightView('terminal')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
              rightView === 'terminal'
                ? 'bg-white dark:bg-[#192133] text-indigo-600 dark:text-indigo-400 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <TerminalIcon className="w-3.5 h-3.5" />
            Terminal
            {recentErrorStrings.length > 0 && (
              <span className="px-1.5 rounded bg-rose-500/20 text-rose-500 text-[10px]">
                {recentErrorStrings.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setRightView('split')}
            className={`hidden xl:flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
              rightView === 'split'
                ? 'bg-white dark:bg-[#192133] text-indigo-600 dark:text-indigo-400 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="Code et Aperçu côte à côte"
          >
            <Columns2 className="w-3.5 h-3.5" />
            Partagé
          </button>
        </div>

        {/* Droite : Exécuter + Cloud + Publier + Outils + Plein écran */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isPythonRunning ? (
            <button
              type="button"
              onClick={() => {
                stopPythonExecution();
                setIsPythonRunning(false);
                pushConsole('warn', 'Exécution arrêtée.', 'python');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunActiveProject}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              title="Exécuter et vérifier le projet"
            >
              <Play className="w-3 h-3 fill-current" />
              <span className="hidden sm:inline">Exécuter</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => persistProjectNow(project)}
            className="hidden sm:inline-flex items-center gap-1 p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title={
              syncState === 'saving'
                ? 'Sauvegarde en cours sur D1…'
                : syncState === 'offline'
                ? 'Non synchronisé — cliquer pour réessayer'
                : 'Sauvegardé dans votre base StudyCloud'
            }
          >
            {syncState === 'saving' ? (
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
            ) : syncState === 'offline' ? (
              <CloudOff className="w-4 h-4 text-rose-500" />
            ) : (
              <Cloud className="w-4 h-4 text-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setPublishOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{project.isPublished ? 'En ligne' : 'Publier'}</span>
          </button>

          <button
            type="button"
            onClick={() => setToolsOpen(true)}
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            title="Outils & sécurité"
          >
            <Wrench className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setViewerExpandLevel(isSuperExpanded ? 0 : 1)}
            className="hidden sm:flex p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            title={isSuperExpanded ? 'Réduire' : 'Plein écran'}
          >
            {isSuperExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* ==================================================================== */}
      {/* BARRE D'ONGLETS MOBILE (< 1024px)                                    */}
      {/* ==================================================================== */}
      <div className="flex lg:hidden items-center bg-white dark:bg-[#111623] border-b border-slate-200 dark:border-slate-800 px-2 py-1 gap-1 shrink-0">
        {(
          [
            { id: 'agent', label: 'Assistant', icon: MessageSquare },
            { id: 'code', label: 'Code', icon: Code2 },
            { id: 'preview', label: 'Aperçu', icon: Globe },
            { id: 'terminal', label: 'Terminal', icon: TerminalIcon },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = mobileTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setMobileTab(item.id)}
              className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                active
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
              {item.id === 'terminal' && recentErrorStrings.length > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
              )}
            </button>
          );
        })}
      </div>

      {/* ==================================================================== */}
      {/* DESKTOP (>= 1024px) : 2 PANNEAUX AÉRÉS ET STRUCTURÉS                 */}
      {/* ==================================================================== */}
      <div className="hidden lg:flex flex-1 min-h-0 w-full overflow-hidden">
        {leftSidebarOpen && (
          <aside className="w-[330px] xl:w-[360px] shrink-0 border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 bg-white dark:bg-[#0f1420]">
            <div className="flex items-center border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#131927] px-2 pt-1 gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setDesktopLeftTab('agent')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold cursor-pointer border-b-2 transition-colors ${
                  desktopLeftTab === 'agent'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Assistant
              </button>
              <button
                type="button"
                onClick={() => setDesktopLeftTab('files')}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold cursor-pointer border-b-2 transition-colors ${
                  desktopLeftTab === 'files'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Fichiers
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {desktopLeftTab === 'files' ? (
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
                  statusNote={agentStatusNote}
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
                    setRightView('code');
                  }}
                  onOpenTerminal={() => setRightView('terminal')}
                  onRollbackSnapshot={(snapshot) => {
                    setProject((prev) => ({ ...prev, files: { ...snapshot } }));
                    setPreviewNonce((n) => n + 1);
                    showBanner('success', 'Fichiers restaurés.');
                  }}
                  onClearChat={() => setProject((prev) => ({ ...prev, chatHistory: [] }))}
                />
              )}
            </div>
          </aside>
        )}

        {/* Panneau principal droit (large, aéré, sans surcharge) */}
        <main className="flex-1 min-w-0 flex min-h-0 overflow-hidden">
          {rightView === 'preview' && (
            <div className="flex-1 min-w-0 h-full">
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
                  setLeftSidebarOpen(true);
                  invokeAgent({
                    prompt: `Corrige cette erreur dans l'aperçu :\n${errText}`,
                    mode: 'fix',
                    displayPrompt: 'Corriger l’erreur détectée dans l’aperçu',
                  });
                }}
              />
            </div>
          )}

          {rightView === 'code' && (
            <div className="flex-1 min-w-0 h-full">
              <CodeEditor
                files={project.files}
                openTabs={openTabs}
                activeFile={activeFile}
                onSelectTab={handleSelectFile}
                onCloseTab={handleCloseTab}
                onChangeFile={handleChangeFile}
                onRunPython={async (p) => {
                  setRightView('terminal');
                  await runTerminalCommand(`python ${p}`);
                }}
              />
            </div>
          )}

          {rightView === 'terminal' && (
            <div className="flex-1 min-w-0 h-full">
              <TerminalConsole
                entries={consoleEntries}
                onClear={() => setConsoleEntries([])}
                onExecuteCommand={(cmd) => { void runTerminalCommand(cmd); }}
                onFixErrorWithAi={(errText) => {
                  setDesktopLeftTab('agent');
                  setLeftSidebarOpen(true);
                  invokeAgent({
                    prompt: `Corrige cette erreur du Terminal :\n${errText}`,
                    mode: 'fix',
                    displayPrompt: 'Corriger l’erreur du Terminal',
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

          {rightView === 'split' && (
            <div className="flex-1 min-w-0 h-full flex overflow-hidden">
              <div className="w-1/2 min-w-0 h-full border-r border-slate-200 dark:border-slate-800">
                <CodeEditor
                  files={project.files}
                  openTabs={openTabs}
                  activeFile={activeFile}
                  onSelectTab={handleSelectFile}
                  onCloseTab={handleCloseTab}
                  onChangeFile={handleChangeFile}
                  onRunPython={async (p) => {
                    setRightView('terminal');
                    await runTerminalCommand(`python ${p}`);
                  }}
                />
              </div>
              <div className="w-1/2 min-w-0 h-full">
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
                    setLeftSidebarOpen(true);
                    invokeAgent({
                      prompt: `Corrige cette erreur dans l'aperçu :\n${errText}`,
                      mode: 'fix',
                      displayPrompt: 'Corriger l’erreur détectée dans l’aperçu',
                    });
                  }}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ==================================================================== */}
      {/* MOBILE (< 1024px)                                                    */}
      {/* ==================================================================== */}
      <div className="flex lg:hidden flex-1 min-h-0 w-full relative overflow-hidden">
        {mobileTab === 'agent' && (
          <div className="w-full h-full min-h-0">
            <AgentChatPane
              messages={project.chatHistory}
              isRunning={isAgentRunning}
              statusNote={agentStatusNote}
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
              onOpenTerminal={() => setMobileTab('terminal')}
              onRollbackSnapshot={(snapshot) => {
                setProject((prev) => ({ ...prev, files: { ...snapshot } }));
                setPreviewNonce((n) => n + 1);
                showBanner('success', 'Fichiers restaurés.');
              }}
              onClearChat={() => setProject((prev) => ({ ...prev, chatHistory: [] }))}
            />
          </div>
        )}

        {mobileTab === 'code' && (
          <div className="w-full h-full min-h-0 flex flex-col relative">
            <div className="px-3 py-1.5 bg-slate-100 dark:bg-[#131927] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setMobileFilesDrawerOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                <LayoutPanelLeft className="w-3.5 h-3.5 text-slate-500" />
                Fichiers ({Object.keys(project.files).length})
              </button>
              <span className="text-[11px] font-mono text-slate-500 truncate max-w-[55%]">
                {activeFile || 'Aucun fichier'}
              </span>
            </div>

            {mobileFilesDrawerOpen && (
              <div className="absolute inset-0 top-[40px] z-40 bg-white dark:bg-[#0f1420] border-t border-slate-200 dark:border-slate-800">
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
                onRunPython={async (p) => {
                  setMobileTab('terminal');
                  await runTerminalCommand(`python ${p}`);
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
                  displayPrompt: 'Corriger l’erreur de l’aperçu',
                });
              }}
            />
          </div>
        )}

        {mobileTab === 'terminal' && (
          <div className="w-full h-full min-h-0">
            <TerminalConsole
              entries={consoleEntries}
              onClear={() => setConsoleEntries([])}
              onExecuteCommand={(cmd) => { void runTerminalCommand(cmd); }}
              onFixErrorWithAi={(errText) => {
                setMobileTab('agent');
                invokeAgent({
                  prompt: `Corrige cette erreur du Terminal :\n${errText}`,
                  mode: 'fix',
                  displayPrompt: 'Corriger l’erreur du Terminal',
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

      {/* Modale Nouveau Projet */}
      {newProjectModalOpen && (
        <div className="fixed inset-0 z-[9998] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateNewProject}
            className="w-full max-w-lg rounded-xl bg-white dark:bg-[#111623] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 text-slate-900 dark:text-slate-100"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Nouveau projet</h2>
              <button
                type="button"
                onClick={() => setNewProjectModalOpen(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nom du projet</label>
              <input
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="Ex : Portfolio, TP Python, Application..."
                autoFocus
                className="w-full rounded-md bg-slate-50 dark:bg-[#0d111a] border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Type d&apos;environnement</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {STUDIO_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setNewProjTemplate(tpl.id)}
                    className={`p-3 rounded-lg border text-left cursor-pointer ${
                      newProjTemplate === tpl.id
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{tpl.shortLabel}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {tpl.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 leading-snug">{tpl.description}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNewProjectModalOpen(false)}
                className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-xs font-semibold text-white cursor-pointer"
              >
                Créer
              </button>
            </div>
          </form>
        </div>
      )}

      {plannerOpen && (
        <PlannerModal
          initialHtml={project.plannerHtml}
          onSaveHtml={(html) => setProject((prev) => ({ ...prev, plannerHtml: html }))}
          onSubmitPlanToAgent={(plainText, html) => {
            setProject((prev) => ({ ...prev, plannerHtml: html }));
            setDesktopLeftTab('agent');
            setMobileTab('agent');
            invokeAgent({
              prompt: `Implémente ce plan d'architecture complet dans le projet :\n\n${plainText}`,
              mode: 'plan',
              displayPrompt: `Plan soumis (${plainText.slice(0, 80)}${plainText.length > 80 ? '…' : ''})`,
            });
          }}
          onClose={() => setPlannerOpen(false)}
        />
      )}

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
              displayPrompt: 'Corriger les alertes de sécurité',
            });
          }}
          onClose={() => setToolsOpen(false)}
        />
      )}
    </div>
  );
};

export default DkdReplitStudio;
