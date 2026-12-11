import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Cloud,
  CloudOff,
  Folder,
  GitBranch,
  Home,
  Loader2,
  Menu,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  Terminal as TerminalIcon,
  Wrench,
} from 'lucide-react';
import {
  useViewerExpandLevel,
  setViewerExpandLevel,
  resetViewerExpand,
} from '../../utils/viewerExpandManager';
import { PublishGlobeIcon, TvMonitorIcon } from './UserOriginalIcons';
import { StudioExpandControls } from './StudioExpandControls';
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
import { getTemplateById } from './templates';
import { bundleProjectToHtml } from './previewBundler';
import { stopPythonExecution } from './pythonRunner';
import { executeStudioTerminalCommand } from './terminalExecutor';
import { StudioHomeScreen } from './StudioHomeScreen';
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

type WorkspaceRightPanel = 'preview' | 'code' | 'terminal' | 'git';

function nowTimeStr(): string {
  return new Date().toTimeString().slice(0, 8);
}

function makeProjectNameFromPrompt(prompt: string, templateId: StudioTemplateId): string {
  const clean = prompt
    .replace(/^(cr[ée]e?r?|fais|construis|g[ée]n[èe]re?r?|[ée]cris)\s+(moi\s+)?(un|une|le|la|des|mon|ma)?\s*/i, '')
    .trim();
  if (clean.length >= 3) {
    const short = clean.slice(0, 34).trim();
    return short.charAt(0).toUpperCase() + short.slice(1);
  }
  return templateId === 'python' ? 'Script Python' : 'Nouvelle application';
}

function createProjectRecord(
  name: string,
  templateId: StudioTemplateId,
  emptyFiles: boolean
): StudioProjectFull {
  const tpl = getTemplateById(templateId);
  const files = emptyFiles ? {} : { ...tpl.files };
  const nowIso = new Date().toISOString();
  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    description: tpl.description,
    template: tpl.id,
    files,
    sizeBytes: new TextEncoder().encode(JSON.stringify(files)).byteLength,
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

  // Écran actif : TOUJOURS 'home' au démarrage (comme Google AI Studio — 0 code pré-chargé, 0 erreur)
  const [screen, setScreen] = useState<'home' | 'workspace'>('home');

  // Projets & fichiers
  const [projectsList, setProjectsList] = useState<StudioProjectSummary[]>([]);
  const [project, setProject] = useState<StudioProjectFull | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string>('');
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [syncState, setSyncState] = useState<'saved' | 'saving' | 'offline'>('saved');

  // Panneaux IDE (Desktop: colonne droite pilotée par SES icônes | Mobile: tiroirs plein écran fidèles à page-blanche)
  const [desktopRightPanel, setDesktopRightPanel] = useState<WorkspaceRightPanel>('preview');
  const [mobileOverlayPanel, setMobileOverlayPanel] = useState<WorkspaceRightPanel | null>(null);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: string; text: string; time: string }>>([]);

  // Modales
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  // IA & Crédits
  const [models, setModels] = useState<StudioModelOption[]>([
    { id: 'agent-delmas', name: 'Agent Delmas (Auto Code & Design)' },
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
  const isHydratingRef = useRef<boolean>(false);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setBanner({ type, message });
    setNotifications((prev) => [
      { id: `${Date.now()}`, text: message, time: nowTimeStr() },
      ...prev.slice(0, 19),
    ]);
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
      if (e.key !== 'Escape') return;
      if (toolsOpen) {
        setToolsOpen(false);
        return;
      }
      if (publishOpen) {
        setPublishOpen(false);
        return;
      }
      if (plannerOpen) {
        setPlannerOpen(false);
        return;
      }
      if (workspaceMenuOpen) {
        setWorkspaceMenuOpen(false);
        return;
      }
      if (viewerExpandLevel >= 3) {
        resetViewerExpand();
      } else if (viewerExpandLevel >= 2) {
        setViewerExpandLevel(1);
      } else if (viewerExpandLevel === 1) {
        resetViewerExpand();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerExpandLevel, toolsOpen, publishOpen, plannerOpen, workspaceMenuOpen]);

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

  // Chargement initial (UNIQUEMENT la liste des projets et les modèles/crédits — PAS d'ouverture forcée !)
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
      if (projList) {
        setProjectsList(projList);
      }
      setIsLoadingProjects(false);
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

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
        prev && prev.id === target.id
          ? { ...prev, sizeBytes: res.sizeBytes, updatedAt: res.updatedAt }
          : prev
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

  // Auto-save D1 dès que le projet actif change
  useEffect(() => {
    if (!project || isHydratingRef.current || screen !== 'workspace') return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSyncState('saving');
    saveTimerRef.current = setTimeout(() => {
      persistProjectNow(project);
    }, 1200);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [project?.files, project?.chatHistory, project?.plannerHtml, project?.name, screen, persistProjectNow]);

  const openProjectIntoWorkspace = useCallback((proj: StudioProjectFull) => {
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
    setDesktopRightPanel('preview');
    setMobileOverlayPanel(null);
    setScreen('workspace');
    setTimeout(() => {
      isHydratingRef.current = false;
    }, 200);
  }, []);

  const handleOpenExistingProject = useCallback(
    async (projectId: string) => {
      try {
        const full = await getStudioProject(projectId);
        openProjectIntoWorkspace(full);
        setSyncState('saved');
      } catch (err: any) {
        notify('error', err?.message || 'Impossible de charger ce projet.');
      }
    },
    [openProjectIntoWorkspace, notify]
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      if (!window.confirm('Supprimer définitivement cette application et son site publié éventuel ?')) return;
      try {
        await deleteStudioProject(projectId);
        setProjectsList((prev) => prev.filter((p) => p.id !== projectId));
        if (project?.id === projectId) {
          setProject(null);
          setScreen('home');
        }
        notify('success', 'Application supprimée.');
      } catch (err: any) {
        notify('error', err?.message || 'Erreur lors de la suppression.');
      }
    },
    [project?.id, notify]
  );

  const handleCreateBlankProject = useCallback(
    async (tpl: StudioTemplateId) => {
      const fresh = createProjectRecord(
        tpl === 'python' ? 'Script Python' : 'Nouvelle application',
        tpl,
        false
      );
      openProjectIntoWorkspace(fresh);
      await persistProjectNow(fresh);
    },
    [openProjectIntoWorkspace, persistProjectNow]
  );

  // Exécution réelle dans le Terminal (partagée Utilisateur + Agent Delmas)
  const runTerminalCommand = useCallback(
    async (
      rawCmd: string,
      filesOverride?: Record<string, string>,
      originLabel: 'user' | 'agent' = 'user'
    ) => {
      const targetFiles = filesOverride || project?.files || {};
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
        setProject((prev) => (prev ? { ...prev, files: result.updatedFiles! } : prev));
      }
      if (!isPy && result.stdout) pushConsole('log', result.stdout, 'terminal');
      if (!isPy && result.stderr) pushConsole('error', result.stderr, 'terminal');
      if (result.refreshPreview) setPreviewNonce((n) => n + 1);

      return result;
    },
    [project?.files, activeFile, pushConsole]
  );

  // Appel Agent Delmas Codeur avec accès réel au Terminal + Auto-vérification + Auto-réparation
  const invokeAgentOnProject = useCallback(
    async (
      targetProj: StudioProjectFull,
      params: {
        prompt: string;
        mode: 'agent' | 'lite' | 'plan' | 'fix';
        imageDataUrl?: string | null;
        displayPrompt?: string;
      }
    ) => {
      if (isAgentRunning) return;
      const userMsg: StudioChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: params.displayPrompt || params.prompt || 'Maquette jointe',
        timestamp: new Date().toISOString(),
        mode: params.mode,
        imagePreview: params.imageDataUrl || undefined,
      };

      const snapshotBefore = { ...targetProj.files };
      const recentErrors = consoleEntries
        .filter((c) => c.level === 'error')
        .slice(-5)
        .map((c) => c.text);

      setProject((prev) =>
        prev ? { ...prev, chatHistory: [...prev.chatHistory, userMsg] } : { ...targetProj, chatHistory: [userMsg] }
      );
      setIsAgentRunning(true);
      setAgentStatusNote('Agent Delmas conçoit et écrit les fichiers…');

      try {
        let workingFiles = { ...targetProj.files };
        const currentHistory = targetProj.chatHistory.slice(-8).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const res = await runStudioCoderAgent({
          prompt: params.prompt,
          mode: params.mode,
          modelId: selectedModel,
          projectName: targetProj.name,
          template: targetProj.template,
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

        const requestedCmds = Array.isArray(res.commands) ? [...res.commands] : [];
        if (allOps.length > 0 && requestedCmds.length === 0) {
          const onlyPy =
            Object.keys(workingFiles).some((k) => k.endsWith('.py')) &&
            !Object.keys(workingFiles).some((k) => /\.(tsx|jsx|html)$/i.test(k));
          requestedCmds.push(onlyPy ? 'python main.py' : 'check');
        }

        const commandResults: Array<{ cmd: string; ok: boolean; output: string }> = [];
        const failedTerminalErrors: string[] = [];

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

        // Auto-réparation (1 passe max) si le Terminal a détecté une erreur
        if (failedTerminalErrors.length > 0 && params.mode !== 'lite') {
          setAgentStatusNote('Erreur détectée dans le Terminal — correction automatique…');
          try {
            const repairRes = await runStudioCoderAgent({
              prompt: `La vérification Terminal a échoué avec cette erreur. Corrige les fichiers concernés :\n\n${failedTerminalErrors.join('\n\n')}`,
              mode: 'fix',
              modelId: selectedModel,
              projectName: targetProj.name,
              template: targetProj.template,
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
            const recheckCmd = requestedCmds[0] || 'check';
            setAgentStatusNote(`Vérification Terminal : $ ${recheckCmd}`);
            const recheckRes = await runTerminalCommand(recheckCmd, workingFiles, 'agent');
            commandResults.push({
              cmd: `${recheckRes.cmd} (corrigé)`,
              ok: recheckRes.ok,
              output: (recheckRes.stderr || recheckRes.stdout || '').trim().slice(0, 1200),
            });
            if (repairRes.summary) finalSummary = `${res.summary}\n\n${repairRes.summary}`;
          } catch {}
        }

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

        setProject((prev) => {
          const base = prev || targetProj;
          return {
            ...base,
            files: workingFiles,
            chatHistory: [...base.chatHistory, assistantMsg],
          };
        });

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
          const onlyPy =
            Object.keys(workingFiles).some((k) => k.endsWith('.py')) &&
            !Object.keys(workingFiles).some((k) => /\.(tsx|jsx|html)$/i.test(k));
          if (onlyPy) setDesktopRightPanel('terminal');
          else setDesktopRightPanel('preview');
        }
      } catch (err: any) {
        const isCreditsErr = err?.code === 'INSUFFICIENT_CREDITS' || err?.status === 402;
        const errMsg: StudioChatMessage = {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: isCreditsErr
            ? 'Crédits IA StudyCloud insuffisants. Cliquez sur Crédits en haut pour recharger.'
            : err?.message || 'Erreur lors de la réponse d’Agent Delmas.',
          timestamp: new Date().toISOString(),
        };
        setProject((prev) => (prev ? { ...prev, chatHistory: [...prev.chatHistory, errMsg] } : prev));
        if (isCreditsErr) notify('error', 'Crédits IA StudyCloud insuffisants.');
      } finally {
        setIsAgentRunning(false);
        setAgentStatusNote('');
      }
    },
    [isAgentRunning, consoleEntries, selectedModel, activeFile, runTerminalCommand, notify]
  );

  // Démarrage depuis la Page d'Accueil (crée un projet vide propre puis lance Agent Delmas)
  const handleStartFromHomePrompt = useCallback(
    async (params: {
      prompt: string;
      templateHint: StudioTemplateId;
      mode: 'agent' | 'lite';
      imageDataUrl?: string | null;
    }) => {
      const name = makeProjectNameFromPrompt(params.prompt, params.templateHint);
      const fresh = createProjectRecord(name, params.templateHint, true);
      openProjectIntoWorkspace(fresh);
      await invokeAgentOnProject(fresh, {
        prompt: params.prompt,
        mode: params.mode,
        imageDataUrl: params.imageDataUrl,
      });
    },
    [openProjectIntoWorkspace, invokeAgentOnProject]
  );

  const openStudyCloudPricing = useCallback((tab: 'ai' | 'storage' = 'ai') => {
    resetViewerExpand();
    window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab } }));
  }, []);

  // Actions fichiers
  const handleSelectFile = useCallback((path: string) => {
    setActiveFile(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
  }, []);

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
    setProject((prev) => (prev ? { ...prev, files: { ...prev.files, [path]: content } } : prev));
  }, []);

  const handleCreateFile = useCallback((path: string, initialContent = '') => {
    setProject((prev) => (prev ? { ...prev, files: { ...prev.files, [path]: initialContent } } : prev));
    setActiveFile(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
  }, []);

  const handleRenameFile = useCallback(
    (oldPath: string, newPath: string) => {
      setProject((prev) => {
        if (!prev) return prev;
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
        if (!prev) return prev;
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

  const handleRunActiveProject = useCallback(async () => {
    if (!project) return;
    const keys = Object.keys(project.files);
    const hasWeb = keys.some((k) => /\.(html|tsx|jsx)$/i.test(k));
    const isPySelected = activeFile.endsWith('.py');
    if (isPySelected || (!hasWeb && keys.some((k) => k.endsWith('.py')))) {
      setDesktopRightPanel('terminal');
      if (window.innerWidth < 1024) setMobileOverlayPanel('terminal');
      await runTerminalCommand(`python ${isPySelected ? activeFile : 'main.py'}`);
      return;
    }
    setConsoleEntries([]);
    const check = await runTerminalCommand('check');
    setPreviewNonce((n) => n + 1);
    if (!check.ok) {
      setDesktopRightPanel('terminal');
      if (window.innerWidth < 1024) setMobileOverlayPanel('terminal');
    } else {
      setDesktopRightPanel('preview');
      if (window.innerWidth < 1024) setMobileOverlayPanel('preview');
    }
  }, [project, activeFile, runTerminalCommand]);

  const handleExportZip = async () => {
    if (!project) return;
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
    if (!project) return;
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
    setProject((prev) =>
      prev
        ? {
            ...prev,
            publishedSlug: res.slug,
            publishedUrl: res.publishedUrl,
            isPublished: true,
            accessType: opts.accessType,
            accessKey: opts.accessKey,
            publishedAt: res.publishedAt,
            publishHistory: res.publishHistory,
          }
        : prev
    );
    notify('success', 'Votre site a été bien publié et est en ligne !');
  };

  const handleUnpublish = async () => {
    if (!project) return;
    const res = await unpublishStudioSite(project.id);
    setProject((prev) => (prev ? { ...prev, isPublished: false, publishHistory: res.publishHistory } : prev));
    notify('success', 'Votre site a été retiré d’Internet avec succès.');
  };

  const previewHtml = useMemo(() => {
    if (!project || Object.keys(project.files).length === 0) {
      return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121212;color:#a3a3a3;font-family:Inter,system-ui,sans-serif;font-size:13px;text-align:center;padding:24px;}</style></head><body><div>Génération de votre application en cours…</div></body></html>`;
    }
    return bundleProjectToHtml({
      files: project.files,
      projectName: project.name,
      includeConsoleBridge: true,
    });
  }, [project]);

  const recentErrorStrings = useMemo(
    () => consoleEntries.filter((e) => e.level === 'error').map((e) => e.text),
    [consoleEntries]
  );

  const isFullViewportMode = viewerExpandLevel >= 2;
  const openPanel = (panel: WorkspaceRightPanel) => {
    setDesktopRightPanel(panel);
    const splitBreakpoint = isFullViewportMode ? 768 : 1024;
    if (window.innerWidth < splitBreakpoint) {
      setMobileOverlayPanel((cur) => (cur === panel ? null : panel));
    }
  };

  // Calibrage exact dans StudyCloud selon les 4 niveaux (0=Normal, 1=Agrandir central, 2=Plein écran sans barre latérale gauche, 3=Plein écran total mobile)
  // Aucun z-30 aux niveaux 0/1 : évite tout stacking-context qui piégeait les tiroirs derrière la barre latérale gauche (z-40) de StudyCloud.
  const containerClasses =
    viewerExpandLevel >= 3
      ? 'fixed inset-0 z-[100000] w-screen h-dvh flex flex-col bg-[#121212] overflow-hidden'
      : viewerExpandLevel >= 2
        ? 'fixed inset-0 z-[60] w-screen h-dvh flex flex-col bg-[#121212] overflow-hidden'
        : viewerExpandLevel === 1
          ? 'relative w-full flex-1 min-h-0 h-[calc(100dvh-62px-env(safe-area-inset-bottom,0px))] md:h-dvh flex flex-col bg-[#121212] overflow-hidden'
          : 'relative w-full flex-1 min-h-0 h-[calc(100dvh-64px-62px-env(safe-area-inset-bottom,0px))] md:h-[calc(100dvh-68px)] flex flex-col bg-[#121212] overflow-hidden';

  const renderRightContent = (panel: WorkspaceRightPanel) => {
    if (!project) return null;

    if (panel === 'preview') {
      return (
        <PreviewPane
          compiledHtml={previewHtml}
          projectName={project.name}
          publishedUrl={project.publishedUrl}
          isPublished={project.isPublished}
          refreshNonce={previewNonce}
          onRefresh={() => setPreviewNonce((n) => n + 1)}
          recentErrors={recentErrorStrings}
          onFixErrorsWithAi={(errText) => {
            setMobileOverlayPanel(null);
            invokeAgentOnProject(project, {
              prompt: `Corrige cette erreur dans l'aperçu :\n${errText}`,
              mode: 'fix',
              displayPrompt: 'Corriger l’erreur détectée dans l’aperçu',
            });
          }}
        />
      );
    }

    if (panel === 'code') {
      return (
        <div className="flex flex-col sm:flex-row h-full w-full min-h-0 overflow-hidden bg-[#0b0b0f]">
          <div className="h-44 sm:h-full sm:w-44 xl:w-52 shrink-0 border-b sm:border-b-0 sm:border-r border-neutral-800 overflow-hidden">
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
          <div className="flex-1 min-w-0 min-h-0">
            <CodeEditor
              files={project.files}
              openTabs={openTabs}
              activeFile={activeFile}
              onSelectTab={handleSelectFile}
              onCloseTab={handleCloseTab}
              onChangeFile={handleChangeFile}
              onRunPython={async (p) => {
                openPanel('terminal');
                await runTerminalCommand(`python ${p}`);
              }}
            />
          </div>
        </div>
      );
    }

    if (panel === 'terminal') {
      return (
        <TerminalConsole
          entries={consoleEntries}
          onClear={() => setConsoleEntries([])}
          onExecuteCommand={(cmd) => {
            void runTerminalCommand(cmd);
          }}
          onFixErrorWithAi={(errText) => {
            setMobileOverlayPanel(null);
            invokeAgentOnProject(project, {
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
      );
    }

    // Panneau Git / Historique des versions & Rollback
    const checkpoints = project.chatHistory.filter((m) => m.role === 'assistant' && m.snapshotBefore);
    return (
      <div className="flex flex-col h-full w-full min-h-0 bg-[#141416] text-neutral-100">
        <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-orange-500" />
            <span className="text-sm font-bold text-white">Git &amp; Versions</span>
          </div>
          <span className="text-xs text-neutral-400">{Object.keys(project.files).length} fichiers suivis</span>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {checkpoints.length === 0 ? (
            <p className="text-xs text-neutral-500 text-center py-8">
              Les points de restauration automatiques apparaîtront ici après chaque génération de l&apos;Agent.
            </p>
          ) : (
            [...checkpoints].reverse().map((cp) => (
              <div
                key={cp.id}
                className="rounded-xl border border-neutral-800 bg-[#1a1a1e] p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{cp.content.slice(0, 75)}</p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    {new Date(cp.timestamp).toLocaleTimeString('fr-FR')} · {cp.operations?.length || 0} fichier(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProject((prev) => (prev ? { ...prev, files: { ...cp.snapshotBefore! } } : prev));
                    setPreviewNonce((n) => n + 1);
                    notify('success', 'Version précédente restaurée.');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-medium text-white shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restaurer
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={containerClasses}>
      {/* Bannière toast globale cadrée dans DKD Studio */}
      {banner && (
        <div className="absolute top-3 left-0 right-0 z-[60] flex justify-center px-4 pointer-events-none">
          <div
            className={`pointer-events-auto bg-[#1a1b1e] border ${
              banner.type === 'success' ? 'border-emerald-500/40' : 'border-rose-500/40'
            } shadow-2xl rounded-2xl py-2.5 px-4 flex items-center gap-3 text-white max-w-md w-full`}
          >
            {banner.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
            )}
            <p className="text-xs text-neutral-200 flex-1">{banner.message}</p>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-neutral-400 hover:text-white text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {screen === 'home' || !project ? (
        <StudioHomeScreen
          projects={projectsList}
          isLoadingProjects={isLoadingProjects}
          models={models}
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
          credits={credits}
          onBackToStudyCloud={() => {
            resetViewerExpand();
            onBack();
          }}
          onStartFromPrompt={handleStartFromHomePrompt}
          onOpenProject={handleOpenExistingProject}
          onDeleteProject={handleDeleteProject}
          onCreateBlankProject={handleCreateBlankProject}
          onOpenPlanner={() => setPlannerOpen(true)}
          onOpenCredits={() => openStudyCloudPricing('ai')}
          onOpenTools={() => setToolsOpen(true)}
        />
      ) : (
        /* ================================================================== */
        /* ÉCRAN 2 : IDE COMPLET — DESIGN & BOUTONS ORIGINAUX page-blanche    */
        /* ================================================================== */
        <div className="flex flex-col h-full w-full min-h-0 bg-[#121212] text-neutral-100 relative">
          {/* Tiroir Menu latéral gauche du workspace (cadré dans DKD Studio — jamais caché derrière la barre latérale StudyCloud) */}
          {workspaceMenuOpen && (
            <div className="absolute inset-0 z-50 flex">
              <div className="absolute inset-0 bg-black/60" onClick={() => setWorkspaceMenuOpen(false)} />
              <aside className="relative z-10 w-72 max-w-[85%] h-full bg-[#18181b] border-r border-neutral-800 flex flex-col p-3 gap-2 shadow-2xl">
                <div className="flex items-center justify-between px-2 py-2 border-b border-neutral-800 mb-1">
                  <span className="text-sm font-bold text-white">Menu</span>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMenuOpen(false)}
                    className="w-7 h-7 rounded-lg bg-neutral-800 text-neutral-300 text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    setScreen('home');
                  }}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-neutral-900/70 hover:bg-neutral-800 border border-neutral-800 text-sm text-neutral-200 cursor-pointer"
                >
                  <Home className="w-4 h-4 text-neutral-400" />
                  Accueil &amp; Mes applications
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    setToolsOpen(true);
                  }}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-neutral-900/70 hover:bg-neutral-800 border border-neutral-800 text-sm text-neutral-200 cursor-pointer"
                >
                  <Wrench className="w-4 h-4 text-neutral-400" />
                  Outils &amp; Paramètres
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    resetViewerExpand();
                    onBack();
                  }}
                  className="mt-auto flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-semibold text-neutral-300 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Retour à StudyCloud
                </button>
              </aside>
            </div>
          )}

          {/* Barre supérieure EXACTE de page-blanche_(5).zip (Menu + Particle à gauche | Publish + Display + Bell + Wrench à droite) */}
          <header className="px-2.5 sm:px-3.5 py-2 border-b border-neutral-800/90 bg-[#121212] flex items-center justify-between gap-2 shrink-0 relative z-20">
            {/* Gauche : Menu + Fichiers + Git + Terminal + Nom du projet */}
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setWorkspaceMenuOpen(true)}
                className="h-8 w-8 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center justify-center shrink-0 cursor-pointer"
                title="Menu & Accueil"
              >
                <Menu className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => openPanel('code')}
                className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  desktopRightPanel === 'code' || mobileOverlayPanel === 'code'
                    ? 'bg-neutral-700 border-neutral-500 text-white'
                    : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-700 text-amber-400'
                }`}
                title="Explorateur de fichiers & Code"
              >
                <Folder className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => openPanel('git')}
                className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  desktopRightPanel === 'git' || mobileOverlayPanel === 'git'
                    ? 'bg-neutral-700 border-neutral-500 text-orange-400'
                    : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-700 text-orange-500'
                }`}
                title="Git & Historique des versions"
              >
                <GitBranch className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => openPanel('terminal')}
                className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer relative transition-colors ${
                  desktopRightPanel === 'terminal' || mobileOverlayPanel === 'terminal'
                    ? 'bg-neutral-700 border-neutral-500 text-white'
                    : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-700 text-neutral-200'
                }`}
                title="Terminal & Python"
              >
                <TerminalIcon className="h-4 w-4" />
                {recentErrorStrings.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 border border-[#121212]" />
                )}
              </button>

              <span className="hidden xl:inline-block text-xs font-semibold text-neutral-300 truncate max-w-[150px] pl-1">
                {project.name}
              </span>
            </div>

            {/* Droite : Exécuter + Cloud + PublishGlobeIcon + TvMonitorIcon + Bell + Wrench + Zoom & Plein écran */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isPythonRunning ? (
                <button
                  type="button"
                  onClick={() => {
                    stopPythonExecution();
                    setIsPythonRunning(false);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span className="hidden xl:inline">Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRunActiveProject}
                  className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  title="Exécuter"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span className="hidden xl:inline">Exécuter</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => persistProjectNow(project)}
                className="hidden xl:flex h-8 w-8 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 items-center justify-center cursor-pointer"
                title={syncState === 'saved' ? 'Synchronisé sur D1' : syncState === 'saving' ? 'Sauvegarde…' : 'Cliquer pour synchroniser'}
              >
                {syncState === 'saving' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-300" />
                ) : syncState === 'offline' ? (
                  <CloudOff className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setPublishOpen(true)}
                className="h-8 w-8 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center justify-center relative cursor-pointer"
                title="Publier sur Internet"
              >
                <PublishGlobeIcon className="h-4 w-4" />
                {project.isPublished && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-500 border border-[#121212]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => openPanel('preview')}
                className={`h-8 w-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                  desktopRightPanel === 'preview' || mobileOverlayPanel === 'preview'
                    ? 'bg-neutral-700 border-neutral-500 text-white'
                    : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-700 text-neutral-200'
                }`}
                title="Aperçu & Émulateur"
              >
                <TvMonitorIcon className="h-4 w-4" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((o) => !o)}
                  className="h-8 w-8 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center justify-center cursor-pointer"
                  title="Notifications"
                >
                  <Bell className="h-4 w-4" />
                </button>
                {notificationsOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-72 rounded-xl bg-[#18181b] border border-neutral-700 shadow-2xl z-50 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotificationsOpen(false)}
                        className="text-xs text-neutral-400 hover:text-white cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-xs text-neutral-500 py-3 text-center">Aucune notification récente.</p>
                    ) : (
                      <div className="max-h-56 overflow-y-auto space-y-1.5">
                        {notifications.map((n) => (
                          <div key={n.id} className="rounded-lg bg-[#1e1e22] p-2 text-xs text-neutral-300">
                            <p>{n.text}</p>
                            <span className="text-[10px] text-neutral-500">{n.time}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setToolsOpen(true)}
                className="h-8 w-8 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center justify-center cursor-pointer"
                title="Outils"
              >
                <Wrench className="h-4 w-4" />
              </button>

              {/* Boutons Zoom progressif & Plein écran (masquer barre supérieure / barre latérale gauche) */}
              <StudioExpandControls />
            </div>
          </header>

          {/* DESKTOP : Chat Agent + SA ChatInput à gauche | Panneau actif à droite */}
          <div className={`${isFullViewportMode ? 'hidden md:flex' : 'hidden lg:flex'} flex-1 min-h-0 w-full overflow-hidden`}>
            <aside className="w-[300px] xl:w-[350px] 2xl:w-[380px] shrink-0 border-r border-neutral-800 flex flex-col min-h-0">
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
                  invokeAgentOnProject(project, { prompt, mode, imageDataUrl })
                }
                onOpenPlanner={() => setPlannerOpen(true)}
                onJumpToFile={(path) => {
                  handleSelectFile(path);
                  setDesktopRightPanel('code');
                }}
                onOpenTerminal={() => setDesktopRightPanel('terminal')}
                onRollbackSnapshot={(snapshot) => {
                  setProject((prev) => (prev ? { ...prev, files: { ...snapshot } } : prev));
                  setPreviewNonce((n) => n + 1);
                  notify('success', 'Fichiers restaurés.');
                }}
                onClearChat={() => setProject((prev) => (prev ? { ...prev, chatHistory: [] } : prev))}
              />
            </aside>

            <main className="flex-1 min-w-0 h-full overflow-hidden">
              {renderRightContent(desktopRightPanel)}
            </main>
          </div>

          {/* MOBILE / COMPACT : Exact page-blanche (Chat + ChatInput + Tiroirs plein écran avec bouton ✕) */}
          <div className={`${isFullViewportMode ? 'flex md:hidden' : 'flex lg:hidden'} flex-1 min-h-0 w-full relative overflow-hidden`}>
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
                  invokeAgentOnProject(project, { prompt, mode, imageDataUrl })
                }
                onOpenPlanner={() => setPlannerOpen(true)}
                onJumpToFile={(path) => {
                  handleSelectFile(path);
                  setMobileOverlayPanel('code');
                }}
                onOpenTerminal={() => setMobileOverlayPanel('terminal')}
                onRollbackSnapshot={(snapshot) => {
                  setProject((prev) => (prev ? { ...prev, files: { ...snapshot } } : prev));
                  setPreviewNonce((n) => n + 1);
                  notify('success', 'Fichiers restaurés.');
                }}
                onClearChat={() => setProject((prev) => (prev ? { ...prev, chatHistory: [] } : prev))}
              />
            </div>

            {mobileOverlayPanel && (
              <div className="absolute inset-0 z-30 bg-[#121212] flex flex-col">
                <button
                  type="button"
                  onClick={() => setMobileOverlayPanel(null)}
                  aria-label="Fermer"
                  className="absolute top-2 right-2 w-8 h-8 bg-neutral-800 border border-neutral-700 hover:bg-neutral-700 text-neutral-200 rounded-lg shadow-lg z-40 flex items-center justify-center text-xs cursor-pointer"
                >
                  ✕
                </button>
                <div className="flex-1 min-h-0">{renderRightContent(mobileOverlayPanel)}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modales partagées (Accueil + Workspace) */}
      {plannerOpen && (
        <PlannerModal
          initialHtml={project?.plannerHtml || ''}
          onSaveHtml={(html) => setProject((prev) => (prev ? { ...prev, plannerHtml: html } : prev))}
          onSubmitPlanToAgent={(plainText, html) => {
            if (project) {
              setProject((prev) => (prev ? { ...prev, plannerHtml: html } : prev));
              invokeAgentOnProject(project, {
                prompt: `Implémente ce plan d'architecture complet :\n\n${plainText}`,
                mode: 'plan',
                displayPrompt: `Plan soumis (${plainText.slice(0, 80)}${plainText.length > 80 ? '…' : ''})`,
              });
            } else {
              handleStartFromHomePrompt({
                prompt: `Implémente ce plan d'architecture complet :\n\n${plainText}`,
                templateHint: 'web-react',
                mode: 'agent',
              });
            }
          }}
          onClose={() => setPlannerOpen(false)}
        />
      )}

      {publishOpen && project && (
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
          files={project?.files || {}}
          projectSizeBytes={project?.sizeBytes || 0}
          credits={credits}
          onOpenCredits={() => openStudyCloudPricing('ai')}
          onOpenStorage={() => openStudyCloudPricing('storage')}
          onOpenPlanner={() => setPlannerOpen(true)}
          onOpenPublish={() => {
            if (project) setPublishOpen(true);
            else notify('error', 'Créez ou ouvrez une application avant de publier.');
          }}
          onExportZip={handleExportZip}
          onFixSecurityWithAi={(summary) => {
            if (!project) return;
            setMobileOverlayPanel(null);
            invokeAgentOnProject(project, {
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
