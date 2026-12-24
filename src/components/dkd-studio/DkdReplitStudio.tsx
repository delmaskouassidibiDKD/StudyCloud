import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Code2,
  Edit3,
  Eye,
  Folder,
  GitBranch,
  Home,
  KeyRound,
  Loader2,
  Lock,
  Menu,
  Play,
  Plug,
  Plus,
  RotateCcw,
  Search,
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
import { PublishGlobeIcon, TvMonitorIcon } from './UserOriginalIcons';
import { StudioExpandControls } from './StudioExpandControls';
import {
  StudioActivityItem,
  StudioChatMessage,
  StudioConsoleEntry,
  StudioCreditsState,
  StudioFileDiff,
  StudioLiveAgentState,
  StudioMcpServerConfig,
  StudioMcpServerStatus,
  StudioModelOption,
  StudioPermissionMode,
  StudioPlanStep,
  StudioProjectFull,
  StudioProjectSummary,
  StudioSubagentState,
  StudioTemplateId,
} from './types';
import {
  deleteStudioProject,
  fetchStudioModelsAndCredits,
  getStudioProject,
  listStudioProjects,
  publishStudioSite,
  saveStudioProject,
  unpublishStudioSite,
} from './studioApi';
import {
  ActiveSandboxJobSummary,
  deleteSandboxFile,
  execSandboxCommand,
  fetchProjectSecrets,
  fetchSandboxFiles,
  fetchSandboxModelsAndCredits,
  hydrateSandboxProject,
  publishSandboxProductionSite,
  refreshSandboxPreviewToken,
  SANDBOX_WORKER_URL,
  startSandboxPreview,
  stopSandboxPreview,
  writeSandboxFile,
} from './sandboxClient';
import {
  StudioAgentBridge,
  type StudioAgentBridgeSnapshot,
  type StudioAgentController,
  type StudioAgentSendPayload,
} from './StudioAgentBridge';
import {
  loadSavedAppAiSelection,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../services/appAiModelsService';
import { getTemplateById } from './templates';
import { bundleProjectToHtml } from './previewBundler';
import {
  clearLocalProjectBackup,
  filterValidStudioFiles,
  isSnapshotSafeForRollback,
  loadLocalProjectBackup,
  mergeSyncedFiles,
  saveLocalProjectBackup,
  shouldSkipDestructiveSave,
} from './fileSyncGuard';
import { stopPythonExecution } from './pythonRunner';
import { executeStudioTerminalCommand } from './terminalExecutor';
import { StudioHomeScreen } from './StudioHomeScreen';
import { FileExplorer } from './FileExplorer';
import { PreviewPane, VisualDesignElementInfo, VisualThemeTokens } from './PreviewPane';
import { AgentChatPane } from './AgentChatPane';
import { scanProjectSecurity } from './securityScanner';
import { lazyWithRetry, LazyViewErrorBoundary } from '../../utils/lazyWithRetry';

// Lot 4/5 : Code-splitting résilient (retry auto + ErrorBoundary) des modules lourds
const CodeEditor = lazyWithRetry(() => import('./CodeEditor').then((m) => ({ default: m.CodeEditor })), 'CodeEditor');
const TerminalConsole = lazyWithRetry(() => import('./TerminalConsole').then((m) => ({ default: m.TerminalConsole })), 'TerminalConsole');
const PlannerModal = lazyWithRetry(() => import('./PlannerModal').then((m) => ({ default: m.PlannerModal })), 'PlannerModal');
const PublishModal = lazyWithRetry(() => import('./PublishModal').then((m) => ({ default: m.PublishModal })), 'PublishModal');
const ToolsModal = lazyWithRetry(() => import('./ToolsModal').then((m) => ({ default: m.ToolsModal })), 'ToolsModal');
const ProjectSearchModal = lazyWithRetry(
  () => import('./ProjectSearchModal').then((m) => ({ default: m.ProjectSearchModal })),
  'ProjectSearchModal'
);
const EnvSecretsModal = lazyWithRetry(
  () => import('./EnvSecretsModal').then((m) => ({ default: m.EnvSecretsModal })),
  'EnvSecretsModal'
);
const GitHubExportModal = lazyWithRetry(
  () => import('./GitHubExportModal').then((m) => ({ default: m.GitHubExportModal })),
  'GitHubExportModal'
);

const StudioPanelFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="h-full w-full flex flex-col items-center justify-center bg-[#0b0b0f] text-neutral-400 gap-2 p-6">
    <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
    <span className="text-xs font-medium">{label}</span>
  </div>
);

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

const DKD_STUDIO_RESUME_KEY = 'dkd_studio_resume_state_v1';

interface StudioResumeState {
  screen: 'home' | 'workspace';
  projectId?: string;
  activeFile?: string;
  desktopRightPanel?: WorkspaceRightPanel;
  savedAt: number;
}

function readStudioResumeState(): StudioResumeState | null {
  try {
    const raw = localStorage.getItem(DKD_STUDIO_RESUME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as StudioResumeState;
  } catch {
    return null;
  }
}

function saveStudioResumeState(state: StudioResumeState): void {
  try {
    localStorage.setItem(DKD_STUDIO_RESUME_KEY, JSON.stringify({ ...state, savedAt: Date.now() }));
  } catch {}
}

export const DkdReplitStudio: React.FC<DkdReplitStudioProps> = ({ onBack }) => {
  const viewerExpandLevel = useViewerExpandLevel();

  // Écran actif : restaure automatiquement 'workspace' si l'utilisateur travaillait sur un projet
  const [screen, setScreen] = useState<'home' | 'workspace'>(() => {
    const r = readStudioResumeState();
    return r?.screen === 'workspace' && r?.projectId ? 'workspace' : 'home';
  });

  // Projets & fichiers
  const [projectsList, setProjectsList] = useState<StudioProjectSummary[]>([]);
  const [activeJobs, setActiveJobs] = useState<ActiveSandboxJobSummary[]>([]);
  const [project, setProject] = useState<StudioProjectFull | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string>('');
  const [typingFile, setTypingFile] = useState<string | null>(null);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [syncState, setSyncState] = useState<'saved' | 'saving' | 'offline'>('saved');

  // Sandbox Linux & Serveur Preview en direct
  const [sandboxOnline, setSandboxOnline] = useState(true);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);
  const [livePreviewPort, setLivePreviewPort] = useState<number | null>(null);
  const [isStartingPreview, setIsStartingPreview] = useState(false);
  const [isTerminalCmdRunning, setIsTerminalCmdRunning] = useState(false);

  // Panneaux IDE (Desktop: 3 onglets Aperçu | Code | Terminal + Git | Mobile: tiroirs)
  const [desktopRightPanel, setDesktopRightPanel] = useState<WorkspaceRightPanel>('preview');
  const [mobileOverlayPanel, setMobileOverlayPanel] = useState<WorkspaceRightPanel | null>(null);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<Array<{ id: string; text: string; time: string }>>([]);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [chatPaneWidth, setChatPaneWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('dkd_studio_chat_pane_width') || 0);
      if (saved >= 260 && saved <= 640) return saved;
    } catch {}
    return 350;
  });
  const [renamingProject, setRenamingProject] = useState(false);
  const [renameProjectDraft, setRenameProjectDraft] = useState('');
  const [savedCheckpoints, setSavedCheckpoints] = useState<
    Array<{ id: string; label: string; timestamp: string; filesCount: number; snapshot: Record<string, string> }>
  >([]);

  // Modales
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsInitialSubView, setToolsInitialSubView] = useState<'menu' | 'security' | 'guide'>('menu');
  const [searchOpen, setSearchOpen] = useState(false);
  const [secretsOpen, setSecretsOpen] = useState(false);
  const [githubExportOpen, setGithubExportOpen] = useState(false);
  const [secretsCount, setSecretsCount] = useState(0);
  const [editorJumpToLine, setEditorJumpToLine] = useState<{ path: string; line: number; nonce: number } | null>(null);
  const [mobileFilesCollapsed, setMobileFilesCollapsed] = useState(false);
  const [pendingDeleteProjectId, setPendingDeleteProjectId] = useState<string | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);

  // IA, Boucle Agent autonome & Crédits
  const [models, setModels] = useState<StudioModelOption[]>([
    { id: 'agent-delmas', name: 'Agent Delmas (Auto Code & Linux)' },
  ]);
  const [selectedModel, setSelectedModel] = useState<string>(() => loadSavedAppAiSelection('dkd-studio').modelId || 'agent-delmas');
  const [powerLevel, setPowerLevel] = useState<AiPowerLevel>(() => loadSavedAppAiSelection('dkd-studio').powerLevel);
  const [paidCreditsAlert, setPaidCreditsAlert] = useState<{ open: boolean; modelName: string; message?: string }>({
    open: false,
    modelName: '',
  });
  const [credits, setCredits] = useState<StudioCreditsState | null>(null);
  const [isAgentRunning, setIsAgentRunning] = useState(false);
  const [agentStatusNote, setAgentStatusNote] = useState<string>('');
  const [liveAgentState, setLiveAgentState] = useState<StudioLiveAgentState | null>(null);
  const [agentBridgeSnapshot, setAgentBridgeSnapshot] = useState<StudioAgentBridgeSnapshot | null>(null);

  // Phase 7B : Mode d'autorisation gradué & Serveurs MCP externes (.dkd/mcp.json)
  const [permissionMode, setPermissionMode] = useState<StudioPermissionMode>(() => {
    try {
      const saved = localStorage.getItem('dkd_studio_permission_mode');
      if (saved === 'plan' || saved === 'ask' || saved === 'auto_edit' || saved === 'full_auto') {
        return saved;
      }
    } catch {}
    return 'full_auto';
  });
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [mcpServers, setMcpServers] = useState<StudioMcpServerConfig[]>([]);
  const [mcpStatuses, setMcpStatuses] = useState<StudioMcpServerStatus[]>([]);
  const [mcpToolsCount, setMcpToolsCount] = useState(0);
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpSaving, setMcpSaving] = useState(false);
  const [mcpError, setMcpError] = useState('');
  const [newMcpName, setNewMcpName] = useState('');
  const [newMcpUrl, setNewMcpUrl] = useState('');
  const [newMcpAuthHeader, setNewMcpAuthHeader] = useState('');
  const [newMcpReadOnly, setNewMcpReadOnly] = useState(false);

  // Console, Python & Preview
  const [consoleEntries, setConsoleEntries] = useState<StudioConsoleEntry[]>([]);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [selectedDesignElement, setSelectedDesignElement] = useState<VisualDesignElementInfo | null>(null);
  const [isPythonRunning, setIsPythonRunning] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileSyncTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const filesSyncDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeProjectIdRef = useRef<string | null>(null);
  const notificationsMenuRef = useRef<HTMLDivElement | null>(null);
  const studioAgentCtrlRef = useRef<StudioAgentController | null>(null);
  const pendingInitialSendRef = useRef<{ projectId: string; payload: StudioAgentSendPayload } | null>(null);
  const pendingSnapshotByProjectRef = useRef<Record<string, Record<string, string>>>({});
  const lastSyncedPreviewUrlRef = useRef<string | null>(null);
  const lastTerminalKeyRef = useRef<string>('');
  const isMountedRef = useRef<boolean>(true);
  const isHydratingRef = useRef<boolean>(false);
  const skipNextAutoSaveRef = useRef<boolean>(false);
  const highestFilesCountRef = useRef<Record<string, number>>({});
  const autoStartPreviewProjectRef = useRef<string | null>(null);
  const autoFixFromPreviewRef = useRef<((errText: string) => void) | null>(null);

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
        ...prev.slice(-220),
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
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      resetViewerExpand();
      stopPythonExecution();
      // Détacher uniquement les timers locaux — le StudioAgent Durable Object continue côté Cloudflare !
      if (filesSyncDebounceRef.current) clearTimeout(filesSyncDebounceRef.current);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      fileSyncTimersRef.current.forEach((timer) => clearTimeout(timer));
      fileSyncTimersRef.current.clear();
    };
  }, []);

  // Suivi responsive viewport (un seul AgentChatPane monté en DOM) + fermeture notifications au clic extérieur / Escape
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    const onDocDown = (e: MouseEvent) => {
      if (notificationsMenuRef.current && !notificationsMenuRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotificationsOpen(false);
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Raccourci global Ctrl+Shift+F (Cmd+Shift+F) uniquement quand un projet est ouvert dans le workspace
  useEffect(() => {
    if (screen !== 'workspace' || !project?.id) {
      setSearchOpen(false);
      setSecretsOpen(false);
      setGithubExportOpen(false);
      return;
    }
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', onShortcut);
    return () => document.removeEventListener('keydown', onShortcut);
  }, [screen, project?.id]);

  // Charger les checkpoints Git indépendants du chat + compter les secrets .env actifs du projet
  useEffect(() => {
    activeProjectIdRef.current = project?.id || null;
    if (!project?.id) {
      setSavedCheckpoints([]);
      setSecretsCount(0);
      return;
    }
    try {
      const raw = localStorage.getItem(`dkd_studio_git_cp_${project.id}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setSavedCheckpoints(Array.isArray(parsed) ? parsed : []);
    } catch {
      setSavedCheckpoints([]);
    }
    let cancelled = false;
    fetchProjectSecrets(project.id)
      .then((res) => {
        if (!cancelled && res.ok) setSecretsCount(res.secrets.length);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [project?.id]);

  // Persister en continu l'écran & projet ouverts pour revenir EXACTEMENT au même endroit après rechargement ou mise à jour
  useEffect(() => {
    if (screen === 'workspace' && project?.id) {
      saveStudioResumeState({
        screen: 'workspace',
        projectId: project.id,
        activeFile,
        desktopRightPanel,
        savedAt: Date.now(),
      });
    }
  }, [screen, project?.id, activeFile, desktopRightPanel]);

  useEffect(() => {
    const flushBeforeReload = () => {
      if (screen === 'workspace' && project?.id) {
        saveStudioResumeState({
          screen: 'workspace',
          projectId: project.id,
          activeFile,
          desktopRightPanel,
          savedAt: Date.now(),
        });
      }
    };
    window.addEventListener('studycloud_before_update_reload', flushBeforeReload);
    return () => window.removeEventListener('studycloud_before_update_reload', flushBeforeReload);
  }, [screen, project?.id, activeFile, desktopRightPanel]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (searchOpen) {
        setSearchOpen(false);
        return;
      }
      if (secretsOpen) {
        setSecretsOpen(false);
        return;
      }
      if (githubExportOpen) {
        setGithubExportOpen(false);
        return;
      }
      if (pendingDeleteProjectId) {
        setPendingDeleteProjectId(null);
        return;
      }
      if (mcpModalOpen) {
        setMcpModalOpen(false);
        return;
      }
      if (toolsOpen) {
        setToolsOpen(false);
        setToolsInitialSubView('menu');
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
      if (mobileOverlayPanel) {
        setMobileOverlayPanel(null);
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
  }, [
    viewerExpandLevel,
    searchOpen,
    secretsOpen,
    githubExportOpen,
    pendingDeleteProjectId,
    mcpModalOpen,
    toolsOpen,
    publishOpen,
    plannerOpen,
    workspaceMenuOpen,
    mobileOverlayPanel,
  ]);

  const handleChangePermissionMode = useCallback((next: StudioPermissionMode) => {
    setPermissionMode(next);
    try {
      localStorage.setItem('dkd_studio_permission_mode', next);
    } catch {}
    void studioAgentCtrlRef.current?.syncConfig({ permissionMode: next });
  }, []);

  const handleSelectModel = useCallback((nextModelId: string) => {
    setSelectedModel(nextModelId);
    const chosen = models.find((m) => m.id === nextModelId);
    const starredId = (models.find((m) => m.isDefault) || models[0])?.id || null;
    const nextPower: AiPowerLevel = chosen?.supportsPowerLevels ? powerLevel : 'standard';
    if (!chosen?.supportsPowerLevels) setPowerLevel('standard');
    saveAppAiSelection('dkd-studio', nextModelId, nextPower, starredId);
    void studioAgentCtrlRef.current?.syncConfig({ modelId: nextModelId });
  }, [models, powerLevel]);

  const handleSelectPowerLevel = useCallback((nextLevel: AiPowerLevel) => {
    setPowerLevel(nextLevel);
    const starredId = (models.find((m) => m.isDefault) || models[0])?.id || null;
    saveAppAiSelection('dkd-studio', selectedModel, nextLevel, starredId);
  }, [models, selectedModel]);

  const handleRequirePaidCredits = useCallback((model: AppAiModelOption) => {
    setPaidCreditsAlert({
      open: true,
      modelName: model.name,
      message: `Le modèle « ${model.name} » est réservé aux crédits IA payants. Rechargez votre compte pour l'utiliser dans DKD Studio.`,
    });
  }, []);

  const handleOpenMcpModal = useCallback(async () => {
    if (!project) return;
    setMcpModalOpen(true);
    setMcpError('');
    setMcpLoading(true);
    try {
      // Lire la configuration déclarative locale (.dkd/mcp.json) + état live natif `StudioAgent.mcp`
      let declaredServers: StudioMcpServerConfig[] = [];
      try {
        const raw = project.files['.dkd/mcp.json'];
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.mcpServers)) declaredServers = parsed.mcpServers;
        }
      } catch {
        declaredServers = [];
      }

      const ctrl = studioAgentCtrlRef.current;
      const liveMcp = ctrl && ctrl.projectId === project.id ? await ctrl.listMcpServers() : null;
      const liveServersObj = (liveMcp?.servers || {}) as Record<string, any>;
      const liveTools = Array.isArray(liveMcp?.tools) ? liveMcp.tools : [];

      const liveStatuses: StudioMcpServerStatus[] = Object.entries(liveServersObj).map(([id, srv]) => {
        const count = liveTools.filter((t: any) => t?.serverId === id).length;
        const isReady = String(srv?.state || '').toLowerCase() === 'ready';
        return {
          id,
          name: String(srv?.name || id),
          ok: isReady,
          toolsCount: count,
          error: !isReady && srv?.state ? `État : ${srv.state}` : undefined,
        };
      });

      // Fusionner les serveurs connectés dans le DO même s'ils ne figurent pas encore dans .dkd/mcp.json
      const mergedServers: StudioMcpServerConfig[] = [...declaredServers];
      for (const [id, srv] of Object.entries(liveServersObj)) {
        const url = String(srv?.server_url || '');
        if (!url) continue;
        const exists = mergedServers.some((s) => s.id === id || s.url === url);
        if (!exists) {
          mergedServers.push({
            id,
            name: String(srv?.name || id),
            url,
            enabled: true,
          });
        }
      }

      if (isMountedRef.current) {
        setMcpServers(mergedServers);
        setMcpStatuses(liveStatuses);
        setMcpToolsCount(liveTools.length);
      }
    } catch (e: any) {
      if (isMountedRef.current) setMcpError(e?.message || 'Impossible de charger les serveurs MCP.');
    } finally {
      if (isMountedRef.current) setMcpLoading(false);
    }
  }, [project]);

  const handleAddMcpServer = useCallback(() => {
    const cleanName = newMcpName.trim();
    const cleanUrl = newMcpUrl.trim();
    if (!cleanName || !cleanUrl) {
      setMcpError('Veuillez renseigner un nom et une URL HTTPS.');
      return;
    }
    if (!cleanUrl.toLowerCase().startsWith('https://')) {
      setMcpError('Seules les URLs HTTPS publiques sont autorisées pour MCP.');
      return;
    }
    const id = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || `mcp_${Date.now().toString(36)}`;
    if (mcpServers.some((s) => s.id === id)) {
      setMcpError(`Un serveur MCP nommé "${id}" existe déjà.`);
      return;
    }
    const headers: Record<string, string> | undefined = newMcpAuthHeader.trim()
      ? { Authorization: newMcpAuthHeader.trim() }
      : undefined;
    setMcpServers((prev) => [
      ...prev,
      {
        id,
        name: cleanName,
        url: cleanUrl,
        enabled: true,
        readOnly: newMcpReadOnly,
        ...(headers ? { headers } : {}),
      },
    ]);
    setNewMcpName('');
    setNewMcpUrl('');
    setNewMcpAuthHeader('');
    setNewMcpReadOnly(false);
    setMcpError('');
  }, [newMcpName, newMcpUrl, newMcpAuthHeader, newMcpReadOnly, mcpServers]);

  const handleSaveMcpServers = useCallback(async () => {
    if (!project) return;
    setMcpSaving(true);
    setMcpError('');
    try {
      const ctrl = studioAgentCtrlRef.current;
      if (!ctrl || ctrl.projectId !== project.id) {
        setMcpError('Connexion WebSocket StudioAgent non prête. Réessayez dans un instant.');
        return;
      }

      // 1. Synchroniser directement avec `StudioAgent.mcp` (Cloudflare Agents SDK natif)
      const currentLive = await ctrl.listMcpServers();
      const existingServers = (currentLive?.servers || {}) as Record<string, any>;
      const desiredActiveUrls = new Set(
        mcpServers.filter((s) => s.enabled && s.url).map((s) => s.url.trim())
      );

      for (const [liveId, srv] of Object.entries(existingServers)) {
        const liveUrl = String(srv?.server_url || '').trim();
        if (!desiredActiveUrls.has(liveUrl)) {
          await ctrl.disconnectMcpServer(liveId);
        }
      }

      const errors: string[] = [];
      for (const srv of mcpServers) {
        if (!srv.enabled || !srv.url) continue;
        const conn = await ctrl.connectMcpServer({
          name: srv.name,
          url: srv.url,
          headers: srv.headers,
        });
        if (!conn.ok) {
          errors.push(`${srv.name}: ${conn.error || 'Connexion refusée'}`);
        }
      }

      // 2. Relire l'état MCP réel découvert par Cloudflare Agents SDK
      const refreshed = await ctrl.listMcpServers();
      const refreshedServersObj = (refreshed?.servers || {}) as Record<string, any>;
      const refreshedTools = Array.isArray(refreshed?.tools) ? refreshed.tools : [];
      const nextStatuses: StudioMcpServerStatus[] = Object.entries(refreshedServersObj).map(([id, srv]) => {
        const count = refreshedTools.filter((t: any) => t?.serverId === id).length;
        const isReady = String(srv?.state || '').toLowerCase() === 'ready';
        return {
          id,
          name: String(srv?.name || id),
          ok: isReady,
          toolsCount: count,
          error: !isReady && srv?.state ? `État : ${srv.state}` : undefined,
        };
      });

      // 3. Persister .dkd/mcp.json dans le workspace & le conteneur Linux
      const serializedMcp = JSON.stringify({ mcpServers }, null, 2);
      void writeSandboxFile(project.id, '.dkd/mcp.json', serializedMcp).catch(() => {});

      if (!isMountedRef.current) return;
      setMcpStatuses(nextStatuses);
      setMcpToolsCount(refreshedTools.length);
      setProject((prev) =>
        prev && prev.id === project.id
          ? { ...prev, files: { ...prev.files, '.dkd/mcp.json': serializedMcp } }
          : prev
      );

      if (errors.length > 0) {
        setMcpError(errors.join(' · '));
      } else {
        notify(
          'success',
          refreshedTools.length > 0
            ? `MCP natif configuré · ${refreshedTools.length} outil(s) découvert(s).`
            : 'Configuration MCP enregistrée (.dkd/mcp.json).'
        );
      }
    } catch (e: any) {
      if (isMountedRef.current) setMcpError(e?.message || 'Erreur lors de la synchronisation MCP.');
    } finally {
      if (isMountedRef.current) setMcpSaving(false);
    }
  }, [project, mcpServers, notify]);

  // Approbation Human-in-the-Loop native AI SDK v7 (`needsApproval` -> `addToolApprovalResponse`)
  const handleRespondInteraction = useCallback(
    async (params: {
      interactionId: string;
      decision: 'approved' | 'rejected' | 'answered';
      answer?: string;
    }) => {
      if (!project) return;
      const ctrl = studioAgentCtrlRef.current;
      if (!ctrl || ctrl.projectId !== project.id) {
        notify('error', 'Connexion WebSocket StudioAgent non prête. Patientez une seconde et réessayez.');
        return;
      }
      await ctrl.respondApproval({
        approvalId: params.interactionId,
        approved: params.decision === 'approved',
        reason: params.answer,
      });
      setLiveAgentState((prev) =>
        prev
          ? {
              ...prev,
              pendingInteraction: null,
              statusMessage:
                params.decision === 'approved'
                  ? 'Action autorisée — reprise en direct de StudioAgent…'
                  : 'Action refusée — StudioAgent adapte sa stratégie…',
            }
          : prev
      );
    },
    [project, notify]
  );

  // Pont console, erreurs d'exécution & auto-réparation 1 clic depuis l'aperçu (Vite Linux ou srcDoc)
  useEffect(() => {
    let lastMsgKey = '';
    let lastMsgTs = 0;

    let sandboxOrigin: string | null = null;
    try {
      sandboxOrigin = new URL(SANDBOX_WORKER_URL).origin;
    } catch {}

    let allowedPreviewOrigin: string | null = null;
    if (livePreviewUrl) {
      try {
        allowedPreviewOrigin = new URL(livePreviewUrl).origin;
      } catch {}
    }

    const onPreviewMessage = (ev: MessageEvent) => {
      const payload = ev.data;
      if (!payload || typeof payload !== 'object') return;
      const originOk =
        ev.origin === 'null' ||
        ev.origin === window.location.origin ||
        (sandboxOrigin !== null && ev.origin === sandboxOrigin) ||
        (allowedPreviewOrigin !== null && ev.origin === allowedPreviewOrigin);
      if (!originOk) return;

      if (payload.type === 'DKD_PREVIEW_AUTOFIX') {
        const errText = String(payload.error || "Erreur d'exécution dans l'aperçu").trim();
        if (errText && autoFixFromPreviewRef.current) {
          autoFixFromPreviewRef.current(errText);
        }
        return;
      }

      if (payload.type === 'DKD_DESIGN_ELEMENT_SELECTED' && payload.element && typeof payload.element === 'object') {
        setSelectedDesignElement(payload.element as VisualDesignElementInfo);
        return;
      }

      if (payload.type !== 'DKD_PREVIEW_CONSOLE') return;

      const text = String(payload.text || '').trim();
      if (!text) return;
      const rawLevel = String(payload.level || 'log');
      const level: StudioConsoleEntry['level'] =
        rawLevel === 'error' ? 'error' : rawLevel === 'warn' ? 'warn' : 'log';

      // Ignorer les erreurs réseau bénignes de WebSocket HMR dans l'aperçu
      if (level === 'error' && /WebSocket|ERR_CONNECTION_REFUSED|ResizeObserver loop/i.test(text)) return;

      const dedupeKey = `${level}:${text.slice(0, 160)}`;
      const now = Date.now();
      if (dedupeKey === lastMsgKey && now - lastMsgTs < 2500) return;
      lastMsgKey = dedupeKey;
      lastMsgTs = now;

      pushConsole(level, text.slice(0, 1500), String(payload.source || 'preview'));
    };

    window.addEventListener('message', onPreviewMessage);
    return () => window.removeEventListener('message', onPreviewMessage);
  }, [livePreviewUrl, pushConsole]);

  // Synchronisation fichiers propre à la demande (zéro polling HTTP toutes les 2,2 s)
  const syncFilesFromSandboxOnce = useCallback(async (targetProjectId: string) => {
    if (!isMountedRef.current || activeProjectIdRef.current !== targetProjectId) return;
    const freshFiles = await fetchSandboxFiles(targetProjectId).catch(() => null);
    if (!isMountedRef.current || activeProjectIdRef.current !== targetProjectId) return;
    if (!freshFiles || Object.keys(freshFiles).length === 0) return;

    skipNextAutoSaveRef.current = true;
    setProject((prev) => {
      if (!prev || prev.id !== targetProjectId) return prev;
      const merged = mergeSyncedFiles(prev.files, freshFiles);
      const count = Object.keys(merged).length;
      if (count > 0) {
        highestFilesCountRef.current[targetProjectId] = Math.max(
          highestFilesCountRef.current[targetProjectId] || 0,
          count
        );
        saveLocalProjectBackup(targetProjectId, merged);
      }
      return { ...prev, files: merged };
    });
  }, []);

  // Hydratation unique d'un projet ouvert (le WebSocket StudioAgentBridge gère la reprise live après F5)
  const hydrateWorkspaceOnOpen = useCallback(
    async (targetProjectId: string, filesToHydrate?: Record<string, string> | null) => {
      if (!filesToHydrate || Object.keys(filesToHydrate).length === 0) return;
      try {
        const h = await hydrateSandboxProject(targetProjectId, filesToHydrate);
        if (!isMountedRef.current || activeProjectIdRef.current !== targetProjectId) return;
        setSandboxOnline(true);
        if (h.previewUrl) {
          lastSyncedPreviewUrlRef.current = h.previewUrl;
          setLivePreviewUrl(h.previewUrl);
          setPreviewNonce((n) => n + 1);
          return;
        }
        const isWebProj =
          Boolean(filesToHydrate['package.json']) || Boolean(filesToHydrate['index.html']);
        if (isWebProj && autoStartPreviewProjectRef.current !== targetProjectId) {
          autoStartPreviewProjectRef.current = targetProjectId;
          setIsStartingPreview(true);
          try {
            const srv = await startSandboxPreview(targetProjectId, filesToHydrate);
            if (isMountedRef.current && activeProjectIdRef.current === targetProjectId && srv.ok && srv.previewUrl) {
              lastSyncedPreviewUrlRef.current = srv.previewUrl;
              setLivePreviewUrl(srv.previewUrl);
              setLivePreviewPort(srv.port);
              setPreviewNonce((n) => n + 1);
            }
          } catch {
            // L'utilisateur conserve le bouton Démarrer en secours
          } finally {
            if (isMountedRef.current) setIsStartingPreview(false);
          }
        }
      } catch {
        // Hydratation non bloquante (StudioAgent ré-hydrate aussi côté serveur)
      }
    },
    []
  );

  // Callbacks temps réel du pont WebSocket natif StudioAgentBridge (useAgent + useAgentChat)
  const handleStudioAgentControllerChange = useCallback(
    (ctrl: StudioAgentController | null) => {
      studioAgentCtrlRef.current = ctrl;
      if (ctrl && pendingInitialSendRef.current && pendingInitialSendRef.current.projectId === ctrl.projectId) {
        const queued = pendingInitialSendRef.current;
        pendingInitialSendRef.current = null;
        void ctrl.sendPrompt(queued.payload).catch((err: any) => {
          if (isMountedRef.current) {
            setIsAgentRunning(false);
            setAgentStatusNote('');
            notify('error', err?.message || 'Impossible d’envoyer votre demande à StudioAgent.');
          }
        });
      }
    },
    [notify]
  );

  const handleStudioAgentSnapshot = useCallback(
    (snap: StudioAgentBridgeSnapshot) => {
      if (!isMountedRef.current || activeProjectIdRef.current !== snap.projectId) return;
      setAgentBridgeSnapshot(snap);
      if (snap.connected) setSandboxOnline(true);

      const runningNow = snap.isStreaming || snap.isRecovering;
      setIsAgentRunning(runningNow);
      if (runningNow && saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      setLiveAgentState(snap.liveState);
      setAgentStatusNote(snap.liveState?.statusMessage || '');
      setTypingFile(snap.activeWritingPath);

      // Respect strict du Preview Gate : ne jamais basculer sur un aperçu cassé si lastBuildOk === false
      const hasBuildFailure = snap.remoteState?.lastBuildOk === false;
      if (snap.latestPreviewUrl && !hasBuildFailure && snap.latestPreviewUrl !== lastSyncedPreviewUrlRef.current) {
        lastSyncedPreviewUrlRef.current = snap.latestPreviewUrl;
        setLivePreviewUrl(snap.latestPreviewUrl);
        setLivePreviewPort(snap.latestPreviewPort || 5173);
        setPreviewNonce((n) => n + 1);
        setDesktopRightPanel('preview');
      }

      if (
        snap.remoteState &&
        typeof snap.remoteState.creditsRemaining === 'number' &&
        Number.isFinite(snap.remoteState.creditsRemaining)
      ) {
        const rem = snap.remoteState.creditsRemaining;
        setCredits((prev) =>
          prev
            ? { ...prev, balance: rem }
            : { balance: rem, giftRemaining: rem, purchasedRemaining: 0, totalConsumed: 0, tokensPerCredit: 2000 }
        );
      }

      if (snap.terminalLines.length > 0) {
        const key = `${snap.projectId}:${snap.terminalLines.length}:${snap.terminalLines[snap.terminalLines.length - 1]?.text.slice(0, 80)}`;
        if (key !== lastTerminalKeyRef.current) {
          lastTerminalKeyRef.current = key;
          const latest = snap.terminalLines[snap.terminalLines.length - 1];
          if (latest) {
            pushConsole(latest.level, latest.text, 'agent');
          }
        }
      }
    },
    [pushConsole]
  );

  const handleStudioAgentFilesRevision = useCallback(
    (targetProjectId: string, _revision: number) => {
      if (filesSyncDebounceRef.current) clearTimeout(filesSyncDebounceRef.current);
      filesSyncDebounceRef.current = setTimeout(() => {
        filesSyncDebounceRef.current = null;
        void syncFilesFromSandboxOnce(targetProjectId);
      }, 450);
    },
    [syncFilesFromSandboxOnce]
  );

  const handleStudioAgentTurnFinished = useCallback(
    async (targetProjectId: string, outcome: string) => {
      if (!isMountedRef.current || activeProjectIdRef.current !== targetProjectId) return;
      if (filesSyncDebounceRef.current) {
        clearTimeout(filesSyncDebounceRef.current);
        filesSyncDebounceRef.current = null;
      }
      await syncFilesFromSandboxOnce(targetProjectId);

      // Rafraîchir les crédits exacts (cadeau + achetés) une seule fois à la fin du tour
      fetchSandboxModelsAndCredits()
        .then((res) => {
          if (isMountedRef.current && res?.credits) setCredits(res.credits);
        })
        .catch(() => {});

      // Respect strict du Preview Gate : si le dernier build a échoué, ouvrir le Terminal
      if (agentBridgeSnapshot?.remoteState?.lastBuildOk === false) {
        setDesktopRightPanel('terminal');
      }
      if (outcome === 'error') {
        notify('error', 'Le tour StudioAgent s’est interrompu sur une erreur. Consultez le chat ou le Terminal.');
      }
    },
    [syncFilesFromSandboxOnce, agentBridgeSnapshot?.remoteState?.lastBuildOk, notify]
  );

  const handleStudioAgentMcpUpdate = useCallback(
    (statuses: StudioMcpServerStatus[], toolsCount: number) => {
      if (!isMountedRef.current) return;
      setMcpStatuses(statuses);
      setMcpToolsCount(toolsCount);
    },
    []
  );

  const handleStudioAgentError = useCallback(
    (message: string) => {
      if (!isMountedRef.current || !message) return;
      notify('error', message);
    },
    [notify]
  );

  const openProjectIntoWorkspace = useCallback(
    (
      proj: StudioProjectFull,
      autoHydrate = true,
      opts?: {
        preservePanel?: WorkspaceRightPanel;
        preserveFile?: string;
        checkBackgroundJob?: boolean;
        isKnownRunningJob?: boolean;
      }
    ) => {
      isHydratingRef.current = true;
      if (filesSyncDebounceRef.current) {
        clearTimeout(filesSyncDebounceRef.current);
        filesSyncDebounceRef.current = null;
      }
      fileSyncTimersRef.current.forEach((t) => clearTimeout(t));
      fileSyncTimersRef.current.clear();
      activeProjectIdRef.current = proj.id;
      lastSyncedPreviewUrlRef.current = null;
      lastTerminalKeyRef.current = '';
      setAgentBridgeSnapshot(null);
      setIsAgentRunning(Boolean(opts?.isKnownRunningJob));
      setLiveAgentState(null);
      setAgentStatusNote('');
      setSelectedDesignElement(null);
      setEditorJumpToLine(null);
      setRenamingProject(false);
      setMcpToolsCount(0);
      // Récupération automatique depuis la sauvegarde locale si D1 a renvoyé 0 fichier
      const localBackup = loadLocalProjectBackup(proj.id);
      const recoveredFiles = mergeSyncedFiles(localBackup, proj.files);
      const safeProj: StudioProjectFull =
        Object.keys(recoveredFiles).length > 0
          ? { ...proj, files: recoveredFiles }
          : proj;
      const recoveredCount = Object.keys(safeProj.files || {}).length;
      if (recoveredCount > 0) {
        highestFilesCountRef.current[safeProj.id] = Math.max(
          highestFilesCountRef.current[safeProj.id] || 0,
          recoveredCount
        );
        saveLocalProjectBackup(safeProj.id, safeProj.files);
      }
      setProject(safeProj);
      const keys = Object.keys(safeProj.files || {});
      const preferred =
        (opts?.preserveFile && keys.includes(opts.preserveFile) ? opts.preserveFile : '') ||
        keys.find((k) => k === 'src/App.tsx') ||
        keys.find((k) => k === 'index.html') ||
        keys.find((k) => k === 'main.py') ||
        keys[0] ||
        '';
      setActiveFile(preferred);
      setOpenTabs(preferred ? [preferred] : []);
      setTypingFile(null);
      setConsoleEntries([]);
      setLivePreviewUrl(null);
      setLivePreviewPort(null);
      setPreviewNonce((n) => n + 1);
      setDesktopRightPanel(opts?.preservePanel || 'preview');
      setMobileOverlayPanel(null);
      setScreen('workspace');
      saveStudioResumeState({
        screen: 'workspace',
        projectId: proj.id,
        activeFile: preferred,
        desktopRightPanel: opts?.preservePanel || 'preview',
        savedAt: Date.now(),
      });
      setTimeout(() => {
        isHydratingRef.current = false;
      }, 250);

      // Hydratation unique du conteneur si le projet contient déjà des fichiers
      // (le WebSocket StudioAgentBridge synchronise automatiquement l'historique et reprend tout flux actif)
      if (autoHydrate && keys.length > 0 && !opts?.isKnownRunningJob) {
        void hydrateWorkspaceOnOpen(proj.id, safeProj.files);
      }
    },
    [hydrateWorkspaceOnOpen]
  );

  // Chargement initial : modèles Sandbox Linux + projets D1 + reprise automatique du projet & job en arrière-plan
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      setIsLoadingProjects(true);
      const [sandboxModelsRes, projList] = await Promise.all([
        fetchSandboxModelsAndCredits().catch(() => null),
        listStudioProjects().catch(() => null),
      ]);
      const runningJobs: ActiveSandboxJobSummary[] = [];
      if (cancelled) return;

      let loadedModels: StudioModelOption[] = [];
      let loadedCredits: StudioCreditsState | null = null;
      if (sandboxModelsRes) {
        setSandboxOnline(true);
        if (sandboxModelsRes.models.length > 0) {
          loadedModels = sandboxModelsRes.models;
          setModels(sandboxModelsRes.models);
        }
        if (sandboxModelsRes.credits) {
          loadedCredits = sandboxModelsRes.credits;
          setCredits(sandboxModelsRes.credits);
        }
      } else {
        setSandboxOnline(false);
        const fallback = await fetchStudioModelsAndCredits().catch(() => null);
        if (!cancelled && fallback) {
          if (fallback.models.length > 0) {
            loadedModels = fallback.models;
            setModels(fallback.models);
          }
          if (fallback.credits) {
            loadedCredits = fallback.credits;
            setCredits(fallback.credits);
          }
        }
      }

      if (!cancelled && loadedModels.length > 0) {
        const mapped: AppAiModelOption[] = loadedModels.map((m) => ({
          id: m.id,
          model_id: m.id,
          source: m.provider || 'openrouter',
          provider: m.provider || 'openrouter',
          name: m.name,
          nickname: m.name,
          is_default: m.isDefault ? 1 : 0,
          supports_power_levels: Boolean(m.supportsPowerLevels),
          direct_file_mode: m.directFileMode !== undefined ? Boolean(m.directFileMode) : Boolean(m.supportsVision ?? true),
          paid_credits_only: Boolean(m.paidCreditsOnly),
          detected_vision: Boolean(m.supportsVision ?? true),
        }));
        const initial = resolveInitialAppAiSelection(
          'dkd-studio',
          mapped,
          (loadedCredits?.purchasedRemaining ?? 0) > 0
        );
        if (initial.model) {
          setSelectedModel(initial.model.model_id || initial.model.id);
          setPowerLevel(initial.powerLevel);
        }
      }

      if (projList) {
        setProjectsList(projList);
      }
      setActiveJobs(runningJobs || []);

      // Restaurer EXACTEMENT l'espace de travail où se trouvait l'utilisateur avant un rechargement ou une mise à jour
      const resume = readStudioResumeState();
      const targetResumeId =
        resume?.screen === 'workspace' && resume.projectId
          ? resume.projectId
          : runningJobs && runningJobs.length > 0 && resume?.screen !== 'home'
            ? runningJobs[0].projectId
            : null;

      if (targetResumeId) {
        const knownRunning = (runningJobs || []).some((j) => j.projectId === targetResumeId);
        try {
          const full = await getStudioProject(targetResumeId);
          if (!cancelled) {
            openProjectIntoWorkspace(full, true, {
              preservePanel: resume?.desktopRightPanel,
              preserveFile: resume?.activeFile,
              checkBackgroundJob: true,
              isKnownRunningJob: knownRunning,
            });
          }
        } catch {
          // Si le projet vient juste d'être créé et n'est pas encore dans D1, vérifier le job actif
          const active = (runningJobs || []).find((j) => j.projectId === targetResumeId);
          if (!cancelled && active) {
            const shell = createProjectRecord(active.projectName || 'Projet en cours', 'web-react', true);
            shell.id = active.projectId;
            openProjectIntoWorkspace(shell, false, {
              preservePanel: resume?.desktopRightPanel,
              checkBackgroundJob: true,
              isKnownRunningJob: true,
            });
          } else if (!cancelled) {
            saveStudioResumeState({ screen: 'home', savedAt: Date.now() });
            setScreen('home');
          }
        }
      }

      if (!cancelled) setIsLoadingProjects(false);
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [openProjectIntoWorkspace]);

  const persistProjectNow = useCallback(async (target: StudioProjectFull) => {
    const cleanFiles = filterValidStudioFiles(target.files);
    const highestKnown = highestFilesCountRef.current[target.id] || 0;
    // Garde-fou anti-écrasement : ne JAMAIS écraser un projet qui contenait déjà des fichiers avec `{}` !
    if (shouldSkipDestructiveSave(highestKnown, cleanFiles)) {
      return;
    }
    const cleanCount = Object.keys(cleanFiles).length;
    if (cleanCount > 0) {
      highestFilesCountRef.current[target.id] = Math.max(highestKnown, cleanCount);
      saveLocalProjectBackup(target.id, cleanFiles);
    }
    setSyncState('saving');
    try {
      const res = await saveStudioProject({
        id: target.id,
        name: target.name,
        description: target.description,
        template: target.template,
        files: cleanFiles,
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
    } catch (err: any) {
      setSyncState('offline');
      if (err?.code === 'STORAGE_QUOTA_EXCEEDED' || err?.status === 413) {
        notify(
          'error',
          err?.message ||
            'Espace de stockage StudyCloud insuffisant. Augmentez votre stockage dans Mon stockage pour sauvegarder ce projet.'
        );
      }
    }
  }, [notify]);

  // Auto-save D1 dès que le projet actif change (hors exécution agent et hors sauvegarde immédiate déjà déclenchée)
  useEffect(() => {
    if (!project || isHydratingRef.current || screen !== 'workspace' || isAgentRunning) return;
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSyncState('saving');
    saveTimerRef.current = setTimeout(() => {
      persistProjectNow(project);
    }, 1400);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [project?.files, project?.chatHistory, project?.plannerHtml, project?.name, screen, isAgentRunning, persistProjectNow]);

  const handleOpenExistingProject = useCallback(
    async (projectId: string) => {
      const activeJob = activeJobs.find((j) => j.projectId === projectId);
      try {
        const full = await getStudioProject(projectId);
        openProjectIntoWorkspace(full, true, {
          checkBackgroundJob: true,
          isKnownRunningJob: Boolean(activeJob),
        });
        setSyncState('saved');
      } catch (err: any) {
        if (activeJob) {
          const shell = createProjectRecord(activeJob.projectName || 'Projet en cours', 'web-react', true);
          shell.id = activeJob.projectId;
          openProjectIntoWorkspace(shell, false, {
            checkBackgroundJob: true,
            isKnownRunningJob: true,
          });
          setSyncState('saved');
          return;
        }
        notify('error', err?.message || 'Impossible de charger ce projet.');
      }
    },
    [activeJobs, openProjectIntoWorkspace, notify]
  );

  const handleDeleteProject = useCallback((projectId: string) => {
    setPendingDeleteProjectId(projectId);
  }, []);

  const confirmDeleteProject = useCallback(async () => {
    const projectId = pendingDeleteProjectId;
    if (!projectId) return;
    setIsDeletingProject(true);
    try {
      await deleteStudioProject(projectId);
      clearLocalProjectBackup(projectId);
      delete highestFilesCountRef.current[projectId];
      if (autoStartPreviewProjectRef.current === projectId) {
        autoStartPreviewProjectRef.current = null;
      }
      setProjectsList((prev) => prev.filter((p) => p.id !== projectId));
      setActiveJobs((prev) => prev.filter((j) => j.projectId !== projectId));
      if (project?.id === projectId) {
        setProject(null);
        saveStudioResumeState({ screen: 'home', savedAt: Date.now() });
        setScreen('home');
      }
      setPendingDeleteProjectId(null);
      notify('success', 'Application supprimée.');
    } catch (err: any) {
      notify('error', err?.message || 'Erreur lors de la suppression.');
    } finally {
      setIsDeletingProject(false);
    }
  }, [pendingDeleteProjectId, project?.id, notify]);

  const handleCreateBlankProject = useCallback(
    async (tpl: StudioTemplateId) => {
      const fresh = createProjectRecord(
        tpl === 'python' ? 'Script Python' : 'Nouvelle application',
        tpl,
        false
      );
      openProjectIntoWorkspace(fresh, true);
      await persistProjectNow(fresh);
    },
    [openProjectIntoWorkspace, persistProjectNow]
  );

  // Exécution réelle dans le Terminal Linux du conteneur (avec fallback Pyodide/local si hors-ligne)
  const runTerminalCommand = useCallback(
    async (rawCmd: string) => {
      const trimmed = rawCmd.trim();
      if (!trimmed || !project) return;
      if (trimmed === 'clear' || trimmed === 'cls') {
        setConsoleEntries([]);
        return;
      }

      pushConsole('cmd', `$ ${trimmed}`, 'terminal');
      setIsTerminalCmdRunning(true);

      try {
        const execProjId = project.id;
        const res = await execSandboxCommand(execProjId, trimmed);
        if (activeProjectIdRef.current !== execProjId) return;
        setSandboxOnline(true);
        if (res.stdout.trim()) pushConsole('log', res.stdout, 'linux');
        if (res.stderr.trim()) pushConsole(res.ok ? 'warn' : 'error', res.stderr, 'linux');
        if (!res.ok && !res.stderr.trim()) {
          pushConsole('error', `Commande terminée avec le code ${res.exitCode}`, 'linux');
        }

        // Resynchroniser l'arborescence si la commande a pu créer/modifier des fichiers (fusion non-destructive)
        if (/\b(npm|touch|rm|mv|cp|mkdir|git|python|vite)\b/i.test(trimmed)) {
          const updated = await fetchSandboxFiles(execProjId).catch(() => null);
          if (updated && Object.keys(updated).length > 0 && activeProjectIdRef.current === execProjId) {
            setProject((prev) => {
              if (!prev || prev.id !== execProjId) return prev;
              const nextFiles = mergeSyncedFiles(prev.files, updated, {
                allowExactReplace: /\brm\b/.test(trimmed),
              });
              saveLocalProjectBackup(prev.id, nextFiles);
              return { ...prev, files: nextFiles };
            });
          }
        }
      } catch (execErr: any) {
        // Ne JAMAIS masquer une vraie erreur métier/sécurité/crédits (400/402/403/429) dans le simulateur local !
        if (execErr?.status && execErr.status >= 400 && execErr.status < 500) {
          pushConsole('error', execErr?.message || `Erreur Sandbox (HTTP ${execErr.status})`, 'linux');
          notify('error', execErr?.message || 'Commande refusée par le Sandbox Linux.');
          return;
        }
        // Fallback local uniquement si le conteneur sandbox n'est pas joignable (panne réseau/5xx)
        const result = await executeStudioTerminalCommand({
          rawCmd: trimmed,
          files: project.files,
          activeFile,
          onPythonStream: (lvl, text) => pushConsole(lvl, text, 'python'),
        });
        if (result.stdout) pushConsole('log', result.stdout, 'local');
        if (result.stderr) pushConsole('error', result.stderr, 'local');
      } finally {
        setIsTerminalCmdRunning(false);
      }
    },
    [project, activeFile, pushConsole, notify]
  );

  // Redémarrage dédié du serveur Web (utilisé par EnvSecretsModal même si un onglet .py est ouvert)
  const handleRestartPreviewServer = useCallback(async () => {
    if (!project) return;
    const restartProjId = project.id;
    setIsStartingPreview(true);
    setDesktopRightPanel('preview');
    pushConsole('cmd', '$ Redémarrage du serveur Linux (.env rechargé)…', 'sandbox');
    try {
      const srv = await startSandboxPreview(restartProjId, project.files);
      if (activeProjectIdRef.current !== restartProjId) return;
      setSandboxOnline(true);
      if (srv.logs.trim()) pushConsole(srv.ok ? 'log' : 'error', srv.logs, 'server');
      if (srv.ok && srv.previewUrl) {
        setLivePreviewUrl(srv.previewUrl);
        setLivePreviewPort(srv.port);
        setPreviewNonce((n) => n + 1);
        notify('success', `Serveur redémarré sur le port ${srv.port} avec les nouvelles variables .env.`);
      } else {
        notify('error', srv.logs || 'Impossible de redémarrer le serveur.');
      }
    } catch (err: any) {
      notify('error', err?.message || 'Erreur lors du redémarrage du serveur.');
    } finally {
      if (isMountedRef.current) setIsStartingPreview(false);
    }
  }, [project, pushConsole, notify]);

  // Démarrage manuel du vrai serveur de dev Linux (bouton Exécuter)
  const handleRunActiveProject = useCallback(async () => {
    if (!project) return;
    const keys = Object.keys(project.files);
    const hasWeb = keys.some((k) => /\.(html|tsx|jsx)$/i.test(k) || k === 'package.json');
    const isPySelected = activeFile.endsWith('.py');

    if (isPySelected || (!hasWeb && keys.some((k) => k.endsWith('.py')))) {
      setDesktopRightPanel('terminal');
      if (window.innerWidth < (viewerExpandLevel >= 2 ? 768 : 1024)) setMobileOverlayPanel('terminal');
      await runTerminalCommand(`python3 ${isPySelected ? activeFile : 'main.py'}`);
      return;
    }

    setIsStartingPreview(true);
    setDesktopRightPanel('preview');
    pushConsole('cmd', '$ Démarrage du serveur de développement Linux…', 'sandbox');

    try {
      const srv = await startSandboxPreview(project.id, project.files);
      setSandboxOnline(true);
      if (srv.logs.trim()) pushConsole(srv.ok ? 'log' : 'error', srv.logs, 'server');
      if (srv.ok && srv.previewUrl) {
        setLivePreviewUrl(srv.previewUrl);
        setLivePreviewPort(srv.port);
        setPreviewNonce((n) => n + 1);
        notify('success', `Serveur en direct actif sur le port ${srv.port}.`);
      } else {
        setDesktopRightPanel('terminal');
        notify('error', 'Le serveur n’a pas démarré. Consultez le Terminal.');
      }
    } catch (err: any) {
      pushConsole('error', err?.message || 'Serveur Linux indisponible', 'sandbox');
      notify('error', err?.message || 'Impossible de démarrer le serveur Linux.');
    } finally {
      setIsStartingPreview(false);
    }
  }, [project, activeFile, viewerExpandLevel, runTerminalCommand, pushConsole, notify]);

  const handleStopAgent = useCallback(() => {
    const activeProjId = project?.id;
    pendingInitialSendRef.current = null;
    if (filesSyncDebounceRef.current) {
      clearTimeout(filesSyncDebounceRef.current);
      filesSyncDebounceRef.current = null;
    }
    if (studioAgentCtrlRef.current && (!activeProjId || studioAgentCtrlRef.current.projectId === activeProjId)) {
      void studioAgentCtrlRef.current.stop();
    }
    if (activeProjId) {
      setActiveJobs((prev) => prev.filter((j) => j.projectId !== activeProjId));
    }
    setIsAgentRunning(false);
    setTypingFile(null);
    setAgentStatusNote('');
    setLiveAgentState(null);
    notify('error', 'Création interrompue à votre demande.');
  }, [project?.id, notify]);

  // ============================================================================
  // BOUCLE AGENT AUTONOME WEBSOCKET NATIF CLOUDFLARE (`StudioAgentBridge`)
  // ============================================================================
  const invokeAgentOnProject = useCallback(
    async (
      targetProj: StudioProjectFull,
      params: {
        prompt: string;
        mode: 'agent' | 'lite' | 'plan' | 'fix';
        designPresetId?: string | null;
        imageDataUrl?: string | null;
        displayPrompt?: string;
      }
    ) => {
      if (isAgentRunning) return;

      const activeModelObj = models.find((m) => m.id === selectedModel);
      if (activeModelObj?.paidCreditsOnly && (credits?.purchasedRemaining ?? 0) <= 0) {
        setPaidCreditsAlert({
          open: true,
          modelName: activeModelObj.name,
          message: `Le modèle « ${activeModelObj.name} » est réservé aux crédits IA payants. Rechargez votre compte pour continuer.`,
        });
        return;
      }

      const snapshotBefore = { ...targetProj.files };
      if (isSnapshotSafeForRollback(snapshotBefore)) {
        pendingSnapshotByProjectRef.current[targetProj.id] = snapshotBefore;
        setSavedCheckpoints((prev) => {
          const entry = {
            id: `cp_${Date.now()}`,
            label: (params.displayPrompt || params.prompt || 'Avant modification').slice(0, 75),
            timestamp: new Date().toISOString(),
            filesCount: Object.keys(snapshotBefore).length,
            snapshot: snapshotBefore,
          };
          const merged = [...prev, entry].slice(-20);
          try {
            localStorage.setItem(`dkd_studio_git_cp_${targetProj.id}`, JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }

      if (params.mode === 'fix') {
        lastSyncedPreviewUrlRef.current = null;
        setLivePreviewUrl(null);
      }
      setConsoleEntries((prev) => prev.filter((e) => e.level !== 'error'));
      setIsAgentRunning(true);
      setAgentStatusNote('Connexion au moteur StudioAgent Cloudflare…');
      setLiveAgentState({
        phase: 'booting',
        statusMessage: 'Connexion au moteur StudioAgent Cloudflare…',
        planTitle: targetProj.name,
        planSteps: [],
        activities: [],
        lastThought: '',
      });

      const sendPayload: StudioAgentSendPayload = {
        prompt: params.prompt,
        mode: params.mode,
        projectName: targetProj.name,
        template: String(targetProj.template || 'web-react'),
        modelId: selectedModel,
        powerLevel: activeModelObj?.supportsPowerLevels ? powerLevel : 'standard',
        permissionMode: params.mode === 'plan' ? 'plan' : permissionMode,
        designPresetId: params.designPresetId || 'auto',
        imageDataUrl: params.imageDataUrl || null,
      };

      const ctrl = studioAgentCtrlRef.current;
      if (ctrl && ctrl.projectId === targetProj.id) {
        try {
          await ctrl.sendPrompt(sendPayload);
        } catch (err: any) {
          if (isMountedRef.current) {
            setIsAgentRunning(false);
            setAgentStatusNote('');
            setLiveAgentState(null);
            notify('error', err?.message || 'Erreur lors de l’envoi à StudioAgent.');
          }
        }
      } else {
        // Le pont WebSocket est en train de se monter pour ce projet : mettre en file pour flush immédiat dès connexion
        pendingInitialSendRef.current = { projectId: targetProj.id, payload: sendPayload };
      }
    },
    [isAgentRunning, selectedModel, models, powerLevel, credits, permissionMode, notify]
  );

  // Démarrage depuis la Page d'Accueil (enregistre immédiatement le projet + lance Agent Delmas en arrière-plan)
  const handleStartFromHomePrompt = useCallback(
    async (params: {
      prompt: string;
      templateHint: StudioTemplateId;
      mode: 'agent' | 'lite';
      designPresetId?: string | null;
      imageDataUrl?: string | null;
    }) => {
      const name = makeProjectNameFromPrompt(params.prompt, params.templateHint);
      const fresh = createProjectRecord(name, params.templateHint, true);
      openProjectIntoWorkspace(fresh, false);
      // Attendre l'enregistrement initial AVANT de lancer l'agent pour éviter toute condition de course `{}` dans D1
      await persistProjectNow(fresh).catch(() => {});
      await invokeAgentOnProject(fresh, {
        prompt: params.prompt,
        mode: params.mode,
        designPresetId: params.designPresetId || null,
        imageDataUrl: params.imageDataUrl,
      });
    },
    [openProjectIntoWorkspace, persistProjectNow, invokeAgentOnProject]
  );

  const openStudyCloudPricing = useCallback((tab: 'ai' | 'storage' = 'ai') => {
    resetViewerExpand();
    window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab } }));
  }, []);

  // Actions fichiers (synchronisées immédiatement sur le disque Linux du conteneur)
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

  const handleChangeFile = useCallback(
    (path: string, content: string) => {
      setProject((prev) => (prev ? { ...prev, files: { ...prev.files, [path]: content } } : prev));
      if (!project) return;
      const key = `${project.id}::${path}`;
      const prevTimer = fileSyncTimersRef.current.get(key);
      if (prevTimer) clearTimeout(prevTimer);
      const pid = project.id;
      const nextTimer = setTimeout(() => {
        fileSyncTimersRef.current.delete(key);
        writeSandboxFile(pid, path, content).catch(() => {});
      }, 450);
      fileSyncTimersRef.current.set(key, nextTimer);
    },
    [project]
  );

  const handleSaveFileImmediate = useCallback(
    (path: string, content: string) => {
      if (!project) return;
      const key = `${project.id}::${path}`;
      const prevTimer = fileSyncTimersRef.current.get(key);
      if (prevTimer) {
        clearTimeout(prevTimer);
        fileSyncTimersRef.current.delete(key);
      }
      const nextFiles = { ...project.files, [path]: content };
      skipNextAutoSaveRef.current = true;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setProject((prev) => (prev ? { ...prev, files: nextFiles } : prev));
      saveLocalProjectBackup(project.id, nextFiles);
      void persistProjectNow({ ...project, files: nextFiles });
      writeSandboxFile(project.id, path, content).catch(() => {});
      notify('success', `${path} enregistré.`);
    },
    [project, persistProjectNow, notify]
  );

  const handleCommitProjectRename = useCallback(async () => {
    setRenamingProject(false);
    if (!project) return;
    const trimmed = renameProjectDraft.trim().slice(0, 80);
    if (!trimmed || trimmed === project.name) return;
    const updated = { ...project, name: trimmed };
    skipNextAutoSaveRef.current = true;
    setProject(updated);
    setProjectsList((prev) => prev.map((p) => (p.id === project.id ? { ...p, name: trimmed } : p)));
    await persistProjectNow(updated).catch(() => {});
    notify('success', `Projet renommé en « ${trimmed} ».`);
  }, [project, renameProjectDraft, persistProjectNow, notify]);

  const handleRollbackSnapshotSafe = useCallback(
    (snapshot: Record<string, string>) => {
      if (!project) return;
      if (!isSnapshotSafeForRollback(snapshot)) {
        notify('error', 'Impossible de restaurer un état vide.');
        return;
      }
      const restored = filterValidStudioFiles(snapshot);
      setProject((prev) => (prev ? { ...prev, files: restored } : prev));
      const restoredKeys = Object.keys(restored);
      setOpenTabs((prev) => {
        const valid = prev.filter((t) => restoredKeys.includes(t));
        return valid.length > 0 ? valid : restoredKeys.slice(0, 1);
      });
      setActiveFile((cur) => (restoredKeys.includes(cur) ? cur : restoredKeys[0] || ''));
      saveLocalProjectBackup(project.id, restored);
      // force = true : écrase réellement les fichiers dans /workspace et supprime les fichiers postérieurs au snapshot !
      hydrateSandboxProject(project.id, restored, true)
        .then((h) => {
          if (h?.previewUrl && isMountedRef.current && activeProjectIdRef.current === project.id) {
            setLivePreviewUrl(h.previewUrl);
          }
          setPreviewNonce((n) => n + 1);
        })
        .catch(() => setPreviewNonce((n) => n + 1));
      notify('success', 'Version restaurée sur le code et dans le conteneur Linux.');
    },
    [project, notify]
  );

  const handleClearChatPreservingCheckpoints = useCallback(() => {
    if (!project) return;
    const extracted = project.chatHistory
      .filter((m) => m.role === 'assistant' && m.snapshotBefore && isSnapshotSafeForRollback(m.snapshotBefore))
      .map((m) => ({
        id: m.id,
        label: (m.content || 'Checkpoint').slice(0, 75),
        timestamp: m.timestamp,
        filesCount: Object.keys(m.snapshotBefore || {}).length,
        snapshot: m.snapshotBefore!,
      }));
    if (extracted.length > 0) {
      setSavedCheckpoints((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        const merged = [...prev, ...extracted.filter((c) => !seen.has(c.id))].slice(-20);
        try {
          localStorage.setItem(`dkd_studio_git_cp_${project.id}`, JSON.stringify(merged));
        } catch {}
        return merged;
      });
    }
    const clearedProj = { ...project, chatHistory: [] };
    skipNextAutoSaveRef.current = true;
    setProject(clearedProj);
    setAgentBridgeSnapshot((prev) => (prev ? { ...prev, messages: [], hasRemoteMessages: false } : prev));
    studioAgentCtrlRef.current?.clearHistory();
    saveStudioProject({
      id: clearedProj.id,
      name: clearedProj.name,
      description: clearedProj.description,
      template: clearedProj.template,
      files: clearedProj.files,
      chatHistory: [],
      plannerHtml: clearedProj.plannerHtml,
      allowEmptyOverwrite: true,
    }).catch(() => {});
    notify('success', 'Journal vidé (vos points de restauration Git sont conservés).');
  }, [project, notify]);

  const startResizingChatPane = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = chatPaneWidth;
      const onMove = (ev: MouseEvent) => {
        const nextW = Math.max(260, Math.min(640, startW + (ev.clientX - startX)));
        setChatPaneWidth(nextW);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setChatPaneWidth((cur) => {
          try {
            localStorage.setItem('dkd_studio_chat_pane_width', String(cur));
          } catch {}
          return cur;
        });
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [chatPaneWidth]
  );

  const handleCreateFile = useCallback(
    (path: string, initialContent = '') => {
      setProject((prev) => (prev ? { ...prev, files: { ...prev.files, [path]: initialContent } } : prev));
      setActiveFile(path);
      setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
      if (project) writeSandboxFile(project.id, path, initialContent).catch(() => {});
    },
    [project]
  );

  const handleRenameFile = useCallback(
    (oldPath: string, newPath: string) => {
      if (!project) return;
      // Lire le contenu AVANT setProject (sous React 19, l'updater est asynchrone !) et annuler tout debounce pendant
      const pendingOldTimer = fileSyncTimersRef.current.get(oldPath);
      if (pendingOldTimer) {
        clearTimeout(pendingOldTimer);
        fileSyncTimersRef.current.delete(oldPath);
      }
      const movedContent = project.files[oldPath] ?? '';
      setProject((prev) => {
        if (!prev) return prev;
        const nextFiles = { ...prev.files };
        const content = nextFiles[oldPath] ?? movedContent;
        delete nextFiles[oldPath];
        nextFiles[newPath] = content;
        saveLocalProjectBackup(prev.id, nextFiles);
        return { ...prev, files: nextFiles };
      });
      setOpenTabs((prev) => prev.map((t) => (t === oldPath ? newPath : t)));
      if (activeFile === oldPath) setActiveFile(newPath);
      writeSandboxFile(project.id, newPath, movedContent)
        .then(() => deleteSandboxFile(project.id, oldPath))
        .catch(() => {});
    },
    [activeFile, project]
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
      if (project) deleteSandboxFile(project.id, path).catch(() => {});
    },
    [activeFile, project]
  );

  const handleExportZip = async () => {
    if (!project) return;
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (const [p, c] of Object.entries(project.files)) {
      const base = p.split('/').pop() || '';
      if (base === '.env' || (base.startsWith('.env.') && !base.endsWith('.example'))) continue;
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

  const handleJumpToSearchMatch = useCallback(
    (path: string, line: number) => {
      handleSelectFile(path);
      setEditorJumpToLine({ path, line, nonce: Date.now() });
      const splitBreakpoint = viewerExpandLevel >= 2 ? 768 : 1024;
      if (window.innerWidth >= splitBreakpoint) {
        setDesktopRightPanel('code');
      } else {
        setMobileOverlayPanel('code');
      }
    },
    [handleSelectFile, viewerExpandLevel]
  );

  const handleBulkReplaceFiles = useCallback(
    (nextFiles: Record<string, string>, changedPaths: string[], replacementsCount: number) => {
      if (!project || changedPaths.length === 0) return;
      // Créer un point de restauration automatique avant un remplacement global
      if (isSnapshotSafeForRollback(project.files)) {
        const cpEntry = {
          id: `cp_replace_${Date.now().toString(36)}`,
          label: `Avant remplacement global (${replacementsCount} occ. · ${changedPaths.length} fichier(s))`,
          timestamp: new Date().toISOString(),
          filesCount: Object.keys(project.files).length,
          snapshot: { ...project.files },
        };
        setSavedCheckpoints((prev) => {
          const next = [...prev, cpEntry].slice(-20);
          try {
            localStorage.setItem(`dkd_studio_git_cp_${project.id}`, JSON.stringify(next));
          } catch {}
          return next;
        });
      }
      // Annuler tout timer d'édition en attente puis pousser atomiquement le snapshot au conteneur Linux (zéro race R2)
      fileSyncTimersRef.current.forEach((t) => clearTimeout(t));
      fileSyncTimersRef.current.clear();
      setProject((prev) => (prev ? { ...prev, files: nextFiles } : prev));
      saveLocalProjectBackup(project.id, nextFiles);
      hydrateSandboxProject(project.id, nextFiles, true)
        .then(() => setPreviewNonce((n) => n + 1))
        .catch(() => {});
      notify('success', `${replacementsCount} occurrence(s) remplacée(s) dans ${changedPaths.length} fichier(s).`);
    },
    [project, notify]
  );

  const projectSecurityFindingsCount = useMemo(
    () => (project ? scanProjectSecurity(project.files).length : 0),
    [project?.files]
  );

  // Publication en 1 clic : vrai `vite build` Linux -> R2 (avec fallback bundle HTML si projet simple)
  const handlePublish = async (opts: {
    slug: string;
    title: string;
    logo: string;
    accessType: 'public' | 'private';
    accessKey: string;
  }) => {
    if (!project) return;
    await persistProjectNow(project);

    if (project.files['package.json']) {
      try {
        pushConsole('cmd', '$ vite build --base=./ (Publication production R2)', 'publish');
        const pub = await publishSandboxProductionSite(project.id, opts.slug, project.files, {
          title: opts.title,
          accessType: opts.accessType,
          accessKey: opts.accessKey,
        });
        if (pub.buildLog) pushConsole('log', pub.buildLog, 'publish');
        setProject((prev) =>
          prev
            ? {
                ...prev,
                publishedSlug: pub.slug,
                publishedUrl: pub.publishedUrl,
                isPublished: true,
                accessType: opts.accessType,
                accessKey: opts.accessKey,
                publishedAt: pub.publishedAt || new Date().toISOString(),
                publishHistory: pub.publishHistory || prev.publishHistory,
              }
            : prev
        );
        notify(
          'success',
          opts.accessType === 'private'
            ? `Site privé compilé (${pub.filesPublished} fichiers) et protégé par clé !`
            : `Site compilé (${pub.filesPublished} fichiers) et publié en ligne !`
        );
        return;
      } catch (e: any) {
        if (e?.buildLog) pushConsole('error', e.buildLog, 'publish');
        // Ne JAMAIS basculer une app Vite/npm vers le bundler mono-HTML CDN sur 4xx/5xx (ex: 429 rate-limit ou erreur build)
        throw e;
      }
    }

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
      return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121212;color:#a3a3a3;font-family:Inter,system-ui,sans-serif;font-size:13px;text-align:center;padding:24px;}</style></head><body><div>L'aperçu en direct apparaîtra ici dès que le serveur Linux démarrera.</div></body></html>`;
    }
    if (project.files['package.json']) {
      return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#121212;color:#a3a3a3;font-family:Inter,system-ui,sans-serif;font-size:13px;text-align:center;padding:24px;}</style></head><body><div>Cliquez sur <strong>Démarrer</strong> ou <strong>Exécuter</strong> pour lancer le serveur Vite Linux.</div></body></html>`;
    }
    return bundleProjectToHtml({
      files: project.files,
      projectName: project.name,
      includeConsoleBridge: true,
    });
  }, [project?.files, project?.name]);

  useEffect(() => {
    autoFixFromPreviewRef.current = (errText: string) => {
      if (!project || isAgentRunning) return;
      setMobileOverlayPanel(null);
      invokeAgentOnProject(project, {
        prompt: `Corrige cette erreur détectée dans l'aperçu / la compilation :\n${errText}`,
        mode: 'fix',
        displayPrompt: 'Corriger l’erreur détectée dans l’aperçu',
      });
    };
  }, [project, isAgentRunning, invokeAgentOnProject]);

  const recentErrorStrings = useMemo(() => {
    // Ne jamais afficher de bandeau d'erreur rouge tant que l'agent construit ou s'auto-corrige
    if (isAgentRunning) return [];
    let lastCleanBuildIdx = -1;
    for (let i = consoleEntries.length - 1; i >= 0; i--) {
      if (/✓\s*built in|\[QA Navigateur\]\s*VALIDÉ/i.test(String(consoleEntries[i]?.text || ''))) {
        lastCleanBuildIdx = i;
        break;
      }
    }
    const relevantEntries = lastCleanBuildIdx >= 0 ? consoleEntries.slice(lastCleanBuildIdx + 1) : consoleEntries;
    return relevantEntries
      .filter((e) => {
        const t = String(e.text || '').trim();
        if (!t) return false;
        if (/^\[(QA Navigateur|Code Reviewer|Agent IA)\]/i.test(t)) return false;
        if (/^npm\s+(warn|notice)/i.test(t)) return false;
        if (e.level === 'error') return true;
        return /Rollup failed to resolve|Failed to resolve import|Build failed|error TS\d{4}|Erreur non résolue/i.test(t);
      })
      .map((e) => e.text);
  }, [consoleEntries, isAgentRunning]);

  const currentThemeTokens = useMemo<VisualThemeTokens>(() => {
    const css = project?.files['src/index.css'] || '';
    const pickHex = (name: string, fallback: string) => {
      const m = new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{3,8})`, 'i').exec(css);
      return m ? m[1] : fallback;
    };
    const fontMatch = /--font-display\s*:\s*["']?([^"';\n]+)["']?/i.exec(css);
    return {
      primary: pickHex('--brand-primary', '#2563EB'),
      accent: pickHex('--brand-accent', '#0D9488'),
      bg: pickHex('--brand-bg', '#F6F8FC'),
      surface: pickHex('--brand-surface', '#FFFFFF'),
      ink: pickHex('--brand-ink', '#0F172A'),
      displayFont: fontMatch ? fontMatch[1].trim() : 'Space Grotesk',
    };
  }, [project?.files]);

  const handleApplyThemeTokens = useCallback(
    (tokens: VisualThemeTokens) => {
      if (!project) return;
      const cssPath = 'src/index.css';
      const existingCss = project.files[cssPath] || '';
      const safeFont = String(tokens.displayFont || 'Space Grotesk').replace(/["';\n]/g, '').trim();
      const upsertVar = (src: string, varName: string, val: string): string => {
        const re = new RegExp(`(${varName}\\s*:\\s*)([^;\\n]+)(;?)`, 'i');
        if (re.test(src)) {
          return src.replace(re, `$1${val}$3`);
        }
        if (/:root\s*\{/.test(src)) {
          return src.replace(/:root\s*\{/, `:root {\n  ${varName}: ${val};`);
        }
        return `:root {\n  ${varName}: ${val};\n}\n\n${src}`;
      };
      const hexLum = (hex: string): number => {
        const c = String(hex || '').replace(/^#/, '');
        const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c;
        if (!/^[0-9a-f]{6}$/i.test(full)) return 0.5;
        const toLin = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
        return (
          0.2126 * toLin(parseInt(full.slice(0, 2), 16) / 255) +
          0.7152 * toLin(parseInt(full.slice(2, 4), 16) / 255) +
          0.0722 * toLin(parseInt(full.slice(4, 6), 16) / 255)
        );
      };
      const isDarkBg = hexLum(tokens.bg) < 0.25;
      const primaryFg = hexLum(tokens.primary) > 0.22 ? '#09090B' : '#FFFFFF';
      const accentFg = hexLum(tokens.accent) > 0.22 ? '#09090B' : '#FFFFFF';
      const muted = isDarkBg ? '#A1A1AA' : '#475569';
      const border = isDarkBg ? '#27272A' : '#E2E8F0';

      let nextCss = existingCss;
      nextCss = upsertVar(nextCss, '--font-display', `"${safeFont}"`);
      nextCss = upsertVar(nextCss, '--brand-primary', tokens.primary);
      nextCss = upsertVar(nextCss, '--brand-primary-fg', primaryFg);
      nextCss = upsertVar(nextCss, '--brand-accent', tokens.accent);
      nextCss = upsertVar(nextCss, '--brand-accent-fg', accentFg);
      nextCss = upsertVar(nextCss, '--brand-bg', tokens.bg);
      nextCss = upsertVar(nextCss, '--brand-surface', tokens.surface);
      nextCss = upsertVar(nextCss, '--brand-ink', tokens.ink);
      nextCss = upsertVar(nextCss, '--brand-muted', muted);
      nextCss = upsertVar(nextCss, '--brand-border', border);
      nextCss = upsertVar(nextCss, '--sem-success', isDarkBg ? '#34D399' : '#059669');
      nextCss = upsertVar(nextCss, '--sem-warning', isDarkBg ? '#FBBF24' : '#D97706');
      nextCss = upsertVar(nextCss, '--sem-danger', isDarkBg ? '#FB7185' : '#E11D48');
      nextCss = upsertVar(nextCss, '--sem-info', isDarkBg ? '#38BDF8' : '#0284C7');

      const updatedFiles = { ...project.files, [cssPath]: nextCss };
      // Éviter la double sauvegarde 1,4 s plus tard : persistProjectNow est déjà appelé immédiatement ci-dessous
      skipNextAutoSaveRef.current = true;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setProject((prev) => (prev ? { ...prev, files: updatedFiles } : prev));
      saveLocalProjectBackup(project.id, updatedFiles);
      void persistProjectNow({ ...project, files: updatedFiles });
      writeSandboxFile(project.id, cssPath, nextCss)
        .then(() => {
          if (isMountedRef.current) setPreviewNonce((n) => n + 1);
        })
        .catch(() => {});
      notify('success', 'Tokens du thème enregistrés dans src/index.css (0 crédit IA)');
    },
    [project, notify, persistProjectNow]
  );

  const handleApplyElementEdit = useCallback(
    (edit: {
      original: VisualDesignElementInfo;
      newText?: string;
      color?: string;
      backgroundColor?: string;
      padding?: string;
      borderRadius?: string;
      instruction?: string;
    }) => {
      if (!project) return;
      const origText = (edit.original.text || '').trim();
      const nextText = typeof edit.newText === 'string' ? edit.newText.trim() : origText;
      const hasStyleOrPromptChange = Boolean(
        edit.color || edit.backgroundColor || edit.padding || edit.borderRadius || edit.instruction?.trim()
      );

      // Édition directe sans IA (0 token) si seul le texte a changé et apparaît de façon unique dans le code
      if (!hasStyleOrPromptChange && origText.length >= 2 && nextText && nextText !== origText) {
        const candidatePaths = Object.keys(project.files).filter((p) =>
          /^(src\/App\.tsx|src\/data\/.*\.(ts|tsx)|src\/components\/.*\.(ts|tsx)|src\/pages\/.*\.(ts|tsx))$/.test(p)
        );
        const matches: { path: string; count: number }[] = [];
        for (const p of candidatePaths) {
          const content = project.files[p] || '';
          const occurrences = content.split(origText).length - 1;
          if (occurrences > 0) matches.push({ path: p, count: occurrences });
        }
        if (matches.length === 1 && matches[0].count === 1) {
          const targetPath = matches[0].path;
          const updatedContent = project.files[targetPath].replace(origText, nextText);
          const updatedFiles = { ...project.files, [targetPath]: updatedContent };
          // Éviter la double sauvegarde 1,4 s plus tard : persistProjectNow est déjà appelé immédiatement ci-dessous
          skipNextAutoSaveRef.current = true;
          if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
          }
          setProject((prev) => (prev ? { ...prev, files: updatedFiles } : prev));
          saveLocalProjectBackup(project.id, updatedFiles);
          void persistProjectNow({ ...project, files: updatedFiles });
          setSelectedDesignElement((prev) => (prev ? { ...prev, text: nextText } : prev));
          writeSandboxFile(project.id, targetPath, updatedContent)
            .then(() => {
              if (isMountedRef.current) setPreviewNonce((n) => n + 1);
            })
            .catch(() => {});
          notify('success', `Texte mis à jour directement dans ${targetPath} (0 crédit IA)`);
          return;
        }
      }

      // Édition chirurgicale via agent IA en mode lite pour styles / classes Tailwind / instructions personnalisées
      const changes: string[] = [];
      if (nextText && nextText !== origText) {
        changes.push(`- Remplacer son texte par : "${nextText}"`);
      }
      if (edit.color) changes.push(`- Changer la couleur du texte en ${edit.color}`);
      if (edit.backgroundColor) changes.push(`- Changer la couleur de fond en ${edit.backgroundColor}`);
      if (edit.padding) changes.push(`- Appliquer un padding de ${edit.padding}`);
      if (edit.borderRadius) changes.push(`- Appliquer un border-radius de ${edit.borderRadius}`);
      if (edit.instruction?.trim()) changes.push(`- Consigne supplémentaire : ${edit.instruction.trim()}`);
      if (changes.length === 0) return;

      const surgicalPrompt = [
        `Mode Design Visuel — Modification chirurgicale d'un élément dans l'aperçu :`,
        `Élément ciblé : <${edit.original.tagName}>`,
        origText ? `Texte actuel : "${origText.slice(0, 140)}"` : '',
        edit.original.className ? `Classes actuelles : "${edit.original.className.slice(0, 140)}"` : '',
        `Modifications exactes demandées :`,
        ...changes,
        `Modifie UNIQUEMENT cet élément (avec edit_file) sans casser le reste de la page ni le design system.`,
      ]
        .filter(Boolean)
        .join('\n');

      setMobileOverlayPanel(null);
      invokeAgentOnProject(project, {
        prompt: surgicalPrompt,
        mode: 'lite',
        displayPrompt: `Mode Design : ajuster <${edit.original.tagName}>`,
      });
    },
    [project, notify, invokeAgentOnProject, persistProjectNow]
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
          livePreviewUrl={livePreviewUrl}
          livePreviewPort={livePreviewPort}
          isStartingPreview={isStartingPreview}
          isAgentBuilding={isAgentRunning}
          agentBuildPhase={liveAgentState?.phase || ''}
          agentBuildMessage={liveAgentState?.statusMessage || agentStatusNote}
          agentPlanSteps={liveAgentState?.planSteps || []}
          onStartServer={handleRunActiveProject}
          projectName={project.name}
          publishedUrl={project.publishedUrl}
          isPublished={project.isPublished}
          refreshNonce={previewNonce}
          onRefresh={() => {
            if (project?.id && livePreviewUrl) {
              refreshSandboxPreviewToken(project.id)
                .then((freshUrl) => {
                  if (freshUrl && isMountedRef.current) {
                    setLivePreviewUrl(freshUrl);
                  }
                  setPreviewNonce((n) => n + 1);
                })
                .catch(() => setPreviewNonce((n) => n + 1));
            } else {
              setPreviewNonce((n) => n + 1);
            }
          }}
          recentErrors={recentErrorStrings}
          onFixErrorsWithAi={(errText) => {
            setMobileOverlayPanel(null);
            invokeAgentOnProject(project, {
              prompt: `Corrige cette erreur détectée dans le serveur/aperçu :\n${errText}`,
              mode: 'fix',
              displayPrompt: 'Corriger l’erreur détectée dans l’aperçu',
            });
          }}
          themeTokens={currentThemeTokens}
          selectedDesignElement={selectedDesignElement}
          onClearSelectedElement={() => setSelectedDesignElement(null)}
          onApplyThemeTokens={handleApplyThemeTokens}
          onApplyElementEdit={handleApplyElementEdit}
        />
      );
    }

    if (panel === 'code') {
      return (
        <div className="flex flex-col sm:flex-row h-full w-full min-h-0 overflow-hidden bg-[#0b0b0f]">
          <div className="sm:hidden px-3 py-1.5 border-b border-neutral-800 bg-[#141416] flex items-center justify-between shrink-0">
            <span className="text-[11px] font-mono text-neutral-300 truncate">{activeFile || 'Fichiers'}</span>
            <button
              type="button"
              onClick={() => setMobileFilesCollapsed((v) => !v)}
              className="px-2 py-0.5 rounded bg-neutral-800 border border-neutral-700 text-[11px] font-medium text-neutral-200 cursor-pointer shrink-0"
            >
              {mobileFilesCollapsed ? `Afficher fichiers (${Object.keys(project.files).length})` : 'Masquer fichiers'}
            </button>
          </div>
          <div
            className={`${
              mobileFilesCollapsed ? 'hidden sm:block' : 'h-44 sm:h-full'
            } sm:w-44 xl:w-52 shrink-0 border-b sm:border-b-0 sm:border-r border-neutral-800 overflow-hidden`}
          >
            <FileExplorer
              projectName={project.name}
              files={project.files}
              activeFile={activeFile}
              onSelectFile={(p) => {
                handleSelectFile(p);
                if (window.innerWidth < 640) setMobileFilesCollapsed(true);
              }}
              onCreateFile={handleCreateFile}
              onRenameFile={handleRenameFile}
              onDeleteFile={handleDeleteFile}
              onOpenGlobalSearch={() => setSearchOpen(true)}
              onNotify={(kind, msg) => notify(kind === 'error' ? 'error' : 'success', msg)}
            />
          </div>
          <div className="flex-1 min-w-0 min-h-0">
            <LazyViewErrorBoundary fallbackTitle="Éditeur de code momentanément indisponible">
              <Suspense fallback={<StudioPanelFallback label="Chargement de l'éditeur de code…" />}>
                <CodeEditor
                  files={project.files}
                  openTabs={openTabs}
                  activeFile={activeFile}
                  typingFile={typingFile}
                  jumpToLine={editorJumpToLine}
                  onSelectTab={handleSelectFile}
                  onCloseTab={handleCloseTab}
                  onChangeFile={handleChangeFile}
                  onSaveFile={handleSaveFileImmediate}
                  onOpenGlobalSearch={() => setSearchOpen(true)}
                  onRunPython={async (p) => {
                    openPanel('terminal');
                    await runTerminalCommand(`python3 ${p}`);
                  }}
                />
              </Suspense>
            </LazyViewErrorBoundary>
          </div>
        </div>
      );
    }

    if (panel === 'terminal') {
      return (
        <LazyViewErrorBoundary fallbackTitle="Terminal Linux momentanément indisponible">
          <Suspense fallback={<StudioPanelFallback label="Initialisation du Terminal Linux…" />}>
            <TerminalConsole
            entries={consoleEntries}
            onClear={() => setConsoleEntries([])}
            onExecuteCommand={(cmd) => {
              void runTerminalCommand(cmd);
            }}
            onFixErrorWithAi={(errText) => {
              setMobileOverlayPanel(null);
              invokeAgentOnProject(project, {
                prompt: `Corrige cette erreur du Terminal Linux :\n${errText}`,
                mode: 'fix',
                displayPrompt: 'Corriger l’erreur du Terminal',
              });
            }}
            isCommandRunning={isTerminalCmdRunning}
            isPythonRunning={isPythonRunning}
            onStopPython={() => {
              stopPythonExecution();
              setIsPythonRunning(false);
            }}
            onRunActive={handleRunActiveProject}
            sandboxOnline={sandboxOnline}
          />
          </Suspense>
        </LazyViewErrorBoundary>
      );
    }

    // Panneau Git / Historique des versions & Rollback (découplé du chat : survit même si le journal est vidé)
    const chatCheckpoints = project.chatHistory
      .filter((m) => m.role === 'assistant' && m.snapshotBefore && isSnapshotSafeForRollback(m.snapshotBefore))
      .map((m) => ({
        id: m.id,
        label: m.content.slice(0, 75),
        timestamp: m.timestamp,
        filesCount: m.operations?.length || Object.keys(m.snapshotBefore || {}).length,
        snapshot: m.snapshotBefore!,
      }));
    const seenCpIds = new Set(chatCheckpoints.map((c) => c.id));
    const allCheckpoints = [
      ...savedCheckpoints.filter((c) => !seenCpIds.has(c.id)),
      ...chatCheckpoints,
    ];
    return (
      <div className="flex flex-col h-full w-full min-h-0 bg-[#141416] text-neutral-100">
        <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <GitBranch className="w-4 h-4 text-orange-500 shrink-0" />
            <span className="text-sm font-bold text-white truncate">Git &amp; Versions</span>
            <span className="text-[11px] text-neutral-400 shrink-0">({Object.keys(project.files).length})</span>
          </div>
          <button
            type="button"
            onClick={() => setGithubExportOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5 text-orange-400" />
            Pousser sur GitHub
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {allCheckpoints.length === 0 ? (
            <p className="text-xs text-neutral-500 text-center py-8">
              Les points de restauration automatiques apparaîtront ici après chaque étape de l&apos;Agent.
            </p>
          ) : (
            [...allCheckpoints].reverse().map((cp) => (
              <div
                key={cp.id}
                className="rounded-xl border border-neutral-800 bg-[#1a1a1e] p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{cp.label}</p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    {new Date(cp.timestamp).toLocaleTimeString('fr-FR')} · {cp.filesCount} fichier(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRollbackSnapshotSafe(cp.snapshot)}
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
      {/* Bannière toast globale au-dessus des modales (z-[100050]) */}
      {banner && (
        <div className="fixed top-3 left-0 right-0 z-[100050] flex justify-center px-4 pointer-events-none">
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

      {screen === 'workspace' && !project ? (
        <div className="flex flex-col items-center justify-center h-full w-full bg-[#121212] text-neutral-200 gap-3 p-6">
          <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
          <p className="text-sm font-medium">Reprise de votre espace de travail DKD Studio…</p>
        </div>
      ) : screen === 'home' || !project ? (
        <StudioHomeScreen
          projects={projectsList}
          activeJobs={activeJobs}
          isLoadingProjects={isLoadingProjects}
          models={models}
          selectedModel={selectedModel}
          onSelectModel={handleSelectModel}
          powerLevel={powerLevel}
          onSelectPowerLevel={handleSelectPowerLevel}
          onRequirePaidCredits={handleRequirePaidCredits}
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
        /* ÉCRAN 2 : VRAI IDE REPLIT — LINUX CONTAINER + WEBSOCKET STUDIOAGENT */
        /* ================================================================== */
        <div className="flex flex-col h-full w-full min-h-0 bg-[#121212] text-neutral-100 relative">
          {/* Pont WebSocket natif Cloudflare Agents SDK (reprise auto F5 + HITL + MCP) */}
          <LazyViewErrorBoundary fallbackTitle="Connexion WebSocket StudioAgent interrompue">
            <Suspense fallback={null}>
              <StudioAgentBridge
                key={project.id}
                projectId={project.id}
                projectName={project.name}
                template={String(project.template || 'web-react')}
                selectedModel={selectedModel}
                powerLevel={models.find((m) => m.id === selectedModel)?.supportsPowerLevels ? powerLevel : 'standard'}
                permissionMode={permissionMode}
                onControllerChange={handleStudioAgentControllerChange}
                onSnapshot={handleStudioAgentSnapshot}
                onFilesRevisionChange={handleStudioAgentFilesRevision}
                onTurnFinished={handleStudioAgentTurnFinished}
                onMcpUpdate={handleStudioAgentMcpUpdate}
                onError={handleStudioAgentError}
              />
            </Suspense>
          </LazyViewErrorBoundary>

          {/* Tiroir Menu latéral gauche du workspace */}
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
                    // Détacher le pont WebSocket local (le StudioAgent Durable Object continue en arrière-plan)
                    pendingInitialSendRef.current = null;
                    if (filesSyncDebounceRef.current) {
                      clearTimeout(filesSyncDebounceRef.current);
                      filesSyncDebounceRef.current = null;
                    }
                    fileSyncTimersRef.current.forEach((t) => clearTimeout(t));
                    fileSyncTimersRef.current.clear();
                    activeProjectIdRef.current = null;
                    setAgentBridgeSnapshot(null);
                    setIsAgentRunning(false);
                    setLiveAgentState(null);
                    setTypingFile(null);
                    saveStudioResumeState({ screen: 'home', savedAt: Date.now() });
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
                    setSearchOpen(true);
                  }}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-neutral-900/70 hover:bg-neutral-800 border border-neutral-800 text-sm text-neutral-200 cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <Search className="w-4 h-4 text-sky-400" />
                    Recherche globale
                  </span>
                  <span className="text-[10px] font-mono text-neutral-500">Ctrl+Shift+F</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    setSecretsOpen(true);
                  }}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-neutral-900/70 hover:bg-neutral-800 border border-neutral-800 text-sm text-neutral-200 cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <KeyRound className="w-4 h-4 text-amber-400" />
                    Secrets &amp; .env
                  </span>
                  {secretsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-[10px] font-semibold text-amber-300">
                      {secretsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    setGithubExportOpen(true);
                  }}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-neutral-900/70 hover:bg-neutral-800 border border-neutral-800 text-sm text-neutral-200 cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4 text-orange-400" />
                  Exporter sur GitHub
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    setToolsInitialSubView('menu');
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

          {/* Barre supérieure fidèle avec ses icônes + boutons zoom StudyCloud */}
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
                title="Terminal Linux"
              >
                <TerminalIcon className="h-4 w-4" />
                {recentErrorStrings.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 border border-[#121212]" />
                )}
              </button>

              {renamingProject ? (
                <div className="hidden sm:flex items-center gap-1 pl-1">
                  <input
                    value={renameProjectDraft}
                    onChange={(e) => setRenameProjectDraft(e.target.value)}
                    onBlur={() => void handleCommitProjectRename()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCommitProjectRename();
                      if (e.key === 'Escape') setRenamingProject(false);
                    }}
                    autoFocus
                    className="w-36 bg-[#18181b] border border-sky-500/70 rounded-md px-2 py-0.5 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void handleCommitProjectRename()}
                    className="p-1 text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    title="Enregistrer le nom"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setRenameProjectDraft(project.name);
                    setRenamingProject(true);
                  }}
                  title="Cliquer pour renommer le projet"
                  className="hidden xl:inline-flex items-center gap-1 text-xs font-semibold text-neutral-300 hover:text-white truncate max-w-[175px] pl-1 cursor-pointer group"
                >
                  <span className="truncate">{project.name}</span>
                  <Edit3 className="w-3 h-3 text-neutral-500 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity" />
                </button>
              )}
            </div>

            {/* Droite : Exécuter + Cloud + PublishGlobeIcon + TvMonitorIcon + Bell + Wrench + Zoom & Plein écran */}
            <div className="flex items-center gap-1.5 shrink-0">
              {isAgentRunning ? (
                <button
                  type="button"
                  onClick={handleStopAgent}
                  className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  title="Arrêter l'agent"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span className="hidden xl:inline">Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRunActiveProject}
                  disabled={isStartingPreview}
                  className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  title="Démarrer / Exécuter dans le conteneur Linux"
                >
                  {isStartingPreview ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Play className="w-3 h-3 fill-current" />
                  )}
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
                title="Aperçu en direct"
              >
                <TvMonitorIcon className="h-4 w-4" />
              </button>

              <div className="relative" ref={notificationsMenuRef}>
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((o) => !o)}
                  className="h-8 w-8 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center justify-center cursor-pointer"
                  title="Notifications"
                >
                  <Bell className="h-4 w-4" />
                </button>
                {notificationsOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-72 max-w-[calc(100vw-1rem)] rounded-xl bg-[#18181b] border border-neutral-700 shadow-2xl z-50 p-3 space-y-2">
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

              {/* Boutons Zoom progressif & Plein écran StudyCloud */}
              <StudioExpandControls />
            </div>
          </header>

          {/* ESPACE DE TRAVAIL UNIFIÉ : UNE SEULE INSTANCE DE AgentChatPane (zéro double-rendu, zéro perte de brouillon) */}
          {(() => {
            const isDesktopSplit = viewportWidth >= (isFullViewportMode ? 768 : 1024);
            return (
              <div className="flex-1 min-h-0 w-full flex relative overflow-hidden">
                <aside
                  style={isDesktopSplit ? { width: `${chatPaneWidth}px` } : undefined}
                  className={
                    isDesktopSplit
                      ? 'shrink-0 border-r border-neutral-800 flex flex-col min-h-0'
                      : 'w-full h-full flex flex-col min-h-0'
                  }
                >
                  <AgentChatPane
                    messages={
                      agentBridgeSnapshot &&
                      agentBridgeSnapshot.projectId === project.id &&
                      agentBridgeSnapshot.hasRemoteMessages
                        ? agentBridgeSnapshot.messages
                        : project.chatHistory
                    }
                    isRunning={isAgentRunning}
                    liveState={liveAgentState}
                    statusNote={agentStatusNote}
                    onStopAgent={handleStopAgent}
                    models={models}
                    selectedModel={selectedModel}
                    onSelectModel={handleSelectModel}
                    powerLevel={powerLevel}
                    onSelectPowerLevel={handleSelectPowerLevel}
                    onRequirePaidCredits={handleRequirePaidCredits}
                    credits={credits}
                    onOpenCredits={() => openStudyCloudPricing('ai')}
                    onSendPrompt={({ prompt, mode, imageDataUrl }) =>
                      invokeAgentOnProject(project, { prompt, mode, imageDataUrl })
                    }
                    onOpenPlanner={() => setPlannerOpen(true)}
                    onJumpToFile={(path) => {
                      handleSelectFile(path);
                      if (isDesktopSplit) {
                        setDesktopRightPanel('code');
                      } else {
                        setMobileOverlayPanel('code');
                      }
                    }}
                    onOpenTerminal={() => {
                      if (isDesktopSplit) {
                        setDesktopRightPanel('terminal');
                      } else {
                        setMobileOverlayPanel('terminal');
                      }
                    }}
                    onRollbackSnapshot={handleRollbackSnapshotSafe}
                    onClearChat={handleClearChatPreservingCheckpoints}
                    permissionMode={permissionMode}
                    onChangePermissionMode={handleChangePermissionMode}
                    onRespondInteraction={handleRespondInteraction}
                    mcpToolsCount={mcpToolsCount}
                    onOpenMcpModal={handleOpenMcpModal}
                    onNotify={(kind, msg) => notify(kind === 'error' ? 'error' : 'success', msg)}
                  />
                </aside>

                {isDesktopSplit && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    title="Glisser pour redimensionner la largeur du chat"
                    onMouseDown={startResizingChatPane}
                    className="w-1.5 shrink-0 cursor-col-resize bg-transparent hover:bg-sky-500/40 active:bg-sky-500/60 transition-colors"
                  />
                )}

                {isDesktopSplit && (
                  <main className="flex-1 min-w-0 h-full flex flex-col overflow-hidden bg-[#0b0b0f]">
                    {/* 3 onglets propres de l'espace de travail Replit : Aperçu | Code | Terminal */}
                    <div className="px-3 py-1.5 border-b border-neutral-800 bg-[#141416] flex items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDesktopRightPanel('preview')}
                          className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                            desktopRightPanel === 'preview'
                              ? 'bg-[#27272c] text-white border border-neutral-700'
                              : 'text-neutral-400 hover:text-white hover:bg-neutral-800/50 border border-transparent'
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Aperçu</span>
                          {livePreviewUrl && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDesktopRightPanel('code')}
                          className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                            desktopRightPanel === 'code'
                              ? 'bg-[#27272c] text-white border border-neutral-700'
                              : 'text-neutral-400 hover:text-white hover:bg-neutral-800/50 border border-transparent'
                          }`}
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          <span>Code</span>
                          <span className="text-[10px] text-neutral-500">({Object.keys(project.files).length})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDesktopRightPanel('terminal')}
                          className={`px-3 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                            desktopRightPanel === 'terminal'
                              ? 'bg-[#27272c] text-white border border-neutral-700'
                              : 'text-neutral-400 hover:text-white hover:bg-neutral-800/50 border border-transparent'
                          }`}
                        >
                          <TerminalIcon className="w-3.5 h-3.5" />
                          <span>Terminal</span>
                          {recentErrorStrings.length > 0 && (
                            <span className="px-1.5 py-0.2 rounded-full bg-rose-500/20 text-rose-400 text-[10px]">
                              {recentErrorStrings.length}
                            </span>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {typingFile && (
                          <span className="text-[11px] font-mono text-sky-400 flex items-center gap-1.5 truncate max-w-[180px]">
                            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                            <span className="truncate">{typingFile}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setSearchOpen(true)}
                          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                          title="Recherche globale (Ctrl+Shift+F)"
                        >
                          <Search className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSecretsOpen(true)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-neutral-400 hover:text-amber-300 hover:bg-neutral-800 text-[11px] font-medium cursor-pointer"
                          title="Secrets & Variables .env"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span className="hidden xl:inline">.env</span>
                          {secretsCount > 0 && (
                            <span className="px-1 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                              {secretsCount}
                            </span>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-hidden">
                      {renderRightContent(desktopRightPanel)}
                    </div>
                  </main>
                )}

                {/* MOBILE / COMPACT : Tiroir plein écran avec barre dédiée (le bouton Fermer ne recouvre JAMAIS les actions !) */}
                {!isDesktopSplit && mobileOverlayPanel && (
                  <div className="absolute inset-0 z-30 bg-[#121212] flex flex-col">
                    <div className="h-9 px-3 border-b border-neutral-800 bg-[#161618] flex items-center justify-between shrink-0">
                      <span className="text-xs font-semibold text-neutral-200">
                        {mobileOverlayPanel === 'preview'
                          ? 'Aperçu en direct'
                          : mobileOverlayPanel === 'code'
                            ? 'Code & Fichiers'
                            : mobileOverlayPanel === 'terminal'
                              ? 'Terminal Linux'
                              : 'Git & Versions'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileOverlayPanel(null)}
                        aria-label="Fermer le panneau"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[11px] font-medium text-neutral-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Fermer</span>
                      </button>
                    </div>
                    <div className="flex-1 min-h-0">{renderRightContent(mobileOverlayPanel)}</div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Modales partagées (lazy-loaded + protégées par LazyViewErrorBoundary) */}
      <LazyViewErrorBoundary fallbackTitle="Fenêtre momentanément indisponible">
      <Suspense fallback={null}>
        {plannerOpen && (
          <PlannerModal
            initialHtml={project?.plannerHtml || ''}
            onSaveHtml={(html) => setProject((prev) => (prev ? { ...prev, plannerHtml: html } : prev))}
            onSubmitPlanToAgent={(plainText, html) => {
              if (project) {
                setProject((prev) => (prev ? { ...prev, plannerHtml: html } : prev));
                invokeAgentOnProject(project, {
                  prompt: `Implémente ce plan d'architecture complet :\n\n${plainText}`,
                  mode: 'agent',
                  displayPrompt: `Cahier soumis (${plainText.slice(0, 80)}${plainText.length > 80 ? '…' : ''})`,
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
            hasBackendServer={Boolean(project.files['server/index.mjs'])}
            securityFindingsCount={projectSecurityFindingsCount}
            onPublish={handlePublish}
            onUnpublish={handleUnpublish}
            onOpenGitHubExport={() => setGithubExportOpen(true)}
            onOpenSecurityCenter={() => {
              setToolsInitialSubView('security');
              setToolsOpen(true);
            }}
            onFixBuildError={(errText) => {
              setMobileOverlayPanel(null);
              invokeAgentOnProject(project, {
                prompt: `La compilation de production (vite build) a échoué avant publication. Corrige proprement cette erreur puis vérifie avec npm run build :\n\n${errText}`,
                mode: 'fix',
                displayPrompt: 'Corriger l’erreur de compilation avant publication',
              });
            }}
            onClose={() => setPublishOpen(false)}
          />
        )}

        {toolsOpen && (
          <ToolsModal
            files={project?.files || {}}
            projectSizeBytes={project?.sizeBytes || 0}
            credits={credits}
            secretsCount={secretsCount}
            initialSubView={toolsInitialSubView}
            onOpenCredits={() => openStudyCloudPricing('ai')}
            onOpenStorage={() => openStudyCloudPricing('storage')}
            onOpenPlanner={() => setPlannerOpen(true)}
            onOpenPublish={() => {
              if (project) setPublishOpen(true);
              else notify('error', 'Créez ou ouvrez une application avant de publier.');
            }}
            onOpenSecrets={
              project
                ? () => setSecretsOpen(true)
                : undefined
            }
            onOpenGitHubExport={
              project
                ? () => setGithubExportOpen(true)
                : undefined
            }
            onOpenGlobalSearch={
              project
                ? () => setSearchOpen(true)
                : undefined
            }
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
            onClose={() => {
              setToolsOpen(false);
              setToolsInitialSubView('menu');
            }}
          />
        )}

        {searchOpen && project && (
          <ProjectSearchModal
            files={project.files}
            onJumpToMatch={handleJumpToSearchMatch}
            onReplaceAll={handleBulkReplaceFiles}
            onClose={() => setSearchOpen(false)}
          />
        )}

        {secretsOpen && project && (
          <EnvSecretsModal
            projectId={project.id}
            isPreviewRunning={Boolean(livePreviewUrl)}
            onRestartPreview={handleRestartPreviewServer}
            onSecretsCountChange={setSecretsCount}
            onNotify={notify}
            onClose={() => setSecretsOpen(false)}
          />
        )}

        {githubExportOpen && project && (
          <GitHubExportModal
            projectName={project.name}
            files={project.files}
            onNotify={notify}
            onClose={() => setGithubExportOpen(false)}
          />
        )}
      </Suspense>
      </LazyViewErrorBoundary>
      {pendingDeleteProjectId && (
        <div
          className="fixed inset-0 z-[100020] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !isDeletingProject && setPendingDeleteProjectId(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#18181b] border border-neutral-800 shadow-2xl p-5 text-neutral-100 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-white">Supprimer cette application ?</h3>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Cette action supprime définitivement le code, les médias et son site publié éventuel sur StudyCloud.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingProject}
                onClick={() => setPendingDeleteProjectId(null)}
                className="px-3.5 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-neutral-200 cursor-pointer disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isDeletingProject}
                onClick={confirmDeleteProject}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {isDeletingProject ? 'Suppression…' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}
      {mcpModalOpen && project && (
        <div
          className="fixed inset-0 z-[100025] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !mcpSaving && setMcpModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#18181b] border border-neutral-800 shadow-2xl text-neutral-100 flex flex-col max-h-[85vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-neutral-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Plug className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white truncate">Serveurs MCP (.dkd/mcp.json)</h3>
                  <p className="text-[11px] text-neutral-400 truncate">
                    Connectez des outils externes JSON-RPC 2.0 sécurisés (HTTPS uniquement)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMcpModalOpen(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {mcpError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
                  {mcpError}
                </div>
              )}

              {mcpLoading ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-400">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  Chargement des serveurs MCP…
                </div>
              ) : mcpServers.length === 0 ? (
                <p className="text-xs text-neutral-500 text-center py-4 bg-[#121215] rounded-xl border border-neutral-800/80">
                  Aucun serveur MCP configuré pour ce projet.
                </p>
              ) : (
                <div className="space-y-2">
                  {mcpServers.map((srv) => {
                    const st = mcpStatuses.find((s) => s.id === srv.id);
                    return (
                      <div
                        key={srv.id}
                        className="rounded-xl bg-[#121215] border border-neutral-800 p-3 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-white">{srv.name}</span>
                            <span className="text-[10px] font-mono text-neutral-500">{srv.id}</span>
                            {srv.readOnly && (
                              <span className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-500/30 text-[9px] text-violet-300">
                                Lecture seule
                              </span>
                            )}
                            {st && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                                  st.ok
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-rose-500/15 text-rose-300'
                                }`}
                              >
                                {st.ok ? `${st.toolsCount} outil(s)` : st.error || 'Erreur'}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-neutral-400 truncate">{srv.url}</p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setMcpServers((prev) =>
                                prev.map((x) => (x.id === srv.id ? { ...x, enabled: !x.enabled } : x))
                              )
                            }
                            className={`px-2 py-1 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                              srv.enabled
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                            }`}
                          >
                            {srv.enabled ? 'Actif' : 'Pause'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMcpServers((prev) => prev.filter((x) => x.id !== srv.id))}
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-400 hover:bg-neutral-800 cursor-pointer"
                            title="Retirer ce serveur"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="rounded-xl bg-[#121215] border border-neutral-800 p-3.5 space-y-2.5">
                <p className="text-[11px] font-semibold text-neutral-300">Ajouter un serveur MCP</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newMcpName}
                    onChange={(e) => setNewMcpName(e.target.value)}
                    placeholder="Nom (ex: GitHub, Supabase, Linear)"
                    className="rounded-lg bg-[#1b1b20] border border-neutral-700 px-2.5 py-1.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="url"
                    value={newMcpUrl}
                    onChange={(e) => setNewMcpUrl(e.target.value)}
                    placeholder="https://mcp.exemple.com/mcp"
                    className="rounded-lg bg-[#1b1b20] border border-neutral-700 px-2.5 py-1.5 text-xs text-white font-mono placeholder:text-neutral-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <input
                  type="password"
                  value={newMcpAuthHeader}
                  onChange={(e) => setNewMcpAuthHeader(e.target.value)}
                  placeholder="En-tête Authorization optionnel (ex: Bearer ...)"
                  className="w-full rounded-lg bg-[#1b1b20] border border-neutral-700 px-2.5 py-1.5 text-xs text-white font-mono placeholder:text-neutral-500 focus:outline-none focus:border-emerald-500"
                />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={newMcpReadOnly}
                      onChange={(e) => setNewMcpReadOnly(e.target.checked)}
                      className="rounded border-neutral-600 bg-neutral-900"
                    />
                    Lecture seule (utilisable en mode Plan)
                  </label>
                  <button
                    type="button"
                    onClick={handleAddMcpServer}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-medium text-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter
                  </button>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-neutral-800 flex items-center justify-between gap-2 bg-[#141417]">
              <span className="text-[11px] text-neutral-400">
                {mcpToolsCount > 0 ? `${mcpToolsCount} outil(s) MCP prêt(s)` : 'Hôtes locaux/privés bloqués (anti-SSRF)'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMcpModalOpen(false)}
                  className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-neutral-200 cursor-pointer"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  disabled={mcpSaving}
                  onClick={handleSaveMcpServers}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  {mcpSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Enregistrer &amp; Tester
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {paidCreditsAlert.open && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setPaidCreditsAlert({ open: false, modelName: '', message: '' })}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#18181c] border border-amber-500/40 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
                  <Lock className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Crédits IA payants requis</h3>
                  {paidCreditsAlert.modelName && (
                    <p className="text-[11px] text-amber-300/90 font-medium">{paidCreditsAlert.modelName}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaidCreditsAlert({ open: false, modelName: '', message: '' })}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                {paidCreditsAlert.message ||
                  'Ce modèle est réservé aux crédits IA payants. Les crédits gratuits ne permettent pas son utilisation.'}
              </p>
              <div className="rounded-xl bg-[#121215] border border-neutral-800 px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="text-neutral-400">Crédits payants disponibles</span>
                <span className="font-bold text-amber-400">
                  {(credits?.purchasedRemaining ?? 0).toLocaleString('fr-FR')} crédits
                </span>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-neutral-800 bg-[#141417] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPaidCreditsAlert({ open: false, modelName: '', message: '' })}
                className="px-3.5 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-neutral-200 cursor-pointer"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaidCreditsAlert({ open: false, modelName: '', message: '' });
                  openStudyCloudPricing('ai');
                }}
                className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-bold text-neutral-950 cursor-pointer"
              >
                Recharger mes crédits
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DkdReplitStudio;
